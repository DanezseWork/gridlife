# Architectural Decisions

Chronological log of architectural decisions for Gridlife, newest first. Each entry records **what** was decided and **why** so contributors and AI agents do not reverse deliberate trade-offs by accident. When a new decision supersedes an older one, add a new entry and note the superseding link rather than erasing history.

Core constraint across the project: **runs completely on free tiers** (Supabase Free, Vercel Hobby, free Apple ID for local sideloading) with **one owner per deployment**.

---

### D21. Wallet balances never go below zero; auto-posts never back-fill past a balance sync (Dec 16, 2026)

- A row trigger on `gridlife."Transaction"` (`gridlife._transaction_wallet_guard` → `_assert_wallet_nonnegative`) re-checks every wallet a new, edited, or deleted row takes money out of, and raises `GRIDLIFE_WALLET_NEGATIVE` (SQLSTATE `23514`) if its computed balance would drop below `0`. Enforcing it in the database covers every write path at once: REST, planned auto-posts, and the `gridlife.*` assistant SQL functions. The API maps the error to a `400` with a readable message (`WalletBalanceExceptionFilter`). Adjustments are not exempt: a balance sync to a real negative amount is not something an e-wallet, cash, or savings account can have. Credit/debt wallets are out of scope until someone needs them (they would get a per-wallet opt-out).
- `materializeDue` no longer back-fills `autoPost = true` occurrences dated on or before the latest `isAdjustment` transaction in the rule's wallet(s). A balance sync already reflects everything up to its date, so posting an older occurrence (for example after a rule's weekday is edited) double-counts money. Those dates get a `PlannedOccurrence` row with `skippedAt` set instead.
- An auto-post that the wallet can't cover is left unposted (the read does not fail) and posts on a later read once the wallet is funded.

### D20. Mobile UI uses lists + bottom sheets; charts one tap away (Dec 14, 2026)

Streamlines every tab for a `390px` phone viewport without removing features or changing API/database contracts:
- **Lead with the answer, progressive disclosure for the rest**: Today collapses saved check-ins, overdue queues, subtasks, and the month calendar behind compact disclosures; Habits keeps only the check/`+` action on the card row and moves the `Track` toggle and editor into the edit sheet so habit names never truncate; Finance splits into **Overview · Activity · Plan** so net worth, cash flow, budgets, and upcoming items come first while transaction history and the merged past+projected `"If nothing changes"` chart live one tap away.
- **Lists + responsive bottom sheets**: Mobile uses `ListRow` rows (title, one secondary line, right-aligned value) instead of horizontal-scrolling tables, while `Dialog` and `Sheet` render as bottom sheets below `md` (`>= 44px` touch targets, `inputMode="decimal"` on numeric inputs) and centered dialogs on `md+`.
- **Undo over confirm for reversible actions**: Completing/dropping tasks, deleting transactions, skipping expected occurrences, pausing planned rules, and archiving budgets execute optimistically with a 5-second **Undo** toast (`web/store/toast.ts`); two-step confirmations remain only for irreversible deletes (habits, wallets, decks, paused plans).
- **Split Settings**: Settings presents seven independent sub-screens (**Appearance · Money · Income sources & categories · Task areas · Check-in fields · Study · Account**) that each save on their own while staying static-export compatible.

### D19. Budgets are computed limits layered under the flex budget, matched by category or explicit assignment (Dec 11, 2026)

Lets the owner set as many category caps or one-off event/trip limits as needed without replacing the overall spending budget or introducing stored counters:
- **Layered under `flex`, never stored**: `UserSettings.budgetTarget` (`flex`) stays the overall discretionary spending budget and is rendered first in Finance (computed identically in `GET /budgets` and `gridlife.claude_flex`, and surfaced on the Tasks check-in card once spending is logged). Each `Budget` (`budget_period | monthly | weekly | once`) derives `spent`, `left`, `pct`, `daysLeft`, `perDayLeft`, and `status` (`ok` / `warning` at `>= 80%` / `over`) on read from logged expenses.
- **Explicit `budgetId` overrides category match without double counting**: non-adjustment expenses in a budget's window count when `Transaction.budgetId = budget.id OR (budgetId IS NULL AND category = ANY(budget.categories))`. Assigning a meal during travel to a one-off trip budget counts it toward the trip rather than everyday food, and explicitly picking a budget whose categories also match the expense still counts it once. `Transaction.excludeFromFlex` remains strictly `"not flex"` and does not exclude an expense from category or explicit budgets.
- **Non-blocking inline warnings & soft-archive history**: expense forms preselect matching category budgets as automatic, offer active one-off budgets as optional chips, and display an inline warning underneath the amount input whenever saving would push a budget to `warning` or `over` (`POST /transactions` also returns `budgetImpact`). One-off (`once`) budgets remain visible as **Ended** after `endDate` until soft-archived (`archivedAt`), with restore supported and `ON DELETE SET NULL` on `Transaction.budgetId`.
- **Token-compact SQL additions**: adds `gridlife.claude_budgets(p_date)` (`< 600` bytes, zero UUIDs, sorted by `pct DESC`), adds `budgets` to `claude_config`, and extends `log_spend` and `checkin` with optional case-insensitive `"budget"` item matching (`unmatched` fallback without failing the spend) and an additive `"budgets": [{name, left, status}]` summary omitted when no budget was hit — leaving `claude_today`, `claude_flex`, `claude_payday`, and `claude_study` outputs unchanged.

### D18. Income sources are categories; expected income is confirmed on arrival (Dec 10, 2026)

Makes cash-flow origin, expected paydays, ledger corrections, and theoretical balance growth accurate without adding redundant tables:
- **Income sources reuse `Category` (`kind: 'income' | 'both'`)**: rather than introducing a parallel `IncomeSource` table, an income source is simply a `Category` row whose `kind` is `"income"` (or `"both"`), grouped under **Income sources** in Settings and selectable/creatable inline as **Source** chips on income forms. `PlannedTransaction.category` validates against non-archived categories of the matching kind (`income` → `income | both`, `expense` → `expense | both`).
- **Balance adjustments (`Transaction.isAdjustment`)**: opening wallet balances, credit-card opening debt, and `POST /wallets/:id/adjust-balance` reconciliations keep wallet balances derived purely from transactions ([D13](#d13-gridlife-as-primary-system-of-record--compact-postgres-sql-assistant-interface-dec-9-2026)), while `isAdjustment = true` excludes them from received income, expense totals, `GET /finance/summary`, `gridlife.claude_cashflow`, `gridlife.claude_flex`, and `gridlife.claude_payday` month-end category spending.
- **Expected income confirmed on arrival (`PlannedTransaction.autoPost = false`)**: paydays often shift across weekends/holidays and freelance payments land on variable dates. Rules with `autoPost = false` (the UI default for planned income; bills and transfers keep `autoPost = true`) are skipped by read-time `materializeDue` and surface in the Upcoming queue as **Expected** or **Late** until confirmed (`POST /planned-transactions/:id/occurrences/:dueDate/receive`, idempotent), skipped (`POST .../skip` via `PlannedOccurrence.skippedAt`), or auto-linked when a non-adjustment income transaction with matching category and destination wallet is logged within `±7` days (`PlannedTransactionsService.autoLinkExpectedIncome` ↔ `gridlife._auto_link_income`, kept in parity across REST and `gridlife.log_income`).
- **Editable & deletable transactions**: `PATCH /transactions/:id` and `DELETE /transactions/:id` let users fix past mistakes without breaking computed wallet balances. Deleting a transaction linked to a `PlannedOccurrence` returns `autoPost = false` occurrences to **Expected**/**Late** while retaining the `PlannedOccurrence` row with `transactionId = null` for `autoPost = true` rules so `materializeDue` never silently re-posts a deleted bill.
- **Cash-flow summary & discretionary-aware projections**: `GET /finance/summary` and `gridlife.claude_cashflow(p_date)` (`< 600` bytes, zero UUIDs, non-base currencies isolated) report month-to-date received/expected/spent alongside normalized monthly `income − bills − discretionary = net` (`budgetTarget × periods/month`, or trailing 90-day everyday budget-counting average when `budgetPeriod = 'none'` or `budgetTarget = null`). `GET /planned-transactions/projection` (`includeEveryday=true` by default) spreads `everydayPerMonth` evenly per day across the base-currency projection alongside scheduled rules.

### D17. Public, self-hostable, one owner per deployment — contract release & MIT license (Dec 10, 2026)

Completes the expand → migrate → contract rollout begun in [D16](#d16-public-self-hostable-single-owner-architecture-via-expand--migrate--contract-dec-10-2026) and opens the repository for public self-hosting and contribution:
- **Why one owner per deployment**: keeping every deployment strictly single-owner avoids multi-tenant account management, password-reset email infrastructure, abuse/moderation overhead, and complex Row Level Security policies while keeping a personal dashboard well inside free-tier quotas. Anyone who wants Gridlife deploys their own isolated stack in ~15 minutes ([`SELF_HOSTING.md`](SELF_HOSTING.md)).
- **Why one-time `SETUP_TOKEN`**: a fresh deployment starts with `0` rows in `gridlife."User"`. Requiring a constant-time `SETUP_TOKEN` match on `POST /setup` (or local `npm run create-owner`) prevents an unauthenticated passerby from claiming a newly deployed URL during the window between `vercel deploy` and first login. Once `1` user exists, `/setup` permanently returns `409` and `SETUP_TOKEN` can be removed.
- **Why dedicated Postgres schema `gridlife`**: putting all tables, `_prisma_migrations`, and PL/pgSQL functions inside `gridlife` (with `USAGE` and `EXECUTE` revoked from `PUBLIC`, `anon`, and `authenticated`) isolates the data from Supabase's PostgREST Data API by default and lets free-tier users optionally share one Supabase project across two personal apps without colliding in `public`.
- **Contract migration with pre-drop assertions**: `20261210120000_public_release_contract` asserts (`RAISE EXCEPTION`, aborting the transaction) that every non-null legacy `DailyCheckin` and `UserSettings` value already exists in `DailyCheckin.values`, `periodAnchors`, or `budgetTarget` before dropping the legacy columns and removing dual-write paths, `"no spend"` notes parsing, and hardcoded `api/vercel.json` regions (superseding the `vercel.json` pin in [D8](#d8-co-locate-the-api-function-region-with-the-database-dec-9-2026)).
- **Why MIT**: permissive, contributor-friendly licensing (`Copyright (c) 2026 Gridlife contributors`) makes self-hosting, forking, and reusing components friction-free.

### D16. Public self-hostable single-owner architecture via expand → migrate → contract (Dec 10, 2026)

Generalizes all domain configuration into per-user data while preserving [D2](#d2-single-user-no-sign-up-original-design) (one owner per deployment):
- **Per-user data replaces hardcoded assumptions**: fixed transaction category and task area enums become per-user `Category` (`countsTowardBudget`, `kind`, `archivedAt`) and `Area` tables; fixed `DailyCheckin` metric columns become per-user `CheckinField` definitions (`integer | decimal | duration | boolean | text | rating`, pace `group`) stored in `DailyCheckin.values` JSONB plus an explicit `noSpend` boolean; half-month budget assumptions become `UserSettings.budgetPeriod` (`monthly | semi_monthly | biweekly | weekly | none`), `periodAnchors`, `budgetTarget`, and `floorDayLabel` (`"Rest day"` default); default currency is `"USD"`; and flashcard habit auto-completion uses `Deck.completionHabitId`.
- **Expand-first rollout**: migration `20261210002810_public_self_host_expand` added the new tables/columns, backfilled existing data in SQL, added `gridlife.claude_config()`, and dual-wrote legacy columns until the contract migration in [D17](#d17-public-self-hostable-one-owner-per-deployment--contract-release--mit-license-dec-10-2026) dropped them.
- **Guarded first-run claim, onboarding & hardening**: adds `GET /setup/status` + `POST /setup` (`SETUP_TOKEN`), `npm run create-owner`, the skippable `/onboarding` wizard, Settings editors, mandatory production `JWT_SECRET`, `@nestjs/throttler` rate limiting (`5/min` per IP on `/auth/login` and `/setup`), `NEXT_PUBLIC_DEMO_MODE`, and `ENABLE_SWAGGER`.

### D15. Structured evidence-based study sessions, attempts, materials library, and plan packs (Dec 9, 2026)

Rebuilds `StudySession` around evidence-based practice ([`STUDY_SESSIONS.md`](STUDY_SESSIONS.md)):
- **Versioned `content` JSON (`v: 1`) + dual validation**: `StudySession` adds `minutes` (`60` default) and `content` (`objectives`, `doneWhen`, `skills`, `outOfScope`, `warmup` with interleaved `fromDeck`, `primer`, `steps`, `deliverable`, `rubric`, `reflection`, `reference`, `cardSeeds`, `draft`), validated identically in NestJS (`session-content.validator.ts`) and Postgres (`gridlife._validate_session_content`).
- **Materials & resumable attempts**: `StudyMaterial` (unique `(userId, url)` when `url IS NOT NULL`) and `StudySessionMaterial` store shared free study resources without server-side link fetches. `StudySessionAttempt` (partial unique index allowing at most one `in_progress` attempt per session) persists step timers, hint usage, `aiUsed`, deliverables, `0–2` rubric scores, confidence before/after, and reflections across devices.
- **Mastery gating & honest progression**: XP stays derived (`20`/finished attempt + `5` when a deliverable was submitted; self-ratings never change XP). Phase boss `"Mark passed"` stays manual, gated on a finished `checkpoint` attempt with `>= 80%` `Solo` and zero `Not yet` criteria (`CHECKPOINT_SOLO_THRESHOLD = 0.8`), offering `"Create fix session"` (`rebuild`) when below threshold.
- **Zero-API authoring & SQL functions**: adds `"Copy AI prompt"` + validated JSON import, portable Plan Packs (`examples/study-packs/sql-fundamentals.json`), read-only `"Study: <session title>"` on `DailyCheckin` derived from finished attempts, and `get_session`, `set_session_content`, `add_materials`, `session_report`.

### D14. Study tab with derived progression and server-side FSRS flashcards (Dec 9, 2026)

Adds the **Study** tab (`/study`), combining ordered study plans (`StudyPlan` → `StudyPhase` → `StudySession` ladder with `build | rebuild | explain | checkpoint` sessions and manual boss checkpoints) with flashcards (`Deck` → `Card` → `ReviewLog`):
- **Server-side FSRS (`ts-fsrs`)**: spaced-repetition scheduling runs exclusively on the API so every client (web, future Capacitor iOS app, SQL reads) stays consistent. Day boundaries for due queues, daily `newPerDay` caps (reviews shown before new cards), XP caps, and streaks follow `UserSettings.timezone`.
- **Zero stored progression counters**: XP (`1`/review capped at `100`/day, `20`/session, `100`/passed checkpoint), level (`100 + 25 * (L - 1)` XP per level), and study streak (preserved across `DailyCheckin.floorDay = true` days) are derived on read so counters can never drift.
- **Habit hooks**: completing a session marks `StudyPlan.linkedHabitId` done for that day; clearing a deck's daily queue marks its linked habit (`Deck.completionHabitId` as of [D16](#d16-public-self-hostable-single-owner-architecture-via-expand--migrate--contract-dec-10-2026)) done.
- **Static-export ready**: all Study subviews run client-side under `/study` with no dynamic `[id]` server routes so Capacitor static export (`output: "export"`) remains unblocked.

### D13. Gridlife as primary system of record + compact Postgres SQL assistant interface (Dec 9, 2026)

Supersedes [D11](#d11-superseded-by-d13-initial-external-notes-import-without-two-way-sync-dec-9-2026). Gridlife becomes the primary source of truth for budgets, open-loop tasks, and daily check-ins:
- **Discretionary spending budgets**: `Transaction` adds `category`, `excludeFromFlex`, and `0`-amount covered expenses. Discretionary budget windows exclude auto-posted `PlannedOccurrence` bills (generalized to configurable `budgetPeriod` and `Category.countsTowardBudget` in [D16](#d16-public-self-hostable-single-owner-architecture-via-expand--migrate--contract-dec-10-2026)).
- **Open-loop & overdue tasks**: `Task` adds `status` (`todo | doing | done | dropped`, synced with `completedAt`), `kind` (`task | decision | waiting`), and `area`. Standalone `todo`/`doing` tasks before today surface in an actionable Overdue section (Done, Move to today, or Drop with a reason).
- **Daily check-in**: `DailyCheckin` (`unique (userId, date)`) records daily metrics, rest/floor days, and notes alongside yes/no `HabitLog` streaks (generalized to user-defined `CheckinField`s + `noSpend` in [D16](#d16-public-self-hostable-single-owner-architecture-via-expand--migrate--contract-dec-10-2026)).
- **Assistant SQL interface**: compact single-call PL/pgSQL functions in `gridlife` ([`ASSISTANT_SQL.md`](ASSISTANT_SQL.md)) return null-stripped `jsonb` with 8-character ID prefixes and inline budget status while keeping `gridlife` unexposed to PostgREST.

### D12. Dark and light mode only; clean minimal UI across all tabs (Dec 9, 2026)

Custom neon accent presets and decorative card effects hurt readability and contrast in light mode. Gridlife offers **Dark** and **Light** mode (`UserSettings.baseColor` `#000000` / `#ffffff`) with clean minimal cards, while keeping individual habit and wallet colors (automatically adjusted for contrast on light surfaces) for contribution grids and icon badges.

### D11. [Superseded by D13] Initial external notes import without two-way sync (Dec 9, 2026)

*Superseded by [D13](#d13-gridlife-as-primary-system-of-record--compact-postgres-sql-assistant-interface-dec-9-2026).* During initial prototyping, wallets, recurring bills, habits, and tasks were imported once from external notes/calendars without building an ongoing two-way sync integration. Gridlife is now a standalone primary system of record and intentionally does not maintain external note-tool sync connectors.

### D10. Tabs render from a client cache, then refresh (Dec 9, 2026)

To eliminate tab-switch spinners without adding a heavy data-fetching library, `web/lib/api.ts` keeps an in-memory `Map` of recent `GET` responses, pages initialize from `peekCached` (stale-while-revalidate), and `DataPrefetch` warms core routes shortly after launch. See [`ARCHITECTURE.md`](ARCHITECTURE.md#client-caching--prefetch).

### D9. Habit-task sync writes only the difference (Dec 9, 2026)

`GET /tasks` previously issued ~14 sequential queries per load. It now reads habits, logs, skips, and existing habit-linked tasks in parallel and writes only the diff (zero writes on repeat loads). Keep all read-time sync paths set-based.

### D8. Co-locate the API Function Region with the database (Dec 9, 2026)

*Updated by [D17](#d17-public-self-hostable-one-owner-per-deployment--contract-release--mit-license-dec-10-2026).* Vercel's default Function Region (`iad1`, Washington, D.C.) adds hundreds of milliseconds of cross-region round trips if your Supabase Postgres instance lives in Europe or Asia-Pacific, which compounds across multi-query requests. Vercel Hobby allows one region per project: each deployer sets **Function Region** in the Vercel dashboard to match their Supabase database region (`api/vercel.json` no longer hardcodes a region so forks deploy cleanly anywhere).

### D7. iOS: Capacitor wrapping a static export of `web` (Dec 9, 2026)

Options weighed:
- **PWA (Add to Home Screen)**: free and zero-build, but lacks native local-notification scheduling reliability.
- **React Native / Expo rewrite**: duplicates the entire UI.
- **Capacitor around a static export of `web`**: reuses 100% of the UI and supports device-scheduled `@capacitor/local-notifications`. **Chosen.**

Trade-off: sideloading via Xcode with a free Apple ID requires re-signing every **7 days** (or auto-refreshing via SideStore), and push notifications (APNs) are skipped in favor of device-scheduled local notifications so no paid Apple Developer Program is required.

### D6. Two Vercel projects from one monorepo (Dec 9, 2026)

Deploy `web/` and `api/` as two separate Vercel Hobby projects pointing at the same repository (`Root Directory: web` and `Root Directory: api`). NestJS runs as a single serverless function with zero paid infrastructure.

### D5. Keep NestJS + Prisma; use Supabase strictly as managed PostgreSQL (Dec 9, 2026)

Gridlife uses standard PostgreSQL via Prisma (`:6543` Supavisor Transaction pooler with `pgbouncer=true&connection_limit=1` at runtime; `:5432` Session pooler via `DIRECT_URL` for `prisma migrate`). Supabase Auth, Storage, Realtime, and PostgREST are not used, keeping the app portable to any PostgreSQL 16 host.

### D4. Dedicated `gridlife` PostgreSQL schema (Dec 9, 2026)

All Gridlife tables and `_prisma_migrations` live in schema `gridlife` (`schema=gridlife` on both connection URLs) rather than `public`. This isolates Gridlife from PostgREST defaults and lets self-hosters optionally run Gridlife inside an existing free-tier Postgres database without touching other schemas.

### D3. Manual migrations before deploy (Dec 9, 2026)

Running `prisma migrate deploy` automatically inside serverless build steps is fragile and would execute against production on preview builds. Migrations are applied deliberately via `npx prisma migrate deploy` before deploying code.

### D2. Single user, no public sign-up (original design)

One owner per deployment. Multi-tenant accounts, sharing, and open public registration are permanently out of scope.

### D1. Mobile-first UI (original design)

Fixed bottom navigation on phones, sticky sidebar on desktop, and safe-area inset support for notched mobile screens. Every new screen is designed for a phone viewport first.
