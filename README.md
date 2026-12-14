# Gridlife

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Gridlife is a mobile-first, self-hostable personal dashboard that unifies daily tasks, habit streaks, structured spaced-repetition study, customizable daily check-ins, and multi-currency personal finance in a single clean interface. Designed for **one owner per deployment**, it runs completely on free tiers (Supabase Postgres + two Vercel Hobby projects) with zero hardcoded personal categories, metrics, or paid third-party APIs.

---

## Screenshots

Mobile-first dark-mode views (`390×844`) seeded with generic demo data (`demo@example.com`):

| Today | Habits | Finance Overview | Finance Activity |
| --- | --- | --- | --- |
| ![Today](docs/screenshots/tasks-mobile-dark.png) | ![Habits](docs/screenshots/habits-mobile-dark.png) | ![Finance Overview](docs/screenshots/finance-overview-mobile-dark.png) | ![Finance Activity](docs/screenshots/finance-activity-mobile-dark.png) |

| Finance Plan | New Transaction | Study | Settings |
| --- | --- | --- | --- |
| ![Finance Plan](docs/screenshots/finance-plan-mobile-dark.png) | ![New Transaction](docs/screenshots/finance-new-tx-mobile-dark.png) | ![Study](docs/screenshots/study-mobile-dark.png) | ![Settings](docs/screenshots/settings-mobile-dark.png) |

See [`docs/screenshots/README.md`](docs/screenshots/README.md) for screenshot notes and privacy rules.

---

## Features

### Tasks
- Date-scoped daily task list with **todo / doing / done / dropped** statuses, **task / decision / waiting** kinds, subtasks, and drag-and-drop ordering
- User-defined **Task Areas** (create, color-code, reorder, archive)
- Actionable **Overdue** open-loop section (complete, move to today, or drop with a one-line reason)
- Automatic daily task entries synced from active habits, plus one-tap per-day habit add or untrack
- Monthly completion calendar heatmap

### Habits
- Flexible schedules: daily, weekly (`Sun–Sat`), monthly (`1–31`), yearly (`month/day`), or custom `N`-day intervals
- Single-tap and multi-count daily targets (e.g., `8×` water glasses) with streak tracking
- Responsive GitHub-style contribution heatmap (`8–52` weeks by viewport) and per-habit calendar dialog
- Global **Track** pause toggle plus per-day skip (striped) and off-schedule manual add (dashed)
- 100 Lucide icons and contrast-safe per-habit colors across Dark and Light themes

### Finance & Budget Periods
- Multi-currency wallets (18 ISO currencies, 10 icons) with balances computed directly from transactions
- Split-by-currency and live FX-converted combined network totals ([open.er-api.com](https://open.er-api.com) in the browser)
- User-defined **Categories** (`expense | income | both`, `countsTowardBudget`, reorder, archive)
- Configurable discretionary **Spending Budget Periods** (`monthly`, `semi_monthly`, `biweekly`, `weekly`, or `none`) with customizable period anchors, spending target, savings floor, `excludeFromFlex` overrides, and `0`-amount covered expense notes
- **Layered Budgets** (`budget_period`, `monthly`, `weekly` Mon–Sun, or `once` date-bounded trips/events) computed on read underneath the overall spending budget, matched automatically by category or explicitly per expense (`budgetId`), with inline pre-save warnings
- **Planned transactions** (one-off scheduled and recurring weekly/monthly/yearly rules) that auto-materialize on due dates and drive historical + projected balance charts

### Daily Check-in
- Custom per-user **Check-in Fields** (`integer`, `decimal`, `duration` as `mm:ss`, `boolean`, `text`, `rating` `1–5`, units, min/max) stored in JSONB
- Automatic live pace badges (e.g., `5:12 /km` or `/mi`) whenever a distance field and a duration field share a `group` name
- Built-in **No spend** toggle (`spendingLogged` derived from transactions or `noSpend`), customizable streak-protecting **Rest / Floor day** toggle (`floorDayLabel`), notes, and a read-only `"Study: <session>"` badge derived automatically from finished study attempts

### Study (Structured Sessions v2 & Server-Side FSRS)
- **Study Plans** with ordered **Phases** and sequential unlocking
- Evidence-based **Structured Sessions** (`build`, `rebuild`, `explain`, `checkpoint`) backed by a full-screen resumable **Session Runner**: warm-up retrieval + interleaved deck cards, timed steps with hints and honest AI-use toggle, deliverable-gated reference solutions, `0–2` (*Not yet / With help / Solo*) rubric self-assessment, and `≥ 80%` Solo boss checkpoint gating ([`docs/STUDY_SESSIONS.md`](docs/STUDY_SESSIONS.md))
- Zero-API authoring via **Copy AI prompt → Import JSON**, reusable **Materials Library**, and portable JSON **Plan Packs** ([`examples/study-packs/sql-fundamentals.json`](examples/study-packs/sql-fundamentals.json))
- Server-side **FSRS** (`ts-fsrs`) flashcard decks with daily `newPerDay` limits (due reviews first), Anki plain-text (`.txt`) and `.csv` import/export, `Deck.completionHabitId` and `StudyPlan.linkedHabitId` auto-completion hooks, and derived XP / level / streak progression

---

## Self-Host in 15 Minutes

Gridlife deploys cleanly on free tiers with **one owner per instance**:

1. **Supabase (Free)** — Create a Postgres project, grab the Transaction (`6543`) and Session (`5432`) pooler URLs, append `schema=gridlife` to **both**, keep `gridlife` unexposed from the Supabase Data API, and run `npx prisma migrate deploy`.
2. **Vercel API (Hobby)** — Import this repo with Root Directory `api`, set `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `CORS_ORIGIN`, and a temporary `SETUP_TOKEN`, and set the **Function Region** to match your database region.
3. **Vercel Web (Hobby)** — Import this repo with Root Directory `web` and set `NEXT_PUBLIC_API_URL` to your deployed API URL.
4. **Claim & Onboard** — Open your web URL (which redirects to `/setup`), claim the single owner account with `SETUP_TOKEN`, step through `/onboarding`, and remove `SETUP_TOKEN`.

Full step-by-step instructions, upgrade workflow, and free-tier limits: **[`docs/SELF_HOSTING.md`](docs/SELF_HOSTING.md)**.

---

## Local Quickstart

### Prerequisites
- Node.js `20+`
- Docker (for local PostgreSQL 16 on port `5433`)

### 1. Start PostgreSQL
```bash
docker compose up -d
```
PostgreSQL listens on `localhost:5433` (Adminer DB UI at `http://localhost:8080`).

### 2. Set up & start the API (`http://localhost:3000`)
```bash
cd api
cp .env.example .env
npm install
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```
Interactive Swagger docs (enabled automatically outside production): `http://localhost:3000/api/docs`

### 3. Set up & start the Web app (`http://localhost:3001`)
```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```

### Demo login (local seed)
`npm run prisma:seed` creates a fake demo account:
- **Email:** `demo@example.com`
- **Password:** `password123`

> **Tip:** Demo credentials are only displayed and prefilled on `/login` when `NEXT_PUBLIC_DEMO_MODE=true` is set in `web/.env.local`. Never enable `NEXT_PUBLIC_DEMO_MODE` or run `prisma:seed` against a production deployment.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Web (`web/`)** | Next.js 16 (App Router, client-rendered app shell), React 19, TypeScript, Tailwind CSS 4, shadcn/ui (`@base-ui/react`), Zustand, Framer Motion, `@dnd-kit` |
| **API (`api/`)** | NestJS 11, Prisma 6, Passport JWT, `class-validator`, `@nestjs/throttler`, Swagger, `ts-fsrs`, `bcrypt` |
| **Database** | PostgreSQL 16 (`gridlife` schema + optional PL/pgSQL assistant interface) |
| **Hosting** | Local: Docker Compose · Self-hosted: Supabase Free + Vercel Hobby |

---

## Documentation

| Document | Contents |
|----------|----------|
| [`docs/SELF_HOSTING.md`](docs/SELF_HOSTING.md) | Step-by-step free-tier deployment on Supabase + Vercel, first-run `/setup`, upgrades, and free-tier limits |
| [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md) | Complete reference for API/Web environment variables and all per-user settings |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System topology, modules, read-time sync behaviors, timezone handling, caching, and data model |
| [`docs/STUDY_SESSIONS.md`](docs/STUDY_SESSIONS.md) | Structured Study Sessions v1 JSON schema, runner flow, checkpoint gating, and cognitive-science basis |
| [`docs/ASSISTANT_SQL.md`](docs/ASSISTANT_SQL.md) | Optional compact single-call JSONB SQL functions (`gridlife.*`) for MCP assistants and SQL clients |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architectural decision log and rationale |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Planned milestones (iOS Capacitor app, habit restore, BYOK AI) and Good First Issues |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Local workflow, Conventional Commits, testing/linting, safe migrations, and hygiene rules |
| [`SECURITY.md`](SECURITY.md) | Private vulnerability reporting and production hardening checklist |
| [`AGENTS.md`](AGENTS.md) | Instructions and invariants for AI coding agents |

---

## License

Released under the [MIT License](LICENSE).
