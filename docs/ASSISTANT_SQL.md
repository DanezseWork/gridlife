# Optional SQL Assistant Interface (`gridlife.*`)

Gridlife includes an optional set of **20 PL/pgSQL functions** inside the `gridlife` schema designed for AI assistants (such as Claude via the Supabase MCP server) as well as **any SQL client** (`psql`, TablePlus, DBeaver, or custom scripts).

---

## Why a SQL Function Interface?

When an LLM assistant inspects or updates daily state through fine-grained REST endpoints or raw multi-table SQL joins, it burns multiple round trips and thousands of tokens on UUIDs, null columns, and schema discovery.

Each `gridlife.*` function encapsulates one complete daily or review workflow in **a single SQL call**:
- Resolves the single owner in `gridlife."User"` and computes `"today"` in `UserSettings.timezone` (`p_date` defaults to local today).
- Preserves all application invariants (`Task.status` ↔ `completedAt`, one `HabitLog` per `(habitId, completedDate)`, sequential `StudyPhase` unlocking, computed wallet balances, derived XP/level/streak, category/area/check-in field validation).
- Strips `null` fields (`jsonb_strip_nulls`), omits full UUIDs (using human names/slugs or 8-character task/session ID prefixes `id8`), avoids per-transaction dumps in summary endpoints, uses short `snake_case` keys, rounds currency amounts to 2 decimals as plain numbers, and embeds the updated `flex` spending-budget summary directly inside write responses (omitted when `UserSettings.budgetPeriod = 'none'`). Summary payloads stay under ~600 bytes (`< 1 KB` enforced in e2e tests).

---

## Connecting Claude (or Any MCP Client) via Supabase MCP

You can connect Claude Desktop, Claude Code, or any MCP-capable client using the official [Supabase MCP Server](https://github.com/supabase-community/supabase-mcp) scoped to your Supabase project:

### Read-only mode (recommended if you only want daily briefings & reviews)

```json
{
  "mcpServers": {
    "gridlife-db": {
      "command": "npx",
      "args": [
        "-y",
        "@supabase/mcp-server-supabase@latest",
        "--project-ref=<your-supabase-project-ref>",
        "--read-only"
      ],
      "env": {
        "SUPABASE_ACCESS_TOKEN": "<your-supabase-personal-access-token>"
      }
    }
  }
}
```

### Read-write mode (to log check-ins, tasks, spending, and study content)

Omit `--read-only` from `args`. Instruct your assistant to call **`SELECT gridlife.claude_config();` first** in a new session to discover your active categories, task areas, check-in fields, budget period, and wallets, and to interact exclusively through `SELECT gridlife.<fn>(...)`.

### Security Trade-Off

> **Important:** The Supabase MCP connector (or any direct Postgres connection) can execute arbitrary SQL against the connected Supabase project with database-level privileges — it does not go through the NestJS JWT layer.
>
> - **Use a dedicated Supabase project** when granting read-write MCP access, or pass `--read-only` when you only want summaries.
> - **Keep `gridlife` out of Supabase Data API → Exposed schemas.** Gridlife's migrations explicitly `REVOKE USAGE ON SCHEMA gridlife` and `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA gridlife` from `PUBLIC`, `anon`, and `authenticated` so public PostgREST keys can never call these functions.

---

## Discovery First: `gridlife.claude_config()`

Always call `gridlife.claude_config()` first so your client or assistant knows the deployment's configured currency, timezone, budget period, active category/area slugs, income sources (`kind` `"income"` or `"both"`), active planned income rules (`expected_income`), layered budgets (`budgets`), check-in field keys/types, and wallets.

```sql
SELECT gridlife.claude_config();
```
```json
{
  "settings": {
    "currency": "USD",
    "timezone": "UTC",
    "budget_period": "monthly",
    "period_anchors": [1],
    "budget_target": 1500,
    "savings_floor": 10000,
    "study_sessions_per_week": 3,
    "default_spend_wallet": "Checking",
    "floor_day_label": "Rest day"
  },
  "categories": [
    {"slug": "food", "name": "Food & Dining", "kind": "expense", "counts_toward_budget": true},
    {"slug": "savings", "name": "Savings", "kind": "both", "counts_toward_budget": false},
    {"slug": "income", "name": "Income", "kind": "income", "counts_toward_budget": false},
    {"slug": "paycheck", "name": "Paycheck", "kind": "income", "counts_toward_budget": false}
  ],
  "income_sources": [
    {"slug": "savings", "name": "Savings"},
    {"slug": "income", "name": "Income"},
    {"slug": "paycheck", "name": "Paycheck"}
  ],
  "expected_income": [
    {"note": "Bi-weekly paycheck", "category": "paycheck", "amount": 2200, "schedule": "weekly Fri", "wallet": "Checking", "auto_post": false}
  ],
  "budgets": [
    {"name": "Food & Groceries", "amount": 450, "period": "monthly", "categories": ["food", "groceries"]},
    {"name": "Weekend Coast Trip", "amount": 600, "period": "once", "categories": []}
  ],
  "areas": [
    {"slug": "work", "name": "Work"},
    {"slug": "health", "name": "Health"}
  ],
  "checkin_fields": [
    {"key": "mood", "label": "Mood", "type": "rating", "min": 1, "max": 5},
    {"key": "run_km", "label": "Run distance", "type": "decimal", "unit": "km", "min": 0, "group": "run"},
    {"key": "run_seconds", "label": "Run time", "type": "duration", "min": 0, "group": "run"}
  ],
  "wallets": [
    {"name": "Checking", "currency": "USD"},
    {"name": "Savings", "currency": "USD"}
  ]
}
```

---

## Read Functions

### `gridlife.claude_today(p_date date default null)`
Returns habits due today, open standalone tasks (`todo` / `doing`, flagging overdue items), today's check-in (`spending_logged` is `true` when at least one transaction exists on `p_date` or `noSpend = true`), today's transactions, a compact `study` block (when study plans or decks exist), and the current `flex` budget window.

```sql
SELECT gridlife.claude_today();
```
```json
{
  "date": "2026-06-16",
  "habits": [
    {"name": "Morning Run", "done": true},
    {"name": "Drink water", "done": false, "count": 4, "target": 8}
  ],
  "tasks": [
    {"id8": "a1b2c3d4", "title": "Submit expense report", "due": "2026-06-14", "status": "todo", "kind": "waiting", "area": "work", "overdue": true},
    {"id8": "e5f60718", "title": "Buy groceries", "due": "2026-06-16", "status": "todo", "kind": "task"}
  ],
  "checkin": {
    "values": {"mood": 4, "run_km": 5},
    "floor_day": false,
    "no_spend": false,
    "spending_logged": true
  },
  "tx": [
    {"amount": 18, "category": "food", "wallet": "Checking", "note": "Lunch"}
  ],
  "study": {
    "cards_due": 12,
    "next_session": "Build B-tree benchmark"
  },
  "flex": {
    "period": "monthly",
    "start": "2026-06-01",
    "end": "2026-06-30",
    "target": 1500,
    "spent": 420,
    "left": 1080,
    "days_left": 15,
    "per_day_left": 72,
    "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}
  }
}
```

### `gridlife.claude_flex(p_date date default null)`
Computes discretionary spending for the current and previous budget periods (`monthly | semi_monthly | biweekly | weekly`), excluding planned bill occurrences, `excludeFromFlex = true` transactions, balance adjustments (`isAdjustment = true`), and categories with `countsTowardBudget = false`. Returns `NULL` when `budgetPeriod = 'none'`.

```sql
SELECT gridlife.claude_flex();
```
```json
{
  "period": "monthly",
  "start": "2026-06-01",
  "end": "2026-06-30",
  "target": 1500,
  "spent": 420,
  "left": 1080,
  "days_left": 15,
  "per_day_left": 72,
  "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}
}
```

### `gridlife.claude_budgets(p_date date default null)`
Computes active (`archivedAt IS NULL`) category and one-off budgets for `p_date` (default: local today in `UserSettings.timezone`), sorted by `pct` descending. Matches non-adjustment expenses dated in each budget's current window (`budget_period | monthly | weekly | once`) where `budgetId = budget.id OR (budgetId IS NULL AND category = ANY(budget.categories))`.

```sql
SELECT gridlife.claude_budgets();
```
```json
[
  {
    "name": "Food & Groceries",
    "amount": 450,
    "spent": 360,
    "left": 90,
    "pct": 80,
    "status": "warning",
    "window": {"start": "2026-06-01", "end": "2026-06-30"},
    "per_day_left": 6
  },
  {
    "name": "Weekend Coast Trip",
    "amount": 600,
    "spent": 198,
    "left": 402,
    "pct": 33,
    "status": "ok",
    "window": {"start": "2026-06-12", "end": "2026-06-21"},
    "per_day_left": 67
  }
]
```

### `gridlife.claude_payday(p_date date default null)`
Periodic financial and open-loop review: previous budget period summary, 14-day study count + latest finished study session title, overdue tasks, upcoming 14-day planned bills, computed wallet balances, and `savings_floor`. On the last calendar day of a month, also includes `month_spend_by_category` (excluding `isAdjustment = true`) and `next_month_bills_total`.

```sql
SELECT gridlife.claude_payday('2026-06-30');
```
```json
{
  "date": "2026-06-30",
  "prev_flex": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500},
  "study": {"done": 5, "target": 6, "latest_session": "Build B-tree benchmark"},
  "overdue_tasks": [
    {"id8": "a1b2c3d4", "title": "Submit expense report", "due": "2026-06-14", "status": "todo", "kind": "waiting", "area": "work"}
  ],
  "upcoming_bills": {
    "items": [{"due": "2026-07-05", "amount": 65, "note": "Internet plan", "wallet": "Checking"}],
    "total": 65
  },
  "wallets": [
    {"name": "Checking", "currency": "USD", "balance": 2450},
    {"name": "Savings", "currency": "USD", "balance": 12500}
  ],
  "savings_floor": 10000,
  "month_spend_by_category": {"housing": 1200, "food": 420, "bills": 130},
  "next_month_bills_total": 1330
}
```

### `gridlife.claude_cashflow(p_date date default null)`
Compact monthly cash-flow summary matching `GET /finance/summary` for the calendar month containing `p_date` (default: local today in `UserSettings.timezone`):
- **`balance` & `mtd`**: Base-currency (`UserSettings.currency`) computed wallet balance, month-to-date received income (total and `by_source`, excluding `isAdjustment = true` and transfers), remaining `expected` income this month (unreceived, unskipped `autoPost = false` occurrences plus future `autoPost = true` occurrences), `spent` split into `planned` (linked to a `PlannedOccurrence`) and `everyday` (excluding adjustments), and month-to-date `net`.
- **`per_month` & `projected`**: Normalized monthly `income` and `bills` from active rules (`weekly × 52/12`, `monthly × days`, `yearly × days/12`), `discretionary` (`budgetTarget × periods/month`, falling back when `budgetPeriod = 'none'` or `budgetTarget IS NULL` to the trailing 90-day everyday budget-counting spend divided by `3`), `net`, `savings_rate` (`net / income`, omitted when `income = 0`), and projected base-currency balances at 3, 6, and 12 months (`balance + k * per_month.net`).
- **`other_currencies`**: Non-base currencies are listed separately (omitted when empty) and never mixed into base-currency numbers without FX.

```sql
SELECT gridlife.claude_cashflow();
```
```json
{
  "month": "2026-06",
  "currency": "USD",
  "balance": 9420,
  "mtd": {
    "received": 3000,
    "by_source": {"paycheck": 2400, "freelance": 600},
    "expected": 2400,
    "spent": {"planned": 1200, "everyday": 180, "total": 1380},
    "net": 1620
  },
  "per_month": {
    "income": 4800,
    "bills": 1200,
    "discretionary": 1500,
    "net": 2100,
    "savings_rate": 0.44
  },
  "projected": {"m3": 15720, "m6": 22020, "m12": 34620}
}
```

### `gridlife.claude_study(p_date date default null)`
Returns derived `streak`, `level`, and `xp`, overall `cards_due` (due reviews) and `new_left` (remaining daily new-card allowance), and per-plan progress (`next_session` includes `minutes` and up to 3 `objectives`).

```sql
SELECT gridlife.claude_study();
```
```json
{
  "date": "2026-06-16",
  "streak": 5,
  "level": 3,
  "xp": 265,
  "cards_due": 4,
  "new_left": 8,
  "plans": [
    {
      "id8": "f1e2d3c4",
      "title": "SQL Fundamentals",
      "current_phase": "Indexes & Explain Plans",
      "next_session": {
        "id8": "b7a8c9d0",
        "title": "Build B-tree benchmark",
        "kind": "build",
        "minutes": 60,
        "objectives": ["Compare seq scan and index-only scan timings"]
      },
      "sessions_14d": 4,
      "cards_due": 4,
      "new_left": 8
    }
  ]
}
```

### `gridlife.get_session(id_or_text text)`
Matches uniquely by 8-char `id8` or case-insensitive title substring across active plans; returns the session with `content`, ordered `materials`, and `attempts` summary.

```sql
SELECT gridlife.get_session('b7a8c9d0');
```
```json
{
  "session": {
    "id8": "b7a8c9d0",
    "title": "Build B-tree benchmark",
    "kind": "build",
    "minutes": 60,
    "phase": "Indexes & Explain Plans",
    "plan": "SQL Fundamentals",
    "content": {
      "v": 1,
      "objectives": ["Compare seq scan vs index-only scan"],
      "doneWhen": ["EXPLAIN ANALYZE timings recorded"],
      "skills": ["sql.indexes"],
      "steps": [{"title": "Run benchmark", "minutes": 55, "mode": "do", "body": "Generate 100k rows and compare plans."}]
    }
  },
  "materials": [
    {"id8": "11223344", "title": "PostgreSQL Docs — Index-Only Scans", "url": "https://www.postgresql.org/docs/current/indexes-index-only-scans.html", "kind": "docs", "role": "required", "scope": "Section 11.9"}
  ],
  "attempts": [
    {"id8": "99887766", "status": "finished", "date": "2026-06-16", "minutes_spent": 52, "deliverable_submitted": true, "rubric_summary": {"solo": 2, "with_help": 0, "not_yet": 0, "total": 2}}
  ]
}
```

### `gridlife.session_report(p_days int default 28)`
Returns finished study attempts in the window, weakest skills (ranked by `Not yet` and `With help` rubric scores), and per-phase boss checkpoint readiness.

```sql
SELECT gridlife.session_report(28);
```
```json
{
  "window_days": 28,
  "attempts": [
    {"id8": "b7a8c9d0", "attempt_id8": "99887766", "title": "Build B-tree benchmark", "kind": "build", "date": "2026-06-16", "minutes_spent": 52, "minutes_est": 60, "hints": 0, "rubric_summary": {"solo": 2, "with_help": 0, "not_yet": 0, "total": 2}}
  ],
  "weakest_skills": [
    {"skill": "sql.null-filtering", "not_yet": 1, "with_help": 1, "solo": 0, "best_score": 1}
  ],
  "phases": [
    {"plan": "SQL Fundamentals", "phase": "Indexes & Explain Plans", "skills_solo": 2, "skills_total": 3, "ends_with_checkpoint": true, "checkpoint_ready": false}
  ]
}
```

---

## Write Functions

> **Wallets can't go negative.** Every write that takes money out of a wallet (`log_spend`, `log_transfer`, `checkin` spending items, edits and deletes) fails with `GRIDLIFE_WALLET_NEGATIVE: Not enough in <wallet>. This would leave it at <amount>.` if the wallet's balance would drop below `0`, and nothing in that call is saved. Log the income or transfer that funds it first, or sync the wallet with an adjustment.

### `gridlife.log_spend(p_items jsonb, p_date date default null)`
Logs one or more expenses. Uses `UserSettings.defaultSpendWallet` and category `"other"` (if active) when omitted, validates `category` against active `gridlife."Category"` slugs, and permits amount `0` for covered expenses:
- Optional `"budget": "<name>"` on any item assigns `Transaction.budgetId` case-insensitively to an active budget (overriding category matching). If `"budget"` does not match an active budget, the name is returned in `"unmatched"` and the expense is still logged without an explicit budget.
- When one or more active budgets are hit by the logged items, includes `"budgets": [{"name", "left", "status"}]` (omitted completely when no budget was hit).

```sql
SELECT gridlife.log_spend('[{"amount": 15, "note": "Lunch", "category": "food"}, {"amount": 90, "note": "Train tickets", "category": "transport", "budget": "Weekend Coast Trip", "exclude_flex": true}]'::jsonb);
```
```json
{
  "date": "2026-06-16",
  "logged": 2,
  "total": 105,
  "budgets": [
    {"name": "Food & Groceries", "left": 75, "status": "warning"},
    {"name": "Weekend Coast Trip", "left": 312, "status": "ok"}
  ],
  "flex": {
    "period": "monthly",
    "start": "2026-06-01",
    "end": "2026-06-30",
    "target": 1500,
    "spent": 435,
    "left": 1065,
    "days_left": 15,
    "per_day_left": 71,
    "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}
  }
}
```

### `gridlife.log_income(amount numeric, wallet text, note text default null, p_date date default null, category text default null)`
Logs an income transaction into `wallet`. Existing 2-, 3-, and 4-argument calls continue to work unchanged via a single 5-parameter overload:
- Resolves `category` against active `gridlife."Category"` rows with `kind IN ('income', 'both')`, defaulting to `'income'` when omitted.
- **Expected-income auto-link (`±7` days)**: When an unreceived, unskipped occurrence of an active `autoPost = false` income rule with the same category (`COALESCE(rule.category, 'income')`) and destination wallet is due within `±7` days inclusive of `p_date`, links the earliest matching occurrence (`dueDate ASC, createdAt ASC, id ASC`) in `PlannedOccurrence` and includes `"received": {"note", "due"}` in the response. Kept in parity with `PlannedTransactionsService.autoLinkExpectedIncome` in NestJS.

```sql
SELECT gridlife.log_income(2400, 'Checking', 'Delayed Friday pay', '2026-06-15', 'paycheck');
```
```json
{
  "date": "2026-06-15",
  "type": "income",
  "category": "paycheck",
  "amount": 2400,
  "wallet": "Checking",
  "balance": 4850,
  "received": {"note": "Bi-weekly paycheck", "due": "2026-06-12"},
  "flex": {"period": "monthly", "start": "2026-06-01", "end": "2026-06-30", "target": 1500, "spent": 435, "left": 1065, "days_left": 16, "per_day_left": 66.56, "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}}
}
```

### `gridlife.log_transfer(amount numeric, from_wallet text, to_wallet text, note text default null, p_date date default null)`
```sql
SELECT gridlife.log_transfer(400, 'Checking', 'Savings', 'Monthly savings transfer');
```
```json
{
  "date": "2026-06-15",
  "type": "transfer",
  "amount": 400,
  "from_wallet": "Checking",
  "to_wallet": "Savings",
  "flex": {"period": "monthly", "start": "2026-06-01", "end": "2026-06-30", "target": 1500, "spent": 435, "left": 1065, "days_left": 16, "per_day_left": 66.56, "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}}
}
```

### `gridlife.checkin(p jsonb, p_date date default null)`
All-in-one evening check-in:
- Accepts check-in field values either nested under `"fields": { "<key>": <value> }` or as top-level keys matching any active `CheckinField.key` (`duration` fields accept integer seconds or `"mm:ss"` / `"h:mm:ss"`). Unknown keys are reported in `unmatched.fields` without failing the rest of the payload.
- Accepts `"no_spend": true|false`, `"floor_day": true|false`, `"notes"`, `"habits"` (unique case-insensitive prefix match, logging up to `targetCount`), `"done"` (unique open standalone task `id8` or title substring; ambiguous matches stay untouched and are listed in `unmatched.tasks`), and `"spend"` (delegated to `log_spend`, passing optional `"budget"` names through, surfacing `"budgets": [{"name", "left", "status"}]` only when an active budget was hit, and reporting unknown budget names under `unmatched.budgets`).

```sql
SELECT gridlife.checkin('{"fields": {"mood": 4}, "run_km": 5, "run_seconds": "25:30", "no_spend": true, "habits": ["morn"], "done": ["groceries"]}'::jsonb);
```
```json
{
  "date": "2026-06-16",
  "checkin_saved": true,
  "habits_done": ["Morning Run"],
  "tasks_done": [{"id8": "e5f60718", "title": "Buy groceries"}],
  "flex": {
    "period": "monthly",
    "start": "2026-06-01",
    "end": "2026-06-30",
    "target": 1500,
    "spent": 435,
    "left": 1065,
    "days_left": 15,
    "per_day_left": 71,
    "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}
  }
}
```

### `gridlife.add_task(title text, due date, kind text default 'task', area text default null, notes text default null)`
Validates `kind` (`task | decision | waiting`) and non-null `area` against active `gridlife."Area"` slugs.

```sql
SELECT gridlife.add_task('Confirm dentist appointment', '2026-06-20', 'waiting', 'health', 'Awaiting clinic callback');
```
```json
{
  "task": {"id8": "9c0d1e2f", "title": "Confirm dentist appointment", "due": "2026-06-20", "status": "todo", "kind": "waiting", "area": "health"},
  "flex": {"period": "monthly", "start": "2026-06-01", "end": "2026-06-30", "target": 1500, "spent": 435, "left": 1065, "days_left": 15, "per_day_left": 71, "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}}
}
```

### `gridlife.set_task(id_or_text text, status text, due date default null, reason text default null)`
Updates a uniquely matched standalone task's `status` (`todo | doing | done | dropped`), optional `due` date, and optional drop/context `reason`.

```sql
SELECT gridlife.set_task('a1b2c3d4', 'dropped', null, 'Handled directly in payroll');
```
```json
{
  "task": {"id8": "a1b2c3d4", "title": "Submit expense report", "due": "2026-06-14", "status": "dropped", "kind": "waiting", "area": "work", "details": "Handled directly in payroll"},
  "flex": {"period": "monthly", "start": "2026-06-01", "end": "2026-06-30", "target": 1500, "spent": 435, "left": 1065, "days_left": 15, "per_day_left": 71, "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}}
}
```

### `gridlife.add_cards(deck_title text, cards jsonb)`
Creates the deck if missing (auto-linking `planId` when an active plan title matches `deck_title`, `newPerDay = 10`) and skips duplicates with the same `front` in that deck.

```sql
SELECT gridlife.add_cards('SQL Fundamentals', '[{"front": "What does EXPLAIN ANALYZE do?", "back": "Executes the query and shows actual row counts and timings.", "tags": ["sql", "perf"]}]'::jsonb);
```
```json
{"deck": "SQL Fundamentals", "deck_created": true, "added": 1, "duplicates_skipped": 0}
```

### `gridlife.add_materials(items jsonb)`
Upserts reusable study materials into the library by `(userId, url)` when `url` is present, or by title when `url` is null.

```sql
SELECT gridlife.add_materials('[{"title": "PostgreSQL Docs — Joins", "url": "https://www.postgresql.org/docs/current/tutorial-join.html", "kind": "docs", "minutes": 15}]'::jsonb);
```
```json
{"added": 1, "updated": 0, "materials": [{"id8": "11223344", "title": "PostgreSQL Docs — Joins", "kind": "docs", "url": "https://www.postgresql.org/docs/current/tutorial-join.html"}]}
```

### `gridlife.add_sessions(plan_title text, phase_title text, sessions jsonb)`
Creates the plan or phase if missing and appends `{title, kind, details?, minutes?, content?, materials?}` items to the phase ladder (validating `content` with `gridlife._validate_session_content`).

```sql
SELECT gridlife.add_sessions('SQL Fundamentals', 'Indexes & Explain Plans', '[{"title": "Build B-tree benchmark", "kind": "build", "minutes": 60, "details": "Compare seq scan vs index-only scan"}]'::jsonb);
```
```json
{"plan": "SQL Fundamentals", "phase": "Indexes & Explain Plans", "added": 1, "sessions": [{"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "kind": "build", "minutes": 60, "order": 1}]}
```

### `gridlife.set_session_content(id_or_text text, content jsonb, materials jsonb default null, p_mode text default 'replace')`
Validates v1 `content` (extracting optional `minutes`), upserts and links `materials` in order when provided, and replaces or shallow-merges top-level keys (`p_mode = 'merge'`).

```sql
SELECT gridlife.set_session_content(
  'b7a8c9d0',
  '{"v": 1, "minutes": 45, "objectives": ["Compare seq scan vs index-only scan"], "doneWhen": ["Timings logged"], "skills": ["sql.indexes"], "steps": [{"title": "Run benchmark", "minutes": 45, "mode": "do", "body": "Benchmark 100k rows.", "materials": [0]}]}'::jsonb,
  '[{"title": "PostgreSQL Docs — Index-Only Scans", "url": "https://www.postgresql.org/docs/current/indexes-index-only-scans.html", "kind": "docs", "role": "required", "scope": "11.9"}]'::jsonb
);
```
```json
{"session": {"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "minutes": 45}, "warnings": []}
```

### `gridlife.complete_session(id_or_text text, notes text default null, p_date date default null)`
Quick-completes a uniquely matched unlocked, incomplete session (returning `unmatched` with `not_found`, `ambiguous`, or `phase_locked` otherwise). Creates a minimal finished `StudySessionAttempt` and marks the plan's `linkedHabitId` complete on `p_date` when linked.

```sql
SELECT gridlife.complete_session('B-tree benchmark', 'Index-only scan cut latency 10x');
```
```json
{
  "date": "2026-06-16",
  "session": {"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "kind": "build", "phase": "Indexes & Explain Plans", "plan": "SQL Fundamentals", "notes": "Index-only scan cut latency 10x", "attempt_id8": "44556677"},
  "habit_done": "Morning Study",
  "next_session": {"id8": "c3d4e5f6", "title": "Explain heap visibility map", "kind": "explain"},
  "flex": {"period": "monthly", "start": "2026-06-01", "end": "2026-06-30", "target": 1500, "spent": 435, "left": 1065, "days_left": 15, "per_day_left": 71, "prev": {"start": "2026-05-01", "end": "2026-05-31", "spent": 1390, "target": 1500}}
}
```
