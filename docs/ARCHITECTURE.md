# Architecture

How Gridlife fits together, how data flows across the web app, REST API, and PostgreSQL schema, and the non-obvious runtime behaviors to know before changing code.

For local setup see [`README.md`](../README.md), for self-hosting see [`SELF_HOSTING.md`](SELF_HOSTING.md), for env vars and settings see [`CONFIGURATION.md`](CONFIGURATION.md), and for design rationale see [`DECISIONS.md`](DECISIONS.md).

---

## System Topology

```text
 Browser / Capacitor iOS (planned)                 Optional SQL Client / MCP Assistant
        │  HTTPS, Bearer JWT, X-Timezone-Offset             │  1 SQL call / flow -> compact jsonb
        ▼                                                   │
   Web App (web/) — Next.js 16 + React 19                   │
   Client-rendered SPA shell + in-memory GET cache          │
        │  fetch(NEXT_PUBLIC_API_URL)                       │
        ▼                                                   ▼
   REST API (api/) — NestJS 11 + Prisma 6  ───────►  PostgreSQL 16 (schema "gridlife")
        │  Transaction pooler (:6543, pgbouncer)     Tables, _prisma_migrations,
        └─────────────────────────────────────────►  and gridlife.* PL/pgSQL functions
```

- **Single owner per deployment**: Gridlife intentionally omits multi-tenancy, public registration, and Row Level Security complexity. Once `1` user exists in `gridlife."User"` (claimed via first-run `/setup` + `SETUP_TOKEN` or `npm run create-owner`), `/setup` permanently returns `409 Conflict`.
- **Co-located API & DB**: Many endpoints issue several queries per request. In production on Vercel + Supabase, deployers set the API project's Vercel **Function Region** to match their Supabase Postgres region so database round trips stay single-digit milliseconds.

---

## Monorepo Layout & API Modules

- **`api/`** (NestJS 11 + Prisma 6):
  - `src/main.ts` boots Nest with global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`), CORS allowlist (`CORS_ORIGIN`), timezone middleware, and a global `ResponseInterceptor` wrapping every response as `{ data, timestamp }`.
  - All routes require `Authorization: Bearer <jwt>` unless marked `@Public()` (`GET /health`, `POST /auth/login`, `GET /setup/status`, `POST /setup`).
  - `POST /auth/login` and `POST /setup` are rate-limited to `5` requests/min per client IP via `@nestjs/throttler` (`ClientIpThrottlerGuard`). Note that on serverless platforms without a shared Redis store, each warm instance maintains its own in-memory counter.
  - **Modules**:
    - `setup` — first-run status & `SETUP_TOKEN`-guarded single-owner provisioning
    - `auth` — JWT sign-in (`JWT_SECRET` enforced in production)
    - `users` — `GET /me` profile + settings snapshot
    - `settings` — locale, theme, spending budget periods/anchors/targets, floor-day label, onboarding completion
    - `categories` & `areas` — per-user transaction categories (`kind: expense | income | both` where `income`/`both` act as income sources, `countsTowardBudget`, safe-delete guards across transactions and planned rules) and task areas CRUD, reorder, soft-archive
    - `checkins` — per-user `CheckinField` definitions + `DailyCheckin` (`values` JSONB, `noSpend`, `floorDay`, `notes`, derived `spendingLogged` and `completedStudySessions`)
    - `habits` & `habit-logs` — schedules, multi-count logs, streaks, day skips
    - `tasks` — date-scoped tasks, subtasks, open-loop `status`/`kind`/`area`, overdue queue, month completion calendar
    - `wallets`, `budgets`, `transactions`, `planned-transactions`, `finance` — multi-currency ledger, computed balances, layered category & one-off budgets (`GET /budgets` with `flex` parity to `gridlife.claude_flex`, `GET /budgets/:id/transactions` cursor pagination, `budgetId` explicit assignment, and `budgetImpact` pre-warn metadata), balance adjustments (`isAdjustment`), editable/deletable transactions, auto-materializing (`autoPost = true`) and arrival-confirmed (`autoPost = false`) planned rules with `±7`-day income auto-linking, monthly cash-flow summary (`GET /finance/summary`), and everyday-spending balance projections
    - `study` — plans, sequential phases, structured v1 sessions, resumable `StudySessionAttempt`s, `StudyMaterial` library, portable JSON Plan Packs, and server-side `ts-fsrs` flashcard scheduling
- **`web/`** (Next.js 16 + React 19 + Tailwind CSS 4):
  - App Router layout where every authenticated screen under `web/app/(app)` is a client component talking directly to `NEXT_PUBLIC_API_URL`. Avoiding server actions, dynamic `[id]` server routes, and SSR data fetching keeps static export (`output: "export"`) viable for wrapping in Capacitor.

---

## UI Patterns & Mobile-First Architecture

Gridlife is designed for a `390px` phone viewport first and scales to desktop (`md+`) without introducing separate mobile routes:

- **Navigation & global primitives**:
  - Bottom nav on phones (`BottomNav`) and sticky sidebar on desktop (`SideNav`) expose five tabs: **Today** (`/tasks`), **Habits** (`/habits`), **Study** (`/study`), **Finance** (`/finance`), and **Settings** (`/settings`).
  - Shared primitives live in `web/components/ui/`: responsive `Sheet` & `Dialog` (bottom sheets under `md` with grab handle and safe-area padding, centered dialogs at `md+`), `ListRow` (title, secondary line, right-aligned value/action), `EmptyState` (actionable next step with button), and `ToastViewport` (`web/store/toast.ts`, supporting deferred commits with **Undo** for reversible actions such as completing/dropping tasks, deleting transactions, skipping expected occurrences, or pausing/archiving items).
  - Accessibility: `>= 44px` (`min-h-11`) interactive touch targets, `aria-label` on all icon-only buttons, visible `:focus-visible` outlines, non-color status badges/icons (for over-budget, near-limit, late, and overdue states), and WCAG AA contrast across Dark and Light themes.
- **Per-screen layout**:
  - **Today (`/tasks`)**: Daily check-in collapses to one summary row once saved; overdue tasks collapse to `"N overdue"` with `"Move all to today"` and expand to compact rows with icon actions; Today's list collapses subtasks behind `"2/4"` chips and moves the month calendar below behind a `"Calendar"` disclosure.
  - **Habits (`/habits`)**: Card row 1 shows icon + untruncated full name (tap to edit/toggle Track) + today's check/`+` button; row 2 shows frequency badge + streak; heatmap grid defaults to 12 weeks on mobile with a `12 weeks` / `Year` toggle.
  - **Finance (`/finance`)**: Three segments (**Overview · Activity · Plan**). **Overview** leads with net worth + monthly delta, cash flow, spending budgets, next 5 upcoming items, and a horizontal wallet chip strip. **Activity** groups transactions by day with search, type/wallet/category/budget filter chips, and `"Load more"`. **Plan** combines active/paused recurring & scheduled rules with a merged past-and-projected `"If nothing changes"` timeline chart (`Month` / `Year` / `5Y`). New transactions lead with a large `inputMode="decimal"` amount field, type/category/wallet chips, date chips, and a collapsible `"Repeat"` row.
  - **Settings (`/settings`)**: Split into seven independent sub-screens (**Appearance**, **Money**, **Income sources & categories**, **Task areas**, **Check-in fields**, **Study**, **Account**) that each save on their own.

---

## Database & Schema Isolation

- Everything Gridlife owns — tables, indexes, `_prisma_migrations`, and optional assistant SQL functions — lives inside the PostgreSQL schema **`gridlife`** (selected by appending `schema=gridlife` to both `DATABASE_URL` and `DIRECT_URL`).
- Migrations revoke `USAGE` on schema `gridlife` and `EXECUTE` on all `gridlife.*` functions from `PUBLIC`, `anon`, and `authenticated`, keeping the schema isolated from Supabase's PostgREST Data API.
- Migrations live in `api/prisma/migrations/` and are applied explicitly with `npx prisma migrate deploy` **before** deploying updated application code.

---

## Behaviors That Happen on Read

Three read paths intentionally write or aggregate on demand; keep them set-based and idempotent:

1. **Habit-linked tasks sync on `GET /tasks?date=YYYY-MM-DD`** (`tasks.service.ts` → `syncHabitTasksForDate`):
   - Reads active habits, `HabitLog` rows, `HabitDaySkip` rows, and existing habit-linked `Task` rows for that date in parallel, computes the desired set in memory, and writes **only the diff** (`deleteMany`, `createMany({ skipDuplicates: true })`, targeted updates).
   - A normal repeat load performs **zero writes**. Never introduce per-habit database round trips here.
2. **Due planned transactions auto-materialize on read (`autoPost = true`) or wait for arrival (`autoPost = false`)** (`planned-transactions.service.ts` → `materializeDue`):
   - Listing transactions, reading the planned queue, computing projections, or loading `GET /finance/summary` materializes any active `autoPost = true` `PlannedTransaction` occurrences with `dueDate <= today` into real `Transaction` rows (`rule.category` with legacy fallback) linked via `PlannedOccurrence`.
   - Rules with `autoPost = false` (*expected, confirm on arrival* — the UI default for planned income) are **never** auto-materialized: occurrences surface as `expected` (or `late` once past due) until confirmed via `POST /planned-transactions/:id/occurrences/:dueDate/receive`, skipped via `POST .../skip` (`PlannedOccurrence.skippedAt`), or auto-linked when a non-adjustment income transaction with matching category and destination wallet is logged within `±7` days of `dueDate`.
   - **Auto-link parity**: `PlannedTransactionsService.autoLinkExpectedIncome` and PostgreSQL `gridlife._auto_link_income` implement identical `±7`-day inclusive matching (earliest unreceived, unskipped occurrence ordered by `dueDate ASC, createdAt ASC, id ASC`) and must be updated together.
   - **Balance syncs are a cut-off**: an `autoPost = true` due date on or before the latest `isAdjustment` transaction in the rule's wallet(s) is recorded as skipped (`PlannedOccurrence.skippedAt`) instead of posted, because the sync already reflects it. An occurrence the wallet can't cover stays unposted until a later read finds the wallet funded (see below).
   - **Deleting linked transactions**: `DELETE /transactions/:id` removes unskipped `PlannedOccurrence` rows for `autoPost = false` rules (returning the occurrence to `expected`/`late`) while keeping the `PlannedOccurrence` row with `transactionId = null` for `autoPost = true` rules so `materializeDue` does not re-post a deliberately deleted bill.
   - `@@unique([plannedTransactionId, dueDate])` plus a per-user in-memory lock prevent duplicate postings.
3. **Wallet balances and budgets are computed, never stored** (`wallets.service.ts`, `budgets.service.ts`):
   - Wallet balances are aggregated via Prisma `groupBy` (`incoming` minus `outgoing` transactions). Opening balances, opening debt, and `POST /wallets/:id/adjust-balance` reconciliations are recorded as `Transaction` rows with `isAdjustment = true` so the ledger is always self-consistent while excluding adjustments from income/expense totals, cash flow, discretionary `flex`, and budgets.
   - **Balances never go below zero**: the `Transaction_wallet_nonnegative` trigger raises `GRIDLIFE_WALLET_NEGATIVE` when an insert, edit, or delete would leave a wallet under `0`; the API returns it as a `400` (`common/filters/wallet-balance.filter.ts`).
   - Budgets (`Budget`) layer narrower category or one-off limits underneath the overall discretionary `flex` budget (`UserSettings.budgetTarget`, computed identically in `budgets.utils.ts` and `gridlife.claude_flex`). For each active budget's current window (`budget_period`, calendar `monthly`, Monday–Sunday `weekly` in `UserSettings.timezone`, or `once` `startDate..endDate`), `spent` is derived on read from non-adjustment `expense` transactions where `budgetId = budget.id OR (budgetId IS NULL AND category = ANY(budget.categories))`. Explicit `budgetId` overrides category matching without double counting, while `excludeFromFlex` excludes an expense only from `flex` (not from category or explicit budgets).

---

## Timezones & Date Keys

Gridlife uses two complementary timezone mechanisms:

1. **Calendar date keys (`YYYY-MM-DD`) + `X-Timezone-Offset`**:
   - Habits, tasks, check-ins, and transactions are keyed by local calendar date (`YYYY-MM-DD`, stored as `@db.Date` at `00:00:00 UTC`).
   - Every browser request in `web/lib/api.ts` sends `X-Timezone-Offset: String(new Date().getTimezoneOffset())`.
   - `TimezoneMiddleware` (`api/src/common/middleware/timezone.middleware.ts`) stores that offset in an `AsyncLocalStorage` context so server-side `"today"` (habit loggability windows, overdue cutoffs, due planned-transaction auto-posting) matches the client's local clock. Any new client must send `X-Timezone-Offset`.
2. **Stored IANA `UserSettings.timezone`**:
   - Server-side `ts-fsrs` flashcard scheduling, daily `newPerDay` review boundaries, `DailyCheckin` finished study session attribution, and `gridlife.*` SQL functions (which run without an HTTP request header) compute local day bounds from `UserSettings.timezone` (`UTC` default).

---

## Client Caching & Prefetch

To make tab switches feel instantaneous even when hosted across serverless cold starts:

- **`web/lib/api.ts` response cache**: Successful `GET` responses are stored in an in-memory `Map` keyed by request path. Pages initialize React state via `peekCached(apiPaths.x)` (stale-while-revalidate), showing loading skeletons **only** when nothing is cached, and silently refreshing in the background. `clearResponseCache()` runs on logout.
- **`DataPrefetch` (`web/components/data-prefetch.tsx`)**: Mounted inside `web/app/(app)/layout.tsx`; `800 ms` after launch it warms tasks, overdue tasks, today's check-in, check-in fields, categories, areas, task calendar, habits, wallets, budgets, transactions, planned queue, finance summary, and study overview.

---

## Study & Progression Model

- **Plans, Phases & Sessions**: A `StudyPlan` contains ordered `StudyPhase` nodes; phase `N` unlocks only after phase `N - 1` has all sessions completed (and `checkpointPassedAt` set when `endsWithCheckpoint = true`).
- **Structured Content & Attempts**: `StudySession.content` stores versioned (`v: 1`) structured practice JSON validated identically in NestJS (`session-content.validator.ts`) and PostgreSQL (`gridlife._validate_session_content`). `StudySessionAttempt` persists live runner progress (with a partial unique index allowing at most one `in_progress` attempt per session). Passing a phase's boss checkpoint requires a finished `checkpoint` attempt with `>= 80%` criteria rated `Solo (2)` and zero rated `Not yet (0)`. Full details: [`STUDY_SESSIONS.md`](STUDY_SESSIONS.md).
- **Server-Side FSRS**: `Deck`, `Card`, and `ReviewLog` run `ts-fsrs` exclusively on the API. The review queue serves due review cards first, followed by new cards capped by `Deck.newPerDay` minus new cards already introduced today in `UserSettings.timezone`.
- **Derived Progression**: XP (`1`/review up to `100`/day, `20`/finished session attempt + `5` with a submitted deliverable, `100`/passed boss checkpoint), level (`100 + 25 * (L - 1)` XP per level), and study streak (`DailyCheckin.floorDay = true` preserves streaks without granting XP) are computed on read and never stored as mutable counters.
