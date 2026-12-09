# Gridlife

Mobile-first habit tracker and personal finance app with a clean, minimal UI. Built as a monorepo with a NestJS REST API and a Next.js frontend.

**Live:** web https://gridlife-rho.vercel.app · API https://gridlife-api.vercel.app (Supabase Postgres, Vercel Hobby).

## Docs

| Doc | Read it for |
|-----|-------------|
| [AGENTS.md](AGENTS.md) | Rules for AI coding agents working in this repo |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Production setup, data flow, behaviors that are easy to miss |
| [docs/DECISIONS.md](docs/DECISIONS.md) | What was decided and why (hosting, schema, iOS approach, performance) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Done, next (iOS app), known gaps |

## Scope

Gridlife is a **personal productivity dashboard** — one user, one account, habits + daily tasks + wallets in a single place. It is intentionally:

- **Mobile-first** — bottom tab bar on phones, sidebar on desktop, safe-area aware
- **Single-user** — no sign-up flow; accounts are seeded or inserted directly
- **Self-hosted friendly** — Postgres + API + static/SSR web, deployable for free to Supabase (Postgres) + Vercel (API and web)

Out of scope: multi-tenant accounts, public registration, and shared/collaborative data. An iOS app (Capacitor wrapping this web app, installed with a free Apple ID) is the next planned step; see [docs/ROADMAP.md](docs/ROADMAP.md).

## Features

### Habits

- Create, edit, soft-delete (archive), and drag-and-drop reorder habits
- Flexible schedules: daily, weekly, monthly, yearly, or custom interval
- Multi-count targets (e.g. drink water 8× per day) with tap-to-increment
- GitHub-style contribution grid with responsive history (8–52 weeks by viewport)
- Streak tracking and per-habit calendar history dialog
- **Track toggle** per habit — when off, the habit is paused (history kept, nothing due or on Tasks)
- Toggle today’s completion from the habit card, calendar dialog, or linked tasks on the Tasks page
- **Tasks integration** — tracked habits appear on the daily task list on scheduled days
- **Per-day controls** in the calendar dialog:
  - **Track today** — add a habit to today’s task list (restore a skipped day or add an off-schedule day)
  - **Skip / untrack** — remove a habit from today or a future day without pausing tracking globally
  - Grid shows skipped days (striped) and manually added days (dashed outline)
- Custom color and icon per habit (100 Lucide-style icons)

Archived habits are hidden from the list; there is no restore UI yet.

### Tasks

- Daily task list scoped to a selected date
- Month calendar heatmap showing completion per day (includes habits and standalone tasks)
- Standalone tasks with title, details, and subtasks
- Create, edit, delete, and drag-and-drop reorder (incomplete tasks only)
- **Add task or habit** — the + dialog lets you create a standalone task or pick a tracked habit not already on that day
- Habit-linked tasks auto-generated from habit schedules when tracking is on
- **Manually added habits** — add a tracked habit to any today/future day, even when it is not scheduled
- **Untrack habit** — remove a habit from today or a future day (eye-off); tracking stays on globally
- **Transfer to today** — move an incomplete standalone task from yesterday to today
- Dates older than yesterday are read-only; habit tasks can be toggled for today or yesterday
- Parent tasks require all subtasks complete before marking done

### Finance

- Multiple wallets with per-wallet currency, color, and icon (18 currencies, 10 wallet icons)
- Income, expense, and transfer transactions with full transaction history
- Create, edit, and delete wallets
- Computed wallet balances (SQL aggregation on the API)
- Network totals: split-by-currency or combined view with live FX conversion ([open.er-api.com](https://open.er-api.com))
- Historical balance chart and projected balance chart from planned transactions
- Planned transactions:
  - **Scheduled** — one-off future date
  - **Recurring** — weekly, monthly, or yearly with flexible schedule days
- Upcoming queue view; deactivate plans from the UI; due plans auto-materialize into real transactions on read
- Balance projection API (`week` / `month` / `year` ranges)
- Overdraft confirmation when expenses exceed wallet balance

### Settings & theming

- Dark and light mode (with contrast-safe per-habit and per-wallet colors)
- Theme toggle on the login page; persisted locally and synced to the API on change
- Logout

> **Note:** The API stores a default `currency` on `UserSettings`, but the Settings UI does not expose it yet. Finance views pick a display currency per session from your wallet currencies.

### Authentication

- Email/password login with JWT (7-day expiry by default)
- Demo account pre-seeded for local development
- Client-side route protection (`AuthGuard`); token stored in `localStorage`

## Tech stack

| Layer | Stack |
|-------|-------|
| **API** | NestJS 11, Prisma 6, PostgreSQL, Passport JWT, class-validator, Swagger |
| **Web** | Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui, Zustand, Framer Motion, `@dnd-kit` |
| **Infra** | Local: Docker Compose (Postgres 16 + Adminer). Production: Supabase Postgres + Vercel |

## Architecture

```
/gridlife
  /api          ← NestJS REST API (port 3000)
  /web          ← Next.js frontend (port 3001)
  docker-compose.yml
```

### Web routes

| Route | Description |
|-------|-------------|
| `/` | Redirects to `/tasks` |
| `/login` | Sign in + theme preview |
| `/habits` | Habit tracking |
| `/tasks` | Daily tasks + calendar (default landing) |
| `/study` | Study plans, phase maps, and FSRS flashcards |
| `/finance` | Wallets, transactions, charts, planned queue |
| `/settings` | Theme + logout |

Mobile uses a fixed bottom tab bar; desktop uses a sticky sidebar. Safe-area insets are respected for notched devices.

### API modules

All routes except `POST /auth/login` require `Authorization: Bearer <token>`. Responses are wrapped as `{ data, timestamp }`.

| Module | Base path | Highlights |
|--------|-----------|------------|
| Auth | `/auth` | Login |
| Users | `/me` | Profile (includes settings snapshot) |
| Habits | `/habits` | CRUD, reorder, toggle logs, skip/restore day on task list |
| Tasks | `/tasks` | Daily list, calendar, subtasks, reorder, add habit, untrack, transfer |
| Wallets | `/wallets` | CRUD, computed balances |
| Transactions | `/transactions` | List + create income/expense/transfer |
| Planned transactions | `/planned-transactions` | Queue, projection, scheduled/recurring, deactivate |
| Study | `/study` | Study plans, phase unlocking, FSRS flashcard review, Anki/CSV import-export |
| Settings | `/settings` | Update theme colors and default currency |

Interactive API docs: http://localhost:3000/api/docs

### Data model

PostgreSQL via Prisma. Core entities:

- **User** — root account; cascades to all owned data
- **Habit** + **HabitLog** — habits and daily completion counts (`archivedAt` for soft delete, `trackingEnabled` to pause scheduling)
- **HabitDaySkip** — per-day opt-out from the task list without pausing tracking
- **Task** + **Subtask** — daily tasks (optionally linked to a habit; `manuallyAdded` for off-schedule habit entries)
- **Wallet** + **Transaction** — accounts and ledger entries
- **PlannedTransaction** + **PlannedOccurrence** — scheduled/recurring rules and materialized occurrences
- **UserSettings** — base color, accent color, default currency (API only for currency today)

There is no public registration endpoint; users are created via seed or direct database insert.

## Quick start

### Prerequisites

- Node.js 20+
- Docker (for Postgres)

### 1. Database

```bash
docker compose up -d
```

Postgres runs on **port 5433** (mapped to avoid conflicts with a local Postgres install).

Adminer (DB UI): http://localhost:8080

### 2. API

```bash
cd api
cp .env.example .env
npm install
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

- API: http://localhost:3000
- Swagger: http://localhost:3000/api/docs

### 3. Web

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```

Web: http://localhost:3001

### Demo login

| Field | Value |
|-------|-------|
| Email | `demo@gridlife.app` |
| Password | `password123` |

Re-running `npm run prisma:seed` deletes and recreates the demo user with sample habits (including completion history), tasks, wallets, transactions, and planned rules. `deploy:prepare` (migrate + seed) is not run automatically on Vercel; run it manually only if you want the demo account reset.

## Environment variables

### API (`api/.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5433/gridlife` | PostgreSQL connection string used at runtime (Supabase: pooled URL) |
| `DIRECT_URL` | `postgresql://postgres:postgres@localhost:5433/gridlife` | Direct connection used by `prisma migrate` (same as `DATABASE_URL` locally) |
| `JWT_SECRET` | — | JWT signing secret (required) |
| `JWT_EXPIRES_IN` | `7d` | Token expiry |
| `PORT` | `3000` | HTTP listen port |
| `CORS_ORIGIN` | `http://localhost:3001` | Allowed frontend origins, comma-separated |

### Web (`web/.env.local`)

| Variable | Default | Description |
|----------|---------|-------------|
| `NEXT_PUBLIC_API_URL` | `http://localhost:3000` | Backend API base URL |

## Development scripts

### API (`cd api`)

| Script | Purpose |
|--------|---------|
| `npm run start:dev` | Dev server with watch |
| `npm run start:prod` | Production (`node dist/main`) |
| `npm run prisma:migrate` | Run migrations |
| `npm run prisma:seed` | Seed demo data |
| `npm run prisma:generate` | Regenerate Prisma client |
| `npm run test` | Unit tests |
| `npm run lint` | ESLint |

### Web (`cd web`)

| Script | Purpose |
|--------|---------|
| `npm run dev` | Dev server on port 3001 |
| `npm run build` | Production build |
| `npm run start` | Production server |
| `npm run lint` | ESLint |

## Design

Gridlife uses a minimal, mobile-first interface with dark and light modes:

- **Typography:** Space Grotesk (headings), JetBrains Mono (data/numbers)
- **Core surfaces:** clean rounded cards, subtle borders, responsive touch targets
- **Item colors:** per-habit and per-wallet colors for contribution grids and icon badges, adjusted automatically for light-mode contrast
- **Theming:** CSS variables via Zustand (`dark` and `light` modes)
- **Components:** shadcn/ui (base-nova)

## Deploy

Everything runs on free tiers.

| Service | Target | Root directory |
|---------|--------|----------------|
| Postgres | Supabase (free) | — |
| API | Vercel (Hobby) | `api` |
| Web | Vercel (Hobby) | `web` |

### 1. Supabase (database)

1. Create a Supabase project. Save the database password.
2. In **Connect → ORMs → Prisma**, copy the two connection strings:
   - **Transaction pooler** (port `6543`) → `DATABASE_URL`, with `?pgbouncer=true&connection_limit=1` appended
   - **Session pooler** (port `5432`) → `DIRECT_URL`
3. Apply migrations from your machine (Prisma uses `DIRECT_URL` for this):

   ```bash
   cd api
   DATABASE_URL="<pooled url>" DIRECT_URL="<session url>" npx prisma migrate deploy
   ```

4. Create your user (there is no sign-up endpoint). Either run the seed once (`npm run prisma:seed` with the same env vars; creates the demo user) or insert a user in the Supabase SQL editor with a bcrypt-hashed password.

**Sharing a Supabase project with another app** (the free plan allows 2 active projects): keep Gridlife in its own Postgres schema by appending `schema=gridlife` to both URLs, e.g. `...:6543/postgres?pgbouncer=true&connection_limit=1&schema=gridlife` and `...:5432/postgres?schema=gridlife`. Prisma then creates its tables (and `_prisma_migrations`) in `gridlife` and never touches `public`.

Free projects pause after 7 days with no database activity. Daily use keeps it awake; a paused project can be restored from the dashboard.

### 2. Vercel (API)

1. Import the repo as a new project and set **Root Directory** to `api`. Vercel detects NestJS (entrypoint `src/main.ts`) and deploys it as a single function.
2. Set environment variables:

   | Variable | Value |
   |----------|-------|
   | `DATABASE_URL` | Supabase transaction pooler URL (port 6543, `?pgbouncer=true&connection_limit=1`) |
   | `DIRECT_URL` | Supabase session pooler URL (port 5432) |
   | `JWT_SECRET` | Strong random secret (required) |
   | `CORS_ORIGIN` | Your web URL, e.g. `https://gridlife.vercel.app` (comma-separate extra origins) |
   | `JWT_EXPIRES_IN` | Optional (default `7d`) |

3. Deploy, then check `GET https://<api-project>.vercel.app/health`.

`api/vercel.json` pins the API to Vercel's Tokyo region (`hnd1`), next to a Supabase project in `ap-northeast-1`. Every request makes several sequential database queries, so keep the function in the same region as the database: change `regions` if your Supabase project lives elsewhere (Vercel's default is `iad1`, Washington D.C.).

Migrations are not run on deploy. After adding a migration, run `prisma migrate deploy` against Supabase as in step 1.3.

### 3. Vercel (Web)

1. Import the repo as a second project and set **Root Directory** to `web`.
2. Set environment variables:

   | Variable | Value |
   |----------|-------|
   | `NEXT_PUBLIC_API_URL` | Your API project URL (e.g. `https://gridlife-api.vercel.app`) |

   `NEXT_PUBLIC_*` vars are baked in at build time — set them for Production (and Preview if you use preview deploys).

3. Deploy. Make sure the API's `CORS_ORIGIN` matches the web URL you use.

### Production scripts (API)

| Script | Purpose |
|--------|---------|
| `postinstall` | Regenerates Prisma Client after `npm install` |
| `prisma:migrate:deploy` | Applies committed migrations (run manually against Supabase) |
