# Architecture

How Gridlife fits together in production and the parts of the code that are not obvious from reading a single file. For features, local setup and env vars see the [root README](../README.md). For why things are this way, see [DECISIONS.md](DECISIONS.md).

## Production topology

```
 Browser / iOS app (planned)                    Claude assistant (Supabase SQL connector)
        │  HTTPS, Bearer JWT                                   │  1 SQL call / flow -> compact jsonb
        ▼                                                      │
 Vercel project "gridlife"  (root: web)      Next.js 16        │
        │  fetch(NEXT_PUBLIC_API_URL)                          │
        ▼                                                      ▼
 Vercel project "gridlife-api" (root: api)   NestJS 11  ──►  Supabase Postgres (ap-northeast-1 / Tokyo)
        │  Prisma 6 over Supavisor pooler                    schema "gridlife" (tables + gridlife.* SQL fns)
        └──────────────────────────────────────────────────►
```

| Piece | Where | Notes |
|-------|-------|-------|
| Web | https://gridlife-rho.vercel.app | Vercel Hobby, auto-deploys `main`, preview per PR |
| API | https://gridlife-api.vercel.app | Vercel Hobby, auto-deploys `main`, preview per PR. `GET /health` returns `{data:{status:"ok"}}` |
| DB | Supabase, shared project, schema `gridlife` | See "Database" below |

Secrets (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`) live only in the Vercel project settings. They are never committed. `NEXT_PUBLIC_API_URL` on the web project must be a plain (non-secret) variable because it is baked in at build time.

## Database

- Gridlife shares one Supabase project with another app (the free plan allows only 2 active projects). Everything Gridlife owns, including `_prisma_migrations`, is in the Postgres schema **`gridlife`**. Never create or alter anything in `public` or other schemas.
- Both connection strings end with `schema=gridlife`:
  - `DATABASE_URL`: transaction pooler, port 6543, `?pgbouncer=true&connection_limit=1&schema=gridlife` (runtime; serverless-safe)
  - `DIRECT_URL`: session pooler, port 5432, `?schema=gridlife` (used by `prisma migrate`)
- Migrations are **not** run on deploy. After adding one under `api/prisma/migrations/`, apply it by hand: `cd api && DATABASE_URL=... DIRECT_URL=... npx prisma migrate deploy`. Merge the code only after (or together with) applying the migration, because the live API reads the live DB.
- Free Supabase projects pause after 7 days with no DB activity. Restore from the dashboard if that happens.
- There is no sign-up. The single real user was inserted directly into `gridlife."User"` with a bcrypt password hash. Do not run `prisma:seed` against production: it deletes and recreates the demo user only, but it is still a write you do not need.
- **Claude SQL interface**: `gridlife` also hosts seventeen public PL/pgSQL functions (`claude_today`, `claude_flex`, `claude_payday`, `claude_study`, `get_session`, `session_report`, `log_spend`, `log_income`, `log_transfer`, `checkin`, `add_task`, `set_task`, `add_cards`, `add_materials`, `add_sessions`, `set_session_content`, `complete_session`) plus internal validators (`_validate_session_content`) documented in [CLAUDE_INTERFACE.md](CLAUDE_INTERFACE.md). Each resolves the single user in `gridlife."User"`, computes dates in `UserSettings.timezone`, preserves API invariants (`completedAt` synced with `Task.status`, one `HabitLog` per `(habitId, completedDate)`, sequential phase unlocking, computed wallet balances, derived XP/level/streak), and returns compact null-stripped `jsonb` with 8-character ID prefixes. Keep `gridlife` **out** of Supabase Data API's "Exposed schemas"; the migration revokes `USAGE` on `gridlife` and `EXECUTE` on its functions from `PUBLIC`, `anon`, and `authenticated`.

## API (NestJS)

- `api/src/main.ts` boots Nest. Vercel detects it and runs the whole app as one function (zero config). `api/vercel.json` only pins `regions: ["hnd1"]`.
- `CORS_ORIGIN` is a comma-separated allowlist. Add `capacitor://localhost` (and `http://localhost` for Android) when the iOS app ships.
- Every response is wrapped `{ data, timestamp }` by a global interceptor (`api/src/common`). All routes except `POST /auth/login` and `GET /health` need `Authorization: Bearer <jwt>`.
- Modules: `auth`, `users`, `habits`, `habit-logs`, `tasks`, `checkins`, `wallets`, `transactions`, `planned-transactions`, `settings`, `study`. Swagger at `/api/docs` when running locally.
- **Study plans, structured sessions, FSRS flashcards & derived progression**: `StudyPlan` (with optional `schedule`) owns ordered `StudyPhase` nodes and optional linked `Deck`s. `StudySession` stores `minutes` and versioned `content` v1 JSON ([STUDY_SESSIONS.md](STUDY_SESSIONS.md)), linked to shared `StudyMaterial` rows via `StudySessionMaterial` and executed through resumable `StudySessionAttempt` rows (at most one `in_progress` attempt per session; quick-completing records a minimal finished attempt). Phase boss `"Mark passed"` requires a finished `checkpoint` attempt with ≥ 80% `Solo` and zero `Not yet` rubric criteria. Flashcards store `ts-fsrs` state on `Card` and history in `ReviewLog`, scheduled server-side using `UserSettings.timezone` day boundaries (due reviews first, then new cards capped by `Deck.newPerDay`). Finishing a session attempt marks `StudyPlan.linkedHabitId` done for today and surfaces `"Study: <session title>"` read-only on `DailyCheckin`; clearing a deck's cards for today marks any habit named `"Anki"` (case-insensitive) done. XP (`1`/review up to `100`/day, `20`/finished attempt + `5` with submitted deliverable, `100`/checkpoint), level, and study streak (`DailyCheckin.floorDay = true` never breaks the streak) are derived on read and never stored.
- **Flex spending & half-months**: flex spending sums `Transaction` rows with `type = 'expense'`, `excludeFromFlex = false`, and no matching `PlannedOccurrence`. Half-months run from one payday in `UserSettings.paydays` (default `[15, "last"]`) through the day before the next (15th to `last - 1`, and `last` to the 14th). Immediate `expense` transactions allow amount `0` (for covered items logged with a note); incomes and transfers require `>= 0.01`.
- **Open-loop tasks & daily check-ins**: `Task` tracks `status` (`todo | doing | done | dropped`, synced with `completedAt`), `kind` (`task | decision | waiting`), and `area`. Standalone `todo`/`doing` tasks dated before today appear in `GET /tasks/overdue` and stay actionable even when dates older than yesterday are otherwise read-only; `dropped` tasks remain in Postgres but are excluded from lists and calendar counts. `DailyCheckin` (`GET /checkins?date=`, `PUT /checkins/:date`) stores daily quantitative/reflection fields while deriving `spendingLogged` on read (`txCount > 0` or `"no spend"` in `notes`).

### Behaviors that happen on read

These are easy to miss because a GET writes to the database:

1. **Habit tasks are synced on `GET /tasks?date=`** (`tasks.service.ts`, `syncHabitTasksForDate`). For the requested date it reads the habits, their logs, the day skips and the existing habit-linked tasks in parallel, works out which habit tasks should exist, and writes only the difference (deleteMany, createMany with skipDuplicates, targeted updates). A normal load makes zero writes. Keep it diff-based: the earlier version did ~14 sequential queries per load and made the Tasks tab slow.
2. **Planned transactions auto-post on read** (`planned-transactions.service.ts`, `materializeDue`). Any queue/projection/list read turns due occurrences (due date ≤ today) into real `Transaction` rows, once per `(plannedTransactionId, dueDate)` thanks to a unique index. A per-user in-memory lock prevents double posting within one instance.
3. **Wallet balance is not stored.** It is the SQL sum of the wallet's transactions (income +, expense −, transfers move between wallets). To set an opening balance, create an income transaction.

### Schedules

Habits and recurring planned transactions share the same shape: `frequency` plus a JSON `scheduleDays`.

| frequency | scheduleDays | Notes |
|-----------|--------------|-------|
| `daily` | `null` | |
| `weekly` | `{ "weekly": [0-6] }` | 0 = Sunday (UTC day of the date key) |
| `monthly` | `{ "monthly": [1-31] }` | Planned transactions clamp 31 to the month's last day |
| `yearly` | `{ "yearly": [{ "month": 1-12, "day": 1-31 }] }` | |
| `custom` (habits) | `{ "intervalDays": n }` | Every n days from the habit's creation date |

Dates travel as `YYYY-MM-DD` keys. The web client sends `X-Timezone-Offset` (from `Date.getTimezoneOffset()`) on every request; `common/middleware/timezone.middleware.ts` stores it in an AsyncLocalStorage context so server-side "today" (auto-posting, habit due dates) matches the user's local day (Asia/Manila, UTC+8). Any new client, including the iOS app, must send this header.

## Web (Next.js)

- Next.js 16 App Router, but every page under `web/app/(app)` is a client component. Data is fetched from the API in the browser; there is no server-side data fetching. This keeps a static export (needed for the iOS wrap) possible.
- **Read `web/AGENTS.md`**: this Next.js version has breaking changes from older training data. Check `web/node_modules/next/dist/docs/` before using a Next API.
- Auth: `web/lib/auth.ts` keeps the JWT in `localStorage`. `components/auth-guard.tsx` redirects to `/login` when missing.
- API client: `web/lib/api.ts`. All endpoints go through `request()`.
  - **Response cache**: successful GET responses are kept in an in-memory `Map` keyed by path. Pages seed their state from `peekCached(apiPaths.x)` so switching tabs renders instantly, then refetch in the background and replace the data. Skeletons only show when nothing is cached. Mutations do not invalidate the cache; the page's own refetch after a mutation overwrites it. `clearResponseCache()` runs on logout. When you add a GET endpoint a page reads on mount, add its path to `apiPaths` and follow the same pattern.
  - **Prefetch**: `components/data-prefetch.tsx` (mounted in `app/(app)/layout.tsx`) warms tasks, overdue tasks, check-in, calendar, habits, wallets, transactions, the planned queue and study overview 800 ms after the app opens.
- State: Zustand for theme/settings. UI: Tailwind 4 + shadcn/ui (base-nova), Framer Motion, `@dnd-kit` for reordering.
- FX rates for combined totals come from open.er-api.com in the browser.

## Measured performance (Dec 2026)

With a simulated 400 ms per API call, after the cache/prefetch and query changes: Finance tab switch 1313 ms → 109 ms, Tasks tab switch 811 ms → 40 ms. Most of the original slowness came from the API running in Washington D.C. (Vercel default `iad1`) while the database is in Tokyo.
