# Roadmap

What has shipped, what is planned next, and approachable **Good First Issues** for contributors. Please open an issue or discussion before starting major unlisted features so we keep Gridlife fast, single-owner, and free-tier friendly.

---

## Shipped

- **Core dashboard**: Mobile-first Habits (flexible schedules, multi-count targets, streaks, contribution grids, per-day skip/add), Tasks (subtasks, drag-and-drop, open-loop `status`/`kind`/`area`, actionable Overdue section, monthly heatmap), and Finance (multi-currency wallets, computed balances, live FX totals, auto-materializing planned transactions, historical & projected charts).
- **Clean Dark & Light UI**: Contrast-safe per-habit and per-wallet colors across Dark and Light themes, plus in-memory GET response caching and background route prefetching.
- **Study (Structured Sessions v2 & Server-Side FSRS)**: Ordered `StudyPlan` → `StudyPhase` → `StudySession` ladders, resumable full-screen `StudySessionAttempt` runner, `0–2` rubric self-assessment & `>= 80%` Solo boss checkpoint gating, `StudyMaterial` library, portable JSON Plan Packs, and server-side `ts-fsrs` flashcards with Anki `.txt`/`.csv` import-export ([`STUDY_SESSIONS.md`](STUDY_SESSIONS.md)).
- **Public Self-Hosting & Zero Personal Hardcoding**: Guarded first-run `/setup` (`SETUP_TOKEN`) + `npm run create-owner`, skippable `/onboarding` wizard, per-user `Category`, `Area`, and `CheckinField` editors, configurable `budgetPeriod` (`monthly | semi_monthly | biweekly | weekly | none`), `Deck.completionHabitId`, optional `gridlife.*` SQL assistant interface ([`ASSISTANT_SQL.md`](ASSISTANT_SQL.md)), contract migration dropping all legacy columns, MIT license, and GitHub Actions CI.
- **Income Sources, Expected-Income Confirmation, Editable Transactions & Cash-Flow Projections**: `Category`-backed income sources (`kind: income | both`), `Transaction.isAdjustment` balance reconciliations (`POST /wallets/:id/adjust-balance`), arrival-confirmed planned income (`autoPost = false`) with receive/skip sheets and `±7`-day REST/SQL auto-linking, editable/deletable transactions (`PATCH`/`DELETE /transactions/:id`), monthly cash-flow summary (`GET /finance/summary` & `gridlife.claude_cashflow`), and everyday-spending balance projections (`includeEveryday=true`).
- **Layered Category & One-Off Budgets**: Computed-on-read `Budget` limits (`budget_period`, `monthly`, `weekly` Mon–Sun, and `once` date-bounded trips/events) layered under the overall `flex` spending budget (`GET /budgets` parity with `gridlife.claude_flex`), automatic category matching + explicit `Transaction.budgetId` overrides, inline pre-save warning/over indicators (`budgetImpact`), Tasks check-in spending budget summary, soft-archive/restore, and `gridlife.claude_budgets` + budget-aware `log_spend`, `checkin`, and `claude_config`.

---

## Planned Next

### 1. iOS App (Capacitor Static Export Wrap)
Wrap `web/` with Capacitor so self-hosters can sideload a native iOS build onto an iPhone using a free Apple ID (or paid team if they have one):
1. **Static export compatibility**: Replace server `redirect("/tasks")` in `web/app/page.tsx` with a client-side redirect so `output: "export"` in `web/next.config.ts` emits `web/out` while preserving normal Vercel deployments.
2. **Capacitor shell**: Add `@capacitor/core`, `@capacitor/cli`, and `@capacitor/ios` (`webDir: "out"`), documenting `capacitor://localhost` in `CORS_ORIGIN` and preserving `X-Timezone-Offset` on all requests.
3. **Token persistence & local notifications**: Store JWT in `@capacitor/preferences` (avoiding WKWebView `localStorage` eviction) and schedule on-device habit and planned-bill reminders via `@capacitor/local-notifications` (zero paid push/APNs requirement).
4. **Sideloading guide**: Step-by-step Xcode personal-team signing and 7-day refresh / SideStore instructions.

### 2. Restore Archived Habits
Categories, Task Areas, Check-in Fields, Study Plans, and Study Materials already support archiving and restoring. Add an **Archived habits** drawer in Habits or Settings so soft-deleted habits (`Habit.archivedAt`) can be restored with their historical streaks and logs intact.

### 3. Lightweight Attachments (Later)
Optional receipt or study-artifact attachments designed strictly within free-tier storage limits (e.g., opt-in S3-compatible / Supabase Storage bucket within the 1 GB free allowance, never required for core operation).

### 4. Optional BYOK Server-Side AI Study Generation (Later)
Today, Study Sessions support zero-API authoring via **Copy AI prompt → Import JSON** and portable Plan Packs. Later, support an **optional** user-supplied API key (Bring Your Own Key) to generate validated v1 session drafts and card seeds in-app — strictly opt-in, with zero required paid services.

---

## Good First Issues

Looking for a self-contained contribution? These fit cleanly into the existing architecture:

1. **Archived habits restore UI** — Expose `includeArchived=true` on `GET /habits` + `PATCH /habits/:id` (`archived: false`) and add a restore toggle matching Settings' archived Categories/Areas lists.
2. **Static-export client redirect on `/`** — Convert `web/app/page.tsx` from server `redirect("/tasks")` to a lightweight client redirect and verify `output: "export"` builds cleanly.
3. **CSV export for Finance transactions** — Add a client-side or API CSV export for filtered transactions (date, type, category, amount, currency, wallet, note).
4. **Keyboard shortcuts in FSRS flashcard review** — Support `Space` to flip a card and `1`–`4` (`Again / Hard / Good / Easy`) on desktop during `/study` review sessions.
5. **Community Study Plan Packs** — Contribute additional validated, domain-generic reference packs under `examples/study-packs/` (e.g., Git internals, HTTP & networking, TypeScript narrowing) tested against `session-content.validator.ts`.
6. **Check-in history sparkline / summary** — Optional 14- or 30-day trend view for numeric and rating `CheckinField`s on `/tasks` or a drawer.

---

## Out of Scope

Multi-tenant user accounts, public registration, collaborative/shared workspaces, and mandatory paid third-party services.
