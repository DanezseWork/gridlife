# Claude SQL Interface (`gridlife` schema)

Compact single-call JSONB functions for daily flows over the Supabase SQL connector.
- `p_date` defaults to today in `UserSettings.timezone`. Null fields are omitted; money is rounded to 2 decimals; task IDs are 8-char prefixes (`id8`).
- Write functions include the updated `flex` block so no follow-up read is needed (omitted when `UserSettings.budgetPeriod = 'none'`).
- Categories, task areas, and check-in fields are **per-user data** (`gridlife."Category"`, `gridlife."Area"`, `gridlife."CheckinField"`). Call `gridlife.claude_config()` once to discover a deployment's active slugs, check-in field keys/types, budget period, and wallets.
- Task `status`: `todo | doing | done | dropped` · `kind`: `task | decision | waiting` · `area`: validated against active `gridlife."Area"` slugs.
- Study session `kind`: `build | rebuild | explain | checkpoint`.

## Read functions

### `gridlife.claude_config()`
One-call snapshot of the user's settings, non-archived categories, task areas, check-in fields, and wallets.
```sql
SELECT gridlife.claude_config();
```
```json
{
  "settings": {
    "currency": "USD",
    "timezone": "Europe/Berlin",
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
    {"slug": "savings", "name": "Savings", "kind": "expense", "counts_toward_budget": true},
    {"slug": "income", "name": "Income", "kind": "income", "counts_toward_budget": false}
  ],
  "areas": [{"slug": "work", "name": "Work"}, {"slug": "health", "name": "Health"}],
  "checkin_fields": [
    {"key": "run_km", "label": "Run distance", "type": "decimal", "unit": "km", "min": 0, "group": "run"},
    {"key": "run_seconds", "label": "Run time", "type": "duration", "min": 0, "group": "run"},
    {"key": "reading_pages", "label": "Reading", "type": "integer", "unit": "pages", "min": 0}
  ],
  "wallets": [{"name": "Checking", "currency": "USD"}, {"name": "Cash", "currency": "USD"}]
}
```

### `gridlife.claude_today(p_date date default null)`
Includes `checkin` (`{values, floor_day, no_spend, notes, spending_logged}`), a compact `study` block (`cards_due` = due reviews + remaining daily new cards across all decks; `next_session` = next unlocked session title) whenever study plans or decks exist, and `flex` (omitted when `budgetPeriod = 'none'`).
```sql
SELECT gridlife.claude_today();
```
```json
{
  "date": "2026-06-16",
  "habits": [{"name": "Morning study", "done": true}, {"name": "Review flashcards", "done": false, "count": 1, "target": 2}],
  "tasks": [
    {"id8": "a1b2c3d4", "title": "Send form", "due": "2026-06-14", "status": "todo", "kind": "waiting", "area": "work", "overdue": true},
    {"id8": "e5f60718", "title": "Buy groceries", "due": "2026-06-16", "status": "todo", "kind": "task"}
  ],
  "checkin": {"values": {"reading_pages": 25, "run_km": 5}, "floor_day": true, "no_spend": false, "spending_logged": true},
  "tx": [{"amount": 18, "category": "food", "wallet": "Cash", "note": "Lunch"}],
  "study": {"cards_due": 12, "next_session": "Build B-tree benchmark"},
  "flex": {"period": "semi_monthly", "start": "2026-06-15", "end": "2026-06-29", "target": 500, "spent": 18, "left": 482, "days_left": 14, "per_day_left": 34.43, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 465, "target": 500}}
}
```

### `gridlife.claude_flex(p_date date default null)`
Computes bounds via `gridlife._budget_period_bounds(p_date)` from `UserSettings.budgetPeriod` (`monthly | semi_monthly | biweekly | weekly | none`) and `periodAnchors`. Sums `type = 'expense'` rows where `excludeFromFlex = false`, no `PlannedOccurrence` exists, and `Category.countsTowardBudget = true`. Returns `NULL` (omitted from parent objects) when `budgetPeriod = 'none'`.
```sql
SELECT gridlife.claude_flex();
```
```json
{
  "period": "semi_monthly",
  "start": "2026-06-15", "end": "2026-06-29", "target": 500, "spent": 18,
  "left": 482, "days_left": 14, "per_day_left": 34.43,
  "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 465, "target": 500}
}
```

### `gridlife.claude_payday(p_date date default null)`
On the last day of a month, also returns `month_spend_by_category` and `next_month_bills_total`.
```sql
SELECT gridlife.claude_payday('2026-06-30');
```
```json
{
  "date": "2026-06-30",
  "prev_flex": {"start": "2026-06-15", "end": "2026-06-29", "spent": 4320, "target": 5000},
  "study": {"done": 6, "target": 6, "latest_session": "SQL 3"},
  "overdue_tasks": [{"id8": "a1b2c3d4", "title": "Send form", "due": "2026-06-14", "status": "todo", "kind": "waiting"}],
  "upcoming_bills": {"items": [{"due": "2026-07-05", "amount": 1200, "note": "Internet", "wallet": "Bank"}], "total": 1200},
  "wallets": [{"name": "Cash", "currency": "USD", "balance": 150}, {"name": "Bank", "currency": "USD", "balance": 2400}],
  "savings_floor": 20000,
  "month_spend_by_category": {"bills": 3400, "food": 2100, "transport": 620},
  "next_month_bills_total": 3400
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
      "title": "Postgres Mastery",
      "current_phase": "Indexes & Explain Plans",
      "next_session": {
        "id8": "b7a8c9d0",
        "title": "Build B-tree benchmark",
        "kind": "build",
        "minutes": 60,
        "objectives": ["Write a benchmark comparing seq scan and index-only scan"]
      },
      "sessions_14d": 4,
      "cards_due": 4,
      "new_left": 8
    }
  ]
}
```

### `gridlife.get_session(id_or_text text)`
Matches uniquely by `id8` or case-insensitive title substring across active plans; returns the session with `content`, ordered `materials`, and `attempts` summary.
```sql
SELECT gridlife.get_session('b7a8c9d0');
```
```json
{
  "session": {"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "kind": "build", "minutes": 60, "phase": "Indexes & Explain Plans", "plan": "Postgres Mastery", "content": {"v": 1, "objectives": ["Compare seq scan vs index-only scan"], "doneWhen": ["EXPLAIN ANALYZE timings recorded"], "skills": ["sql.indexes"], "steps": [{"title": "Run benchmark", "minutes": 55, "mode": "do", "body": "Generate 100k rows and compare plans."}]}},
  "materials": [{"id8": "11223344", "title": "PostgreSQL Docs — Index-Only Scans", "url": "https://www.postgresql.org/docs/current/indexes-index-only-scans.html", "kind": "docs", "role": "required", "scope": "Section 11.9"}],
  "attempts": [{"id8": "99887766", "status": "finished", "date": "2026-06-16", "minutes_spent": 52, "deliverable_submitted": true, "rubric_summary": {"solo": 2, "with_help": 0, "not_yet": 0, "total": 2}}]
}
```

### `gridlife.session_report(p_days int default 28)`
Returns finished attempts in the window, weakest skills (ranked by `Not yet` and `With help` scores), and per-phase boss readiness.
```sql
SELECT gridlife.session_report(28);
```
```json
{
  "window_days": 28,
  "attempts": [{"id8": "b7a8c9d0", "attempt_id8": "99887766", "title": "Build B-tree benchmark", "kind": "build", "date": "2026-06-16", "minutes_spent": 52, "minutes_est": 60, "hints": 0, "rubric_summary": {"solo": 2, "with_help": 0, "not_yet": 0, "total": 2}}],
  "weakest_skills": [{"skill": "sql.null-filtering", "not_yet": 1, "with_help": 1, "solo": 0, "best_score": 1}],
  "phases": [{"plan": "Postgres Mastery", "phase": "Indexes & Explain Plans", "skills_solo": 2, "skills_total": 3, "ends_with_checkpoint": true, "checkpoint_ready": false}]
}
```

## Write functions

### `gridlife.log_spend(p_items jsonb, p_date date default null)`
Uses `UserSettings.defaultSpendWallet` and category `"other"` (if active) when omitted. Validates `category` against the user's non-archived `gridlife."Category"` slugs (raising an error listing valid slugs on mismatch). Amount `0` is allowed.
```sql
SELECT gridlife.log_spend('[{"amount": 15, "note": "Lunch", "category": "food"}, {"amount": 90, "note": "Gear", "wallet": "Bank", "exclude_flex": true}]'::jsonb);
```
```json
{"date": "2026-06-16", "logged": 2, "total": 105, "flex": {"period": "semi_monthly", "start": "2026-06-15", "end": "2026-06-29", "target": 500, "spent": 33, "left": 467, "days_left": 14, "per_day_left": 33.36, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 465, "target": 500}}}
```

### `gridlife.log_income(amount, wallet, note default null, p_date default null)`
```sql
SELECT gridlife.log_income(12000, 'Bank', 'Paycheck');
```
```json
{"date": "2026-06-15", "type": "income", "amount": 12000, "wallet": "Bank", "balance": 36000, "flex": {"start": "2026-06-15", "end": "2026-06-29", "spent": 0, "days_left": 15, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 4650}}}
```

### `gridlife.log_transfer(amount, from_wallet, to_wallet, note default null, p_date default null)`
```sql
SELECT gridlife.log_transfer(2000, 'Bank', 'Cash', 'Top up cash');
```
```json
{"date": "2026-06-15", "type": "transfer", "amount": 2000, "from_wallet": "Bank", "to_wallet": "Cash", "flex": {"start": "2026-06-15", "end": "2026-06-29", "spent": 0, "days_left": 15, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 4650}}}
```

### `gridlife.checkin(p jsonb, p_date date default null)`
Accepts check-in values either under `"fields": { "<key>": <value> }` or as top-level keys matching the user's non-archived `CheckinField` keys (validating by `type` / `min` / `max`; unknown keys are returned in `unmatched.fields` without modifying anything). Also accepts `"no_spend": true|false`, `"floor_day": true|false`, `"notes"`, `"habits"` (unique case-insensitive prefix to `targetCount`), `"done"` (unique open-task `id8` or title substring), and `"spend"`. Dual-writes legacy `DailyCheckin` columns during the expand phase when their keys are present.
```sql
SELECT gridlife.checkin('{"fields": {"reading_pages": 30}, "run_km": 5, "run_seconds": "25:30", "floor_day": true, "no_spend": true, "habits": ["morn", "review"], "done": ["groceries"]}'::jsonb);
```
```json
{
  "date": "2026-06-16",
  "checkin_saved": true,
  "habits_done": ["Morning study", "Review flashcards"],
  "tasks_done": [{"id8": "e5f60718", "title": "Buy groceries"}],
  "flex": {"period": "semi_monthly", "start": "2026-06-15", "end": "2026-06-29", "target": 500, "spent": 33, "left": 467, "days_left": 14, "per_day_left": 33.36, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 465, "target": 500}}
}
```

### `gridlife.add_task(title, due, kind default 'task', area default null, notes default null)`
Validates non-null `area` against the user's non-archived `gridlife."Area"` slugs (raising an error listing valid slugs on mismatch).
```sql
SELECT gridlife.add_task('Confirm schedule', '2026-06-20', 'waiting', 'work', 'Awaiting reply');
```
```json
{"task": {"id8": "9c0d1e2f", "title": "Confirm schedule", "due": "2026-06-20", "status": "todo", "kind": "waiting", "area": "work"}, "flex": {"period": "semi_monthly", "start": "2026-06-15", "end": "2026-06-29", "spent": 33, "days_left": 14, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 465}}}
```

### `gridlife.set_task(id_or_text, status, due default null, reason default null)`
```sql
SELECT gridlife.set_task('a1b2c3d4', 'dropped', null, 'No longer needed');
```
```json
{"task": {"id8": "a1b2c3d4", "title": "Send form", "due": "2026-06-14", "status": "dropped", "kind": "waiting", "area": "career", "details": "No longer needed"}, "flex": {"start": "2026-06-15", "end": "2026-06-29", "spent": 330, "days_left": 14, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 4650}}}
```

### `gridlife.add_cards(deck_title text, cards jsonb)`
Creates the deck if missing (auto-linking `planId` when an active plan matches `deck_title`, `newPerDay = 10`) and skips duplicates with the same `front` in that deck.
```sql
SELECT gridlife.add_cards('Postgres Mastery', '[{"front": "What does EXPLAIN ANALYZE do?", "back": "Executes the query and shows actual row counts and timings.", "tags": ["sql", "perf"]}]'::jsonb);
```
```json
{"deck": "Postgres Mastery", "deck_created": true, "added": 1, "duplicates_skipped": 0}
```

### `gridlife.add_materials(items jsonb)`
Upserts materials into the library by `(userId, url)` when `url` is present, or by title when `url` is null.
```sql
SELECT gridlife.add_materials('[{"title": "PostgreSQL Docs — Joins", "url": "https://www.postgresql.org/docs/current/tutorial-join.html", "kind": "docs", "minutes": 15}]'::jsonb);
```
```json
{"added": 1, "updated": 0, "materials": [{"id8": "11223344", "title": "PostgreSQL Docs — Joins", "kind": "docs", "url": "https://www.postgresql.org/docs/current/tutorial-join.html"}]}
```

### `gridlife.add_sessions(plan_title text, phase_title text, sessions jsonb)`
Creates the plan or phase if missing and appends `{title, kind, details?, minutes?, content?, materials?}` items to the phase ladder (validating `content` with `gridlife._validate_session_content`).
```sql
SELECT gridlife.add_sessions('Postgres Mastery', 'Indexes & Explain Plans', '[{"title": "Build B-tree benchmark", "kind": "build", "minutes": 60, "details": "Compare seq scan vs index-only scan"}]'::jsonb);
```
```json
{"plan": "Postgres Mastery", "phase": "Indexes & Explain Plans", "added": 1, "sessions": [{"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "kind": "build", "minutes": 60, "order": 1}]}
```

### `gridlife.set_session_content(id_or_text, content jsonb, materials jsonb default null, p_mode text default 'replace')`
Validates v1 `content` (extracting optional `minutes`), upserts and links `materials` in order when provided, and replaces or shallow-merges top-level keys (`p_mode = 'merge'`).
```sql
SELECT gridlife.set_session_content('b7a8c9d0', '{"v": 1, "minutes": 45, "objectives": ["Compare seq scan vs index-only scan"], "doneWhen": ["Timings logged"], "skills": ["sql.indexes"], "steps": [{"title": "Run benchmark", "minutes": 45, "mode": "do", "body": "Benchmark 100k rows.", "materials": [0]}]}'::jsonb, '[{"title": "PostgreSQL Docs — Index-Only Scans", "url": "https://www.postgresql.org/docs/current/indexes-index-only-scans.html", "kind": "docs", "role": "required", "scope": "11.9"}]'::jsonb);
```
```json
{"session": {"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "minutes": 45}, "warnings": []}
```

### `gridlife.complete_session(id_or_text, notes default null, p_date default null)`
Matches uniquely by `id8` or case-insensitive title substring among unlocked incomplete sessions (returning `unmatched` with `not_found`, `ambiguous`, or `phase_locked` otherwise). Creates a minimal finished `StudySessionAttempt` and marks the plan's `linkedHabitId` done on `p_date` when set.
```sql
SELECT gridlife.complete_session('B-tree benchmark', 'Index-only scan cut latency 10x');
```
```json
{
  "date": "2026-06-16",
  "session": {"id8": "b7a8c9d0", "title": "Build B-tree benchmark", "kind": "build", "phase": "Indexes & Explain Plans", "plan": "Postgres Mastery", "notes": "Index-only scan cut latency 10x", "attempt_id8": "44556677"},
  "habit_done": "Morning study",
  "next_session": {"id8": "c3d4e5f6", "title": "Explain heap visibility map", "kind": "explain"},
  "flex": {"start": "2026-06-15", "end": "2026-06-29", "target": 5000, "spent": 330, "left": 4670, "days_left": 14, "per_day_left": 333.57, "prev": {"start": "2026-05-31", "end": "2026-06-14", "spent": 4650, "target": 5000}}
}
```
