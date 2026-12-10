# Roadmap

What is done, what is next, and known gaps. Ask the owner before starting anything not listed under "Next".

## Done (Dec 2026)

- Hosting on Supabase (schema `gridlife`) + two Vercel projects. Live at https://gridlife-rho.vercel.app (web) and https://gridlife-api.vercel.app (API).
- One-time import of the owner's wallets, recurring bills, habits and open tasks from Notion and Google Calendar (see [DECISIONS.md](DECISIONS.md#d11-notion-stays-the-source-of-truth-gridlife-data-was-a-one-time-import-dec-9-2026)).
- Faster tab loading: API in Tokyo, diff-based habit-task sync, client cache + prefetch.
- Simplified theming to Dark and Light mode only, unified clean minimal cards across all tabs, and fixed light-mode surfaces and contrast (see [DECISIONS.md](DECISIONS.md#d12-dark-and-light-mode-only-clean-minimal-ui-across-all-tabs-dec-9-2026)).
- Replaced Notion Money Log, Tasks, and Daily Check-in as single source of truth: transaction categories, `excludeFromFlex`, and `0`-amount expenses; budget settings on `UserSettings` + Settings UI; open-loop tasks (`status`, `kind`, `area`) with an actionable Overdue section; `DailyCheckin` model and one-tap Check-in card; and the compact `gridlife.*` Claude SQL interface (see [DECISIONS.md](DECISIONS.md#d13-gridlife-replaces-notion-as-single-source-of-truth-claude-uses-a-compact-postgres-sql-interface-dec-9-2026) and [CLAUDE_INTERFACE.md](CLAUDE_INTERFACE.md)).
- Added the **Study** tab (`/study`) to replace Anki: `StudyPlan`, `StudyPhase` (ordered unlocking + boss checkpoints), and `StudySession` ladders; `Deck`, `Card`, and `ReviewLog` scheduled server-side with `ts-fsrs` and per-deck `newPerDay` limits; Anki plain-text (`.txt`) and `.csv` import/export; derived XP, level curve, and `floorDay`-protected study streaks; automatic `linkedHabitId` and `"Anki"` habit completion; and `claude_study`, `add_cards`, `add_sessions`, `complete_session`, plus `claude_today.study` (see [DECISIONS.md](DECISIONS.md#d14-study-tab-with-derived-progression-and-server-side-fsrs-flashcards-replaces-anki-dec-9-2026)).
- Rebuilt **Study Sessions** around evidence-based practice: versioned `content` v1 JSON validated in both NestJS and Postgres (`_validate_session_content`), kind templates (`build`, `rebuild`, `explain`, `checkpoint`), `StudyMaterial` library + `StudySessionMaterial` links, resumable `StudySessionAttempt` full-screen runner with interleaved warm-up deck cards, deliverable-gated reference answers (`+5 XP` deliverable bonus), `0–2` rubric self-assessment & ≥ 80% Solo boss checkpoint gating + `"Create fix session"`, clipboard AI prompt + JSON import + portable Plan Packs (`examples/study-packs/sql-fundamentals.json`), read-only finished-session display on Check-in, and `get_session`, `set_session_content`, `add_materials`, `session_report` (see [STUDY_SESSIONS.md](STUDY_SESSIONS.md) and [DECISIONS.md](DECISIONS.md#d15-structured-evidence-based-study-sessions-attempts-materials-library-and-plan-packs-dec-9-2026)).
- Made Gridlife **publicly self-hostable** (**expand** step of expand → migrate → contract): per-user `Category`, `Area`, and `CheckinField` tables + Settings editors; `DailyCheckin.values` JSONB, `noSpend` toggle, and grouped pace calculation; configurable `budgetPeriod` (`monthly | semi_monthly | biweekly | weekly | none`), `periodAnchors`, `budgetTarget`, `floorDayLabel`, and `USD` default currency; `Deck.completionHabitId` replacing literal `"Anki"` matching; `gridlife._budget_period_bounds` + `gridlife.claude_config()` while keeping all existing SQL function names and dual-writing legacy columns; guarded first-run `/setup` (`SETUP_TOKEN`) + `npm run create-owner` + mobile-first `/onboarding` wizard; and production `JWT_SECRET` enforcement, `@nestjs/throttler` rate limiting, `NEXT_PUBLIC_DEMO_MODE`, and `ENABLE_SWAGGER` gating (see [DECISIONS.md](DECISIONS.md#d16-public-self-hostable-single-owner-architecture-via-expand--migrate--contract-dec-10-2026)).

## Next

### 1. iOS app (Capacitor)

Wrap `web` with Capacitor and install it on the owner's iPhone with a free Apple ID. Rough estimate: 4 to 6 hours. Steps:

1. **Static export.** Set `output: "export"` in `web/next.config.ts` and make `npm run build` produce `web/out`. All app pages are already client components, and as of Dec 2026 there are no dynamic routes, route handlers, middleware or `next/image` uses. The one blocker found: `app/page.tsx` calls server `redirect("/tasks")`, which does not work in a static export. Replace it with a client-side redirect.
2. **Capacitor.** Add `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `npx cap init`, `webDir: "out"`, `npx cap add ios`. Keep the Vercel web build working: the export must still deploy to Vercel.
3. **API access.** The app calls the production API (`NEXT_PUBLIC_API_URL=https://gridlife-api.vercel.app` at build time). Add `capacitor://localhost` to the API's `CORS_ORIGIN` env var in Vercel. Keep sending `X-Timezone-Offset`.
4. **Auth storage.** `localStorage` works in the WKWebView. Optionally move the token to `@capacitor/preferences` so iOS does not evict it.
5. **Local notifications** with `@capacitor/local-notifications`: habit reminders and planned-bill reminders, scheduled on the device from data the app already loads. No push notifications (needs the paid Apple program).
6. **Safe areas and polish.** The layout is already safe-area aware. Check the status bar, keyboard and the bottom tab bar on a notched iPhone. Add an app icon and splash.
7. **Install guide** in the README: open `web/ios/App` in Xcode, sign with a personal team, run on the device, and re-sign every 7 days (or set up SideStore for auto-refresh).

### 2. Contract migration (follow-up PR)

- After the expand migration is deployed and daily assistant workflows use `claude_config()`, `DailyCheckin.values`, `noSpend`, and `budgetPeriod`, drop the legacy columns (`DailyCheckin.bibleRecapDay / runKm / runSeconds / studySession / phoneOut` and `UserSettings.paydays / flexTargetPerHalf`) and remove dual-write paths.

### 3. Small gaps

- No restore UI for archived habits.
- Lint errors that predate the December changes: 2 in `api`, 4 in `web` (`react-hooks/set-state-in-effect` / `react-hooks/static-components`). New code should not add more.

## Not planned

App Store or TestFlight distribution, push notifications, public sign-up, multiple users, paid tiers of any service.
