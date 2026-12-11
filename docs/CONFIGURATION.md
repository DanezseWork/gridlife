# Configuration Reference

Complete reference for Gridlife's environment variables (`api` and `web`) and per-user runtime settings.

---

## 1. Environment Variables

### API (`api/.env` locally · Vercel API project in production)

| Variable | Required? | Default | Example | Description |
|----------|-----------|---------|---------|-------------|
| `DATABASE_URL` | **Required** | — | `postgresql://postgres:postgres@localhost:5433/gridlife?schema=gridlife` | Runtime PostgreSQL URL. On Supabase, use the **Transaction pooler** (`:6543`) with `?pgbouncer=true&connection_limit=1&schema=gridlife`. |
| `DIRECT_URL` | **Required** | — | `postgresql://postgres:postgres@localhost:5433/gridlife?schema=gridlife` | Direct / Session pooler PostgreSQL URL (`:5432`) with `?schema=gridlife`, used by `prisma migrate`. |
| `JWT_SECRET` | **Required in prod** | Dev-only local fallback | `a8f5...` (`32+` random chars) | Secret signing Bearer JWTs. In production (`NODE_ENV=production` or `VERCEL=1`), the server refuses to boot if unset and logs a warning if shorter than 32 characters. |
| `JWT_EXPIRES_IN` | Optional | `7d` | `14d` | JWT lifetime string (`ms` / `jsonwebtoken` duration syntax, e.g. `7d`, `24h`). |
| `PORT` | Optional | `3000` | `3000` | HTTP port when running NestJS standalone (`npm run start:dev` / `start:prod`). Ignored by Vercel serverless invocation. |
| `CORS_ORIGIN` | Optional | `http://localhost:3001` | `https://my-gridlife.vercel.app` | Comma-separated list of allowed frontend origins (exact scheme + host + optional port; no wildcards). Include `capacitor://localhost` if running an iOS Capacitor build. |
| `SETUP_TOKEN` | Optional | Unset (disabled) | `setup_9c3e...` | One-time secret enabling `POST /setup` when `0` users exist in `gridlife."User"`. Compared in constant time (`SHA-256` + `timingSafeEqual`). Remove after claiming your deployment. |
| `ENABLE_SWAGGER` | Optional | `false` in prod, `true` in dev | `false` | Serves interactive OpenAPI docs at `/api/docs`. Automatically enabled when `NODE_ENV !== 'production'`; keep unset or `false` in production. |

### Web (`web/.env.local` locally · Vercel Web project in production)

> `NEXT_PUBLIC_*` variables are baked into the client bundle at **build time** (`npm run build`). Changing them in Vercel requires triggering a new deployment.

| Variable | Required? | Default | Example | Description |
|----------|-----------|---------|---------|-------------|
| `NEXT_PUBLIC_API_URL` | Optional (local), **Required** (prod) | `http://localhost:3000` | `https://my-gridlife-api.vercel.app` | Base URL of the Gridlife API (no trailing slash). |
| `NEXT_PUBLIC_DEMO_MODE` | Optional | `false` | `true` | When `"true"`, displays and prefills the local demo credentials (`demo@example.com` / `password123`) on `/login`. Leave unset or `false` in production. |

---

## 2. User Settings (`UserSettings` & Domain Configuration)

All personal preferences live as database rows owned by the single user — editable during **`/onboarding`** or anytime in **Settings** (`PATCH /settings` and resource endpoints).

### Locale & Appearance

| Setting | Default | Options / Format | Behavior |
|---------|---------|------------------|----------|
| `currency` | `"USD"` | `USD`, `EUR`, `GBP`, `JPY`, `AUD`, `CAD`, `SGD`, `CHF`, `PHP`, `INR`, `CNY`, `KRW`, `THB`, `MYR`, `IDR`, `VND`, `HKD`, `NZD` | Default currency for new wallets, budget targets, and savings floor. Individual wallets can still use their own currency. |
| `timezone` | `"UTC"` | Valid IANA timezone (e.g. `"UTC"`, `"America/New_York"`, `"Europe/London"`, `"Asia/Singapore"`) | Used server-side for FSRS flashcard day boundaries, daily `newPerDay` limits, study session date attribution, and all `gridlife.*` SQL functions. |
| Theme (`baseColor` / `accentColor`) | `#000000` / `#ffffff` (Dark) | Dark (`#000000` / `#ffffff`) or Light (`#ffffff` / `#000000`) | Clean Dark or Light surface mode. Per-habit and per-wallet badge colors adjust automatically for contrast in Light mode. |

---

### Spending Budget Periods (`budgetPeriod`, `periodAnchors`, `budgetTarget`)

Discretionary budget tracking sums `Transaction` rows where:
- `type = 'expense'`
- `isAdjustment = false`
- `excludeFromFlex = false`
- the transaction was **not** materialized from a `PlannedTransaction` (`PlannedOccurrence` is absent, so recurring bills don't eat into daily discretionary budgets)
- the transaction's `Category` has `countsTowardBudget = true`

Period boundaries are computed identically in TypeScript (`api/src/common/budget-period.utils.ts`) and PostgreSQL (`gridlife._budget_period_bounds`).

| `budgetPeriod` | `periodAnchors` JSON Shape | Examples | How Bounds Work |
|----------------|----------------------------|----------|-----------------|
| `"monthly"` (default) | `[day]` where `day` is `1..31` or `"last"` | `[1]` (calendar month)<br>`[25]` (25th to 24th)<br>`["last"]` (last day of month) | Starts on the anchor day each month and ends the day before the next anchor. Day numbers like `31` clamp automatically to `28`/`29`/`30` in shorter months. |
| `"semi_monthly"` | `[d1, d2]` (`2–4` distinct markers `1..31` or `"last"`) | `[1, 15]` (1st–14th, 15th–end)<br>`[15, "last"]` (15th to day-before-last, last day to 14th) | Splits each month across two (or up to four) recurring payday/reset dates, clamping to month length. |
| `"biweekly"` | `{"anchor": "YYYY-MM-DD"}` | `{"anchor": "2026-01-09"}` | Rolling 14-day windows (`anchor + 14k` through `anchor + 14k + 13`) extending both backward and forward from any reference payday. |
| `"weekly"` | `{"weekStart": 0..6}` (`0 = Sun .. 6 = Sat`) | `{"weekStart": 1}` (Monday–Sunday)<br>`{"weekStart": 0}` (Sunday–Saturday) | 7-day windows starting on `weekStart`. |
| `"none"` | `[]` | `[]` | Disables discretionary budget targets; SQL read/write functions omit the `flex` summary block. |

Additional finance settings on `UserSettings`:
- **`budgetTarget`** (`Decimal?`): Optional target spending cap per budget period in `currency`. Also determines normalized monthly discretionary spending (`monthly × 1`, `semi_monthly × 2`, `biweekly × 26/12`, `weekly × 52/12`) in `GET /finance/summary`, `gridlife.claude_cashflow`, and `GET /planned-transactions/projection?includeEveryday=true` (falling back to the trailing 90-day everyday budget-counting expense average when `budgetPeriod = "none"` or `budgetTarget = null`).
- **`savingsFloor`** (`Decimal?`): Optional minimum reserve threshold surfaced in periodic financial summaries (`claude_payday`).
- **`defaultSpendWallet`** (`String?`): Default wallet name used when logging quick expenses without specifying a wallet, and the default base-currency wallet from which daily-spread discretionary spending is deducted in balance projections.
- **`0`-amount expenses**: Immediate `expense` transactions permit `amount = 0` so covered/hosted items can still be logged with a note (`income` and `transfer` require `>= 0.01`).
- **Balance adjustments (`Transaction.isAdjustment`)**: Wallet opening balances (`Initial balance`), credit card `Opening debt`, and reconciliations (`POST /wallets/:id/adjust-balance` or toggling **Balance adjustment** when editing a transaction) set `isAdjustment = true` so wallet balances update without inflating income, expense, cash-flow, or discretionary budget totals.
- **Expected income (`PlannedTransaction.autoPost`)**: Planned rules support `category` (validated against matching-kind categories) and `autoPost` (`true` default in the schema; the Finance UI defaults `autoPost` to `false` for planned income so paychecks show as **Expected** / **Late** until confirmed on arrival or auto-linked within `±7` days).

---

### Layered Budgets (`/budgets`)

In addition to the overall discretionary spending budget (`UserSettings.budgetTarget` / `flex`), you can create any number of narrower category or one-off budgets (`unique (userId, lower(name))` among non-archived budgets):
- **`period`**:
  - `"budget_period"` — uses the same window bounds as your overall `UserSettings.budgetPeriod` (`budget-period.utils.ts` ↔ `gridlife._budget_period_bounds`, falling back to calendar month if `budgetPeriod = "none"`).
  - `"monthly"` — calendar month (`YYYY-MM-01` through month end).
  - `"weekly"` — Monday–Sunday in `UserSettings.timezone`.
  - `"once"` — fixed `startDate` through `endDate` (e.g. a trip or event); after `endDate`, the budget displays as **Ended** until soft-archived.
- **`categories`** (`String[]`) & **`Transaction.budgetId`**:
  - Non-adjustment `expense` transactions dated inside a budget's window count when `budgetId = budget.id` **or** `(budgetId IS NULL AND category = ANY(budget.categories))`.
  - Picking an explicit `budgetId` (e.g. assigning a restaurant meal during travel to a one-off trip budget) overrides category matching without double counting.
  - `Transaction.excludeFromFlex` excludes an expense only from the overall `flex` spending budget, not from category or explicit budgets.
- **`status`** & **`archivedAt`**: Computed on read (`"ok"` `< 80%`, `"warning"` at `>= 80%`, `"over"` when `spent > amount`). Deleting a budget soft-archives it (`archivedAt`), and archived budgets can be restored anytime.

---

### Transaction Categories & Income Sources (`/categories`)

Each category belongs to the user (`unique (userId, slug)`):
- **`name`** & **`slug`**: Display name (e.g. `"Food & Dining"` or `"Paycheck"`) and lowercase identifier (`"food"`, `"paycheck"`, auto-generated if omitted).
- **`kind`**: `"expense"`, `"income"`, or `"both"`. Categories with `kind` `"income"` (or `"both"`) act directly as **Income sources** — grouped under **Income sources** in **Settings → Categories** and rendered as source chips (with inline **+ New source**) when logging or scheduling income.
- **`countsTowardBudget`** (`Boolean`, default `true`): Set `false` on categories like `"savings"`, `"investment"`, or income sources so transfers/allocations logged as expenses don't count against your spending budget.
- **`color`**, **`icon`**, **`sortOrder`**: Badge styling and drag-and-drop order.
- **`archivedAt`**: Categories referenced by existing `Transaction` or `PlannedTransaction` rows cannot be hard-deleted (`400 Bad Request`); archive them instead so historical transactions and rules stay intact while hiding the slug from new pickers.

---

### Task Areas (`/areas`)

Per-user life/work buckets (`unique (userId, slug)`), e.g. `work`, `health`, `money`, `personal`, `learning`:
- Used alongside Task **`status`** (`todo | doing | done | dropped`) and **`kind`** (`task | decision | waiting`).
- Like categories, areas with existing tasks are archived rather than hard-deleted.

---

### Daily Check-in Fields (`/checkins/fields`)

Per-user metrics rendered on the **Daily check-in** card on `/tasks` and stored in `DailyCheckin.values` JSONB (`unique (userId, key)`):

| `type` | Stored JSON Value | UI Control & Input Format | Options |
|--------|-------------------|---------------------------|---------|
| `"integer"` | Integer number (e.g. `8500`) | Numeric input (`step="1"`) | Optional `unit` (e.g. `"steps"`, `"pages"`), `min`, `max`, `placeholder`, `group` |
| `"decimal"` | Number rounded up to 4 decimals (e.g. `7.5`) | Decimal input (`step="any"`) | Optional `unit` (e.g. `"km"`, `"mi"`, `"h"`), `min`, `max`, `placeholder`, `group` |
| `"duration"` | Integer total seconds (e.g. `1650`) | Text input accepting `mm:ss` (`27:30`), `h:mm:ss` (`1:05:00`), or integer seconds (SQL/API) | Optional `min` (default `0`), `max`, `placeholder` |
| `"boolean"` | `true` (omitted when unchecked) | Pill toggle button next to Rest day & No spend | — |
| `"text"` | Trimmed string (`≤ 2000` chars) | Single-line text input | Optional `placeholder` |
| `"rating"` | Integer (default `1..5`) | Row of tap-to-toggle numeric rating chips | `min` (default `1`), `max` (default `5`, up to 10 chips) |

- **Automatic Pace Groups (`group`)**: If one `decimal`/`integer` field with a distance unit (`km`, `mi`, `mile`, `miles`, `m`, `yd`, `yds`) and one `duration` field share the same non-empty `group` string (e.g. `group: "run"`), the check-in card automatically calculates and displays live pace (e.g. `5:30 /km` or `8:45 /mi`).
- **Built-in check-in toggles & derived badges**:
  - **`noSpend`**: Marks spending as accounted for on zero-transaction days (`spendingLogged = txCount > 0 || noSpend`).
  - **`floorDay`** (labeled by **`floorDayLabel`**, default `"Rest day"`): Protects your study streak across planned rest, travel, or sick days without awarding XP.
  - **Study badge**: Read-only `"Study: <session title>"` chip derived automatically from `StudySessionAttempt` rows finished on that date in `UserSettings.timezone`.

---

### Study Settings

- **`Deck.completionHabitId`**: Optional link from any flashcard `Deck` to any `Habit`. When you clear all due reviews and remaining daily `newPerDay` cards for that deck, Gridlife automatically logs completion on the linked habit for today.
- **`Deck.newPerDay`** (default `10`): Cap on new cards introduced per local day; due review cards are always scheduled ahead of new cards.
- **`StudyPlan.linkedHabitId`**: Optional link from a `StudyPlan` to a `Habit`; finishing any session attempt in that plan marks the habit complete for today.
- **`StudyPlan.schedule`**: Optional JSON `{"days": [1, 4], "time": "08:00"}` (`0 = Sun .. 6 = Sat`, 24-hour `"HH:MM"`) surfacing the next scheduled study slot label on the Study tab.
- **`UserSettings.studySessionsPerWeek`**: Optional weekly session target (`0–50`) used for 14-day review comparisons in `gridlife.claude_payday()`.
