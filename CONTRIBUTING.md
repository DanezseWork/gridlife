# Contributing to Gridlife

Thanks for your interest in contributing to Gridlife! Gridlife is built to stay simple, fast, mobile-first, and free to self-host for a single owner per deployment.

Before writing code, please skim [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), and [`docs/ROADMAP.md`](docs/ROADMAP.md) (including the **Good First Issues** list).

---

## 1. Local Development Setup

### Prerequisites
- **Node.js `20+`** and `npm`
- **Docker** (runs local PostgreSQL 16 on port `5433` so it won't collide with a local Postgres on `5432`)

### Bootstrapping
```bash
# 1. Start PostgreSQL (+ Adminer on :8080)
docker compose up -d

# 2. Set up the API (:3000)
cd api
cp .env.example .env
npm ci
npx prisma migrate deploy
npm run prisma:seed
npm run start:dev
```

In a second terminal:
```bash
# 3. Set up the Web app (:3001)
cd web
cp .env.example .env.local
# Optional: echo "NEXT_PUBLIC_DEMO_MODE=true" >> .env.local
npm ci
npm run dev
```

Sign in at `http://localhost:3001/login` with `demo@example.com` / `password123`.

---

## 2. Branch, Commit & PR Workflow

1. Create a descriptive branch from `main` (e.g. `feat/restore-archived-habits`, `fix/weekly-budget-anchor`, `docs/clarify-pooler-urls`).
2. Follow **Conventional Commits** for commit messages and PR titles:
   - `feat:` / `feat(study):` — user-facing features
   - `fix:` — bug fixes
   - `docs:` — documentation updates
   - `refactor:` — internal code restructuring without behavior changes
   - `test:` — unit or end-to-end test additions
   - `chore:` — tooling, CI, or dependency maintenance
3. Fill out `.github/PULL_REQUEST_TEMPLATE.md`, including mobile (`~390px`) and desktop screenshots in **both Dark and Light mode** (using fake demo data) whenever UI changes are involved.

---

## 3. Lint, Test & Build Expectations

GitHub Actions CI runs all of the following on every PR and push to `main`. Run them locally before pushing:

### API (`cd api`)
```bash
npm run format      # Prettier formatting across src/ and test/
npm run lint        # ESLint (must exit 0 with zero errors)
npm test            # Unit tests (budget bounds, JWT secret, study validators, wallets, schedules)
npm run test:e2e    # End-to-end REST + PL/pgSQL tests against local Postgres (--runInBand)
npm run build       # Compiles NestJS app and seed script
```

> **Note:** `npm run test:e2e` clears and reseeds tables inside the database configured in `api/.env`. Run it only against your local Docker database (or a dedicated disposable test database), never against a personal database. Run `npm run prisma:seed` afterward if you want the local demo dataset back.

### Web (`cd web`)
```bash
npm run lint        # ESLint including React 19 / Next.js 16 rules (must exit 0)
npm run build       # Full production type-check and Next.js build
```

---

## 4. Adding Database Migrations Safely

Self-hosters apply migrations against live databases with `npx prisma migrate deploy` before deploying new code:

1. **Never edit an already-merged migration file** under `api/prisma/migrations/` — Prisma verifies migration checksums.
2. **`gridlife` schema only**:
   - Keep all DDL inside the `gridlife` schema (`schema=gridlife` on connection URLs).
   - Schema-qualify any PL/pgSQL functions (`CREATE OR REPLACE FUNCTION gridlife.<name> ... SET search_path = gridlife, pg_catalog`) and preserve the `REVOKE` block at the bottom of function migrations so `PUBLIC`, `anon`, and `authenticated` never gain access.
3. **Expand → Migrate → Contract** for breaking schema changes:
   - **Expand**: Add the new nullable/defaulted column or table, backfill existing rows in SQL, and dual-write if external SQL callers need a transition window.
   - **Contract**: In a later migration, **assert** (`DO $$ BEGIN IF EXISTS (...) THEN RAISE EXCEPTION ...; END IF; END $$;`) that all legacy data has been migrated before executing `ALTER TABLE ... DROP COLUMN ...`, and test both the failure and success cases in `api/test/`.
4. Call out any required migration clearly in the PR description under **Migration needed?**.

---

## 5. No Personal Data in Code, Docs, Seeds, or Fixtures

To keep the repository safe and welcoming for everyone:

- Use **`@example.com`** for all sample/test email addresses (e.g. `demo@example.com`, `owner@example.com`).
- Keep **`UTC`** as the default timezone and **`USD`** as the default currency in schemas, services, and seeds (tests that specifically verify multi-timezone or multi-currency math may test a variety of IANA zones and ISO currencies).
- Never include real deployment URLs (`*.vercel.app`, `*.supabase.co`), real region pins in config files, personal financial figures, or personal habit/task logs in commits, screenshots, seeds, or test fixtures.
