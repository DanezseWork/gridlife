# Gridlife: instructions for AI coding agents

Gridlife is the owner's personal, single-user habit, task and finance app. It is live and in daily use, so treat `main` as production.

Read before changing anything:
1. [README.md](README.md): features, local setup, env vars
2. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): production setup and the non-obvious behaviors
3. [docs/DECISIONS.md](docs/DECISIONS.md): decisions already made; do not reverse them without asking the owner
4. [docs/ROADMAP.md](docs/ROADMAP.md): what to work on next

## Layout

- `api/`: NestJS 11 + Prisma 6 REST API. Deployed to Vercel project `gridlife-api` (region `hnd1`).
- `web/`: Next.js 16 + React 19 + Tailwind 4, client-rendered pages. Deployed to Vercel project `gridlife`. **This Next.js version has breaking changes from what you may know. Read `web/AGENTS.md` and the guides in `web/node_modules/next/dist/docs/` before using Next APIs.**
- Database: Supabase Postgres, schema `gridlife` inside a project shared with another app.

## Hard rules

- **Free tiers only.** Vercel Hobby, Supabase free, free Apple ID. Do not add paid services or anything that needs a credit card.
- **Never commit secrets.** No database URLs with passwords, JWT secrets or user credentials in code, docs or commits. The repo is public. Secrets live in Vercel project env vars; locally in `api/.env` and `web/.env.local` (gitignored).
- **Only touch the `gridlife` schema.** The Supabase database also holds another app's data in other schemas. Never run SQL, migrations or `prisma db push` that could affect them. Never use `prisma migrate reset` or `db push` against production.
- **Migrations are manual.** Add migrations with `prisma migrate dev` locally. Production is updated by running `prisma migrate deploy` with the Supabase URLs (see ARCHITECTURE.md). Say clearly in your summary when a change needs a migration applied.
- **Do not run `prisma:seed` against production.**
- **Notion is the owner's source of truth** for money, tasks and habits. Do not build Notion sync or re-import data unless asked.
- **Keep it single-user.** No sign-up flow, multi-tenancy or sharing.
- **Mobile-first.** Design for an iPhone screen first; keep safe-area handling.

## Conventions

- API responses are wrapped `{ data, timestamp }`. Routes need a JWT unless marked `@Public()`.
- Clients send `X-Timezone-Offset`; the server uses it for "today". Keep sending it from any new client.
- `GET /tasks` and the planned-transaction reads write to the DB (habit-task sync, auto-posting due bills). Keep those paths set-based and idempotent; avoid per-row round trips, since every query crosses the network to Supabase.
- Web data goes through `web/lib/api.ts`. For a new GET that a page loads on mount, add its path to `apiPaths`, seed state from `peekCached`, and show a skeleton only when nothing is cached.
- Wallet balances are computed from transactions, never stored.
- Run `npm run lint` and `npm run build` in the package you changed. Some lint errors predate Dec 2026 (listed in ROADMAP.md); do not add new ones.

## Workflow

- Work on a branch and open a PR. Vercel builds a preview of both projects for every PR; check both are Ready before asking the owner to merge.
- Merging to `main` deploys to production.
- Keep the docs current: when you make a decision the owner agrees to, add it to `docs/DECISIONS.md`; when you finish or add roadmap items, update `docs/ROADMAP.md`.
