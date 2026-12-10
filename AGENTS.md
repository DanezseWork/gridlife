# Gridlife: Instructions for AI Coding Agents

Gridlife is an open-source, self-hostable personal dashboard for tasks, habits, structured study, daily check-ins, and personal finance — designed for **one owner per deployment** on free tiers.

Read these documents before making non-trivial changes:
1. [`README.md`](README.md) — features, local quickstart, and tech stack
2. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — module layout, read-time sync behaviors, timezone headers, caching, and study model
3. [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md) — all environment variables and per-user settings
4. [`docs/DECISIONS.md`](docs/DECISIONS.md) — architectural decisions and why they exist; do not reverse them silently
5. [`docs/ROADMAP.md`](docs/ROADMAP.md) — planned work and scope boundaries

## Monorepo Layout

- `api/`: NestJS 11 + Prisma 6 REST API (PostgreSQL 16, schema `gridlife`).
- `web/`: Next.js 16 + React 19 + Tailwind CSS 4 client-rendered frontend. **Next.js 16 includes breaking changes from older training data — read `web/AGENTS.md` and check `web/node_modules/next/dist/docs/` before introducing Next.js framework APIs.**
- `docs/` & `examples/`: Public documentation and portable Study Plan Packs.

## Hard Rules

- **Free tiers only.** Everything must run on free tiers (Supabase Free, Vercel Hobby, free Apple ID for sideloaded iOS). Never add required paid services, credit-card dependencies, or mandatory paid APIs.
- **Never commit secrets or personal data.** No real database URLs, passwords, JWT secrets, live deployment URLs, or personal names/emails in code, docs, seeds, tests, or commits. Use `@example.com` emails, `UTC` default timezones, `USD` default currency, and clearly fake sample data.
- **Only touch the `gridlife` PostgreSQL schema.** Self-hosters may share a Postgres instance with another app in `public` or other schemas. Never write SQL or migrations that touch schemas outside `gridlife`, keep `REVOKE` statements isolating `gridlife` from `PUBLIC`/`anon`/`authenticated`, and never run `prisma migrate reset` or `prisma db push` against a live database.
- **Migrations are manual and backwards-safe.** Create migrations locally under `api/prisma/migrations/` (never edit already-merged migrations). Use **expand → migrate → contract** when replacing columns, and state clearly in PR descriptions whenever `npx prisma migrate deploy` must be run before deploying.
- **Never run `prisma:seed` against production.** `prisma:seed` resets and seeds `demo@example.com` for local development only.
- **Single owner per deployment.** Do not add multi-tenancy, public sign-up flows, or shared accounts. First-run claiming happens once via `/setup` (`SETUP_TOKEN`) or `npm run create-owner`.
- **Mobile-first.** Design every screen for a phone viewport (`~390px`) first with touch-friendly targets and safe-area insets, scaling cleanly to desktop.

## Conventions

- **Response envelope & auth:** API responses are wrapped `{ data, timestamp }` by `ResponseInterceptor`. All routes require a Bearer JWT unless decorated with `@Public()`.
- **Timezones:** Clients send `X-Timezone-Offset` on every request for calendar-day `"today"` resolution; server-side FSRS scheduling and `gridlife.*` SQL functions use `UserSettings.timezone` (`UTC` default). Keep sending `X-Timezone-Offset` from any new client.
- **Set-based read-time syncs:** `GET /tasks` (diff-based habit-task sync) and planned-transaction reads (due occurrence materialization) can write to Postgres. Keep them set-based and idempotent; avoid per-row network round trips.
- **Client API cache:** All web requests go through `web/lib/api.ts`. When adding a `GET` loaded on page mount, add its path to `apiPaths`, seed initial state via `peekCached`, and render skeletons only when uncached.
- **Computed balances & progression:** Wallet balances and Study XP/level/streak are derived on read, never stored as mutable counters.
- **Dual validation where shared with SQL:** Budget period bounds (`budget-period.utils.ts` ↔ `gridlife._budget_period_bounds`) and Study Session v1 content (`session-content.validator.ts` ↔ `gridlife._validate_session_content`) must stay in parity between TypeScript and PL/pgSQL.

## Verification & Workflow

- Work on a feature branch, use Conventional Commits, and open a Pull Request.
- Before opening or updating a PR, run:
  - `cd api && npm run lint && npm test && npm run test:e2e && npm run build`
  - `cd web && npm run lint && npm run build`
- Keep documentation in sync with code changes (`docs/CONFIGURATION.md`, `docs/ARCHITECTURE.md`, `docs/ASSISTANT_SQL.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md`).
