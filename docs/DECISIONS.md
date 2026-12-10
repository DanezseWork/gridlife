# Decisions

The owner's decisions for Gridlife, newest first. Each one says what was decided and why, so later work does not undo it by accident. If you need to change one, ask the owner first and add a new entry rather than editing the old one.

Constraint behind most of these: **free tools only** (free Apple ID, Vercel Hobby, Supabase free plan). Gridlife is a single-user personal app.

---

### D16. Public self-hostable single-owner architecture via expand → migrate → contract (Dec 10, 2026)

Gridlife is open-sourced so anyone can clone and self-host their own instance while preserving [D2](#d2-single-user-no-sign-up-original-design) (one owner per deployment, no multi-tenancy, no public sign-up):
- **Per-user data replaces all hardcoded personal assumptions**: fixed `TRANSACTION_CATEGORIES` and `TASK_AREAS` lists become per-user `Category` (`countsTowardBudget`, `kind`, `archivedAt`) and `Area` tables; fixed `DailyCheckin` metric columns become per-user `CheckinField` definitions (`integer | decimal | duration | boolean | text | rating`, pace `group`) stored in `DailyCheckin.values` JSONB plus an explicit `noSpend` boolean; half-month budget assumptions become `UserSettings.budgetPeriod` (`monthly | semi_monthly | biweekly | weekly | none`), `periodAnchors`, `budgetTarget`, and `floorDayLabel` (`"Rest day"` default); default currency becomes `"USD"`; and literal `"Anki"` habit matching becomes `Deck.completionHabitId`.
- **Expand-first rollout for live DB + daily SQL assistant**: migration `20261210002810_public_self_host_expand` adds the new tables/columns, backfills existing users generically from their live data (`_backfill_expand_data()`), keeps every `gridlife.*` SQL function name and payload shape working (adding `gridlife.claude_config()` and `period` on `claude_flex`), and dual-writes the legacy `DailyCheckin` and `UserSettings` columns without dropping any column in this PR. A later contract PR drops the legacy columns once daily assistant prompts have transitioned.
- **Guarded first-run claim & skippable onboarding**: `GET /setup/status` + `POST /setup` allow creating the single owner only when `User.count === 0` and `SETUP_TOKEN` is configured and matches in constant time (`timingSafeEqual`); `npm run create-owner` provides a CLI alternative. After first login (`settings.onboardedAt === null`), `/onboarding` walks through a mobile-first skippable setup wizard, and Settings provides full editors (add, rename, reorder, archive; never hard-deleting slugs with data).
- **Auth & production hardening**: removes `'fallback-secret'` (production boots fail without `JWT_SECRET` and log a warning when `< 32` chars so existing deployments keep working), rate-limits `POST /auth/login` and `POST /setup` (`5/min` per IP via in-memory `@nestjs/throttler`), hides demo credentials unless `NEXT_PUBLIC_DEMO_MODE=true`, and serves Swagger only outside production or when `ENABLE_SWAGGER=true`.

### D15. Structured evidence-based study sessions, attempts, materials library, and plan packs (Dec 9, 2026)

Rebuilds `StudySession` around evidence-based practice ([STUDY_SESSIONS.md](STUDY_SESSIONS.md)):
- **Versioned `content` JSON (`v: 1`) + dual validation**: `StudySession` adds `minutes` (`60` default) and `content` (`objectives`, `doneWhen`, `skills`, `outOfScope`, `warmup` with interleaved `fromDeck`, `primer`, `steps`, `deliverable`, `rubric`, `reflection`, `reference`, `cardSeeds`, `draft`), validated identically in NestJS (`session-content.validator.ts`) and Postgres (`gridlife._validate_session_content`). Legacy `details` and `notes` keep working.
- **Materials & resumable attempts**: `StudyMaterial` (unique `(userId, url)` when `url IS NOT NULL`) and `StudySessionMaterial` store shared free study resources without server-side link fetches. `StudySessionAttempt` (partial unique index allowing at most one `in_progress` attempt per session) persists step timers, hint usage, `aiUsed`, deliverables, `0–2` rubric scores, confidence before/after, and reflections across devices; quick-completing creates a minimal finished attempt so history stays unified.
- **Mastery gating & honest progression**: XP stays derived (`20`/finished attempt + `5` when a deliverable was submitted; self-ratings never change XP). Phase boss `"Mark passed"` stays manual, gated on a finished `checkpoint` attempt with ≥ 80% `Solo` and zero `Not yet` criteria (`CHECKPOINT_SOLO_THRESHOLD = 0.8`), offering user-triggered `"Create fix session"` (`rebuild`) when below threshold.
- **Zero-API authoring & Claude SQL**: adds `"Copy AI prompt"` + validated JSON import (replace/merge), portable Plan Packs (`examples/study-packs/sql-fundamentals.json`), read-only `"Study: <session title>"` on `DailyCheckin`, and `get_session`, `set_session_content`, `add_materials`, `session_report`, plus extended `add_sessions`, `claude_study`, and `complete_session`.

### D14. Study tab with derived progression and server-side FSRS flashcards replaces Anki (Dec 9, 2026)

Gridlife adds a fifth tab, **Study** (`/study`), combining ordered study plans (`StudyPlan` → `StudyPhase` → `StudySession` ladder with `build | rebuild | explain | checkpoint` sessions and manual boss checkpoints) with Anki-compatible flashcards (`Deck` → `Card` → `ReviewLog`):
- **Server-side FSRS (`ts-fsrs`)**: spaced-repetition scheduling runs exclusively on the API so every client (web, future Capacitor iOS app, SQL reads) stays consistent. Day boundaries for due queues, daily `newPerDay` caps (reviews shown before new cards), XP caps, and streaks follow `UserSettings.timezone`.
- **Zero stored progression counters**: XP (`1`/review capped at `100`/day, `20`/session, `100`/passed checkpoint), level (`100 + 25 * (L - 1)` XP per level), and study streak (preserving across `DailyCheckin.floorDay = true` days) are derived on read from `ReviewLog`, `StudySession`, `StudyPhase`, and `DailyCheckin` so counters can never drift.
- **Habit hooks**: completing a session marks `StudyPlan.linkedHabitId` done for that day; finishing a deck's due + new cards for the day marks the `"Anki"` habit (case-insensitive) done if present.
- **Static-export ready**: all Study subviews (home, vertical phase map, review screen, card manager with Anki `.txt`/`.csv` import-export) run client-side under `/study` with no dynamic `[id]` server routes so Capacitor static export (`output: "export"`) remains unblocked.
- **Claude SQL interface**: adds `claude_study`, `add_cards`, `add_sessions`, `complete_session`, and a compact `study` block inside `claude_today`.

### D13. Gridlife replaces Notion as single source of truth; Claude uses a compact Postgres SQL interface (Dec 9, 2026)

Supersedes [D11](#d11-notion-stays-the-source-of-truth-gridlife-data-was-a-one-time-import-dec-9-2026). Gridlife now replaces the owner's Notion Money Log, Tasks, and Daily Check-in:
- **Money & flex budgeting**: `Transaction` adds `category` (fixed 12-item list), `excludeFromFlex`, and `0`-amount expenses (covered items logged with a note). Half-month flex spending counts `type = 'expense'` rows with `excludeFromFlex = false` and no `PlannedOccurrence`. Budget parameters (`timezone`, `flexTargetPerHalf`, `paydays`, `savingsFloor`, `studySessionsPerWeek`, `defaultSpendWallet`) live as data on `UserSettings`, never hardcoded.
- **Open-loop & overdue tasks**: `Task` adds `status` (`todo | doing | done | dropped`, synced with `completedAt`), `kind` (`task | decision | waiting`), and `area`. Standalone `todo`/`doing` tasks before today stay actionable in an Overdue section (Done, Move to today, or Drop with a one-line reason saved to `details`); dropped tasks stay in Postgres but are hidden from lists.
- **Daily check-in**: `DailyCheckin` (`unique (userId, date)`) stores only non-habit metrics (Bible Recap day, run km/seconds, study session label, floor day, phone out, notes). Yes/no daily habits stay in `HabitLog`; "spending logged" is derived from transactions or `"no spend"` in notes.
- **Claude SQL interface**: because the owner's Claude assistant connects directly to Supabase via raw SQL and must minimize token usage, nine PL/pgSQL functions in `gridlife` ([CLAUDE_INTERFACE.md](CLAUDE_INTERFACE.md)) handle each daily/payday read or write in one SQL call returning null-stripped `jsonb` with 8-character ID prefixes and an inline updated `flex` block. Schema `gridlife` remains unexposed to the Supabase Data API, with `USAGE` and `EXECUTE` revoked from `PUBLIC`, `anon`, and `authenticated`.

### D12. Dark and light mode only; clean minimal UI across all tabs (Dec 9, 2026)

Global accent color presets/custom hex theming and cyberpunk card effects (holo-grid hover, HUD corner brackets, neon glows, glitch logo, scanlines, split-colored headers) made the app too visually noisy and broke contrast in light mode. The app now offers only **Dark** and **Light** mode (`UserSettings.baseColor` `#000000` / `#ffffff` for backwards-compatible persistence, no DB migration needed). Individual habit and wallet colors are kept for contribution grids and icon badges, automatically darkened when needed in light mode so text and icons stay legible on white cards.

### D11. Notion stays the source of truth; Gridlife data was a one-time import (Dec 9, 2026)

The owner's real data (wallets with opening balances, recurring bills as planned transactions, habits from the calendar routine, open tasks) was loaded once from their Notion workspace and Google Calendar. **There is no sync.** Notion remains the source of truth until the owner says Gridlife replaces it. Do not build a Notion integration or re-import unless asked.

### D10. Tabs render from a client cache, then refresh (Dec 9, 2026)

Tab switches felt slow. Fix: an in-memory GET response cache in `web/lib/api.ts`, pages seeded from it (stale-while-revalidate), and a prefetch of every tab shortly after launch. No new dependency (no React Query/SWR) to keep the change small. See [ARCHITECTURE.md](ARCHITECTURE.md#web-nextjs).

### D9. Habit-task sync writes only the difference (Dec 9, 2026)

`GET /tasks` used to run ~14 sequential queries. It now reads in parallel and writes only what changed (usually nothing). Keep new logic in that function set-based; avoid per-habit round trips.

### D8. API runs in Tokyo (`hnd1`), next to the database (Dec 9, 2026)

Vercel's default region is `iad1` (Washington D.C.), while the database is in Supabase `ap-northeast-1` (Tokyo). Each request makes several queries, so the cross-Pacific round trips dominated latency. `api/vercel.json` pins `regions: ["hnd1"]`. Hobby allows one region per function. If the database ever moves, move this too.

### D7. iOS: Capacitor wrapping the existing Next.js app (Dec 9, 2026)

Options weighed:
- **PWA (Add to Home Screen)**: free and permanent, but the owner wants a real installed app.
- **React Native / Expo rewrite**: duplicates the whole UI.
- **Capacitor around a static export of `web`**: reuses all of the UI, adds native local notifications. **Chosen.**

Trade-off accepted: with a free Apple ID, a sideloaded app expires after **7 days** and must be re-signed (Xcode on the owner's Mac, or SideStore). The owner has a Mac. Do not plan for App Store distribution, push notifications (APNs needs the paid program) or TestFlight. Use local notifications only. See [ROADMAP.md](ROADMAP.md#1-ios-app-capacitor).

### D6. Two Vercel projects from one repo (Dec 9, 2026)

`gridlife` (root `web`) and `gridlife-api` (root `api`). NestJS deploys with zero config as one function. Both auto-deploy `main` and build previews for PRs. Railway config was removed.

### D5. Keep NestJS + Prisma; use Supabase only as Postgres (Dec 9, 2026)

The app already has a working REST API with auth. Rewriting to supabase-js with Row Level Security would have been a rewrite with no gain for one user. Supabase Auth, Storage, Realtime and RLS are **not** used. Prisma connects through the Supavisor pooler (6543, `pgbouncer=true&connection_limit=1`), and migrations use the session pooler (5432) via `directUrl`.

### D4. Gridlife lives in schema `gridlife` inside an existing Supabase project (Dec 9, 2026)

The owner's Supabase free organization was already at its 2-project limit. Rather than pausing another app or paying, Gridlife got its own Postgres schema in an existing project. Both Prisma URLs carry `schema=gridlife`. **Never touch other schemas in that database**: they belong to another app.

### D3. Migrations are applied by hand, not on deploy (Dec 9, 2026)

Running `prisma migrate deploy` from a serverless build is fragile and would run on every preview. Apply migrations manually against Supabase (see [ARCHITECTURE.md](ARCHITECTURE.md#database)), then merge.

### D2. Single user, no sign-up (original design)

No registration endpoint. Users are inserted directly in the database with a bcrypt hash. Multi-tenant features, sharing and public sign-up are out of scope.

### D1. Mobile-first UI (original design)

Bottom tab bar on phones, sidebar on desktop, safe-area aware. The owner mainly uses it on an iPhone. Design every new screen for a phone first.
