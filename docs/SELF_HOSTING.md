# Self-Hosting Gridlife on Free Tiers

Gridlife is designed for **one owner per deployment** and runs completely on free tiers:

- **Database:** [Supabase](https://supabase.com) Free (PostgreSQL 16)
- **API:** [Vercel](https://vercel.com) Hobby (`Root Directory: api`)
- **Web:** [Vercel](https://vercel.com) Hobby (`Root Directory: web`)

Total setup time is roughly **15 minutes**. No credit card or paid add-on is required.

---

## Prerequisites

- A GitHub account with your fork or clone of this repository
- A free Supabase account
- A free Vercel account
- Node.js `20+` installed locally (used once to apply Prisma migrations and whenever you upgrade)

---

## Step 1: Create & Migrate the Supabase Database

1. In the Supabase dashboard, click **New project**, pick the **region closest to you**, generate a strong database password, and save that password somewhere safe.
2. Once the project finishes provisioning, click **Connect** (top bar) → **ORMs** → **Prisma** and copy both connection strings:
   - **Transaction pooler** (port `6543`) → used for `DATABASE_URL` at runtime by serverless functions.
   - **Session pooler** (port `5432`) → used for `DIRECT_URL` when running `prisma migrate deploy`.
3. **Append `schema=gridlife` to BOTH connection strings.**
   > **Required:** Gridlife's tables, `_prisma_migrations`, security `REVOKE` statements, and `gridlife.*` PL/pgSQL functions are schema-qualified to `gridlife`. Both URLs **must** include `schema=gridlife`:
   >
   > ```text
   > DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1&schema=gridlife"
   > DIRECT_URL="postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?schema=gridlife"
   > ```
4. **Keep `gridlife` OUT of the Supabase Data API:**
   - In Supabase **Project Settings → Data API → Exposed schemas**, verify that only `public` (or default schemas) is listed and **`gridlife` is NOT added**.
   - Gridlife never uses PostgREST/`supabase-js`; its migrations also explicitly revoke `USAGE` and `EXECUTE` on `gridlife` from `PUBLIC`, `anon`, and `authenticated`.
5. From your local machine, apply all committed migrations to your new database:
   ```bash
   cd api
   npm ci
   DATABASE_URL="<your-transaction-pooler-url>" \
   DIRECT_URL="<your-session-pooler-url>" \
   npx prisma migrate deploy
   ```
   > **Never** run `npm run prisma:seed` against your production database — `prisma:seed` is strictly for local fake demo data.

---

## Step 2: Deploy the API on Vercel

1. In Vercel, click **Add New… → Project**, import your repository, and set:
   - **Project Name:** e.g. `my-gridlife-api`
   - **Root Directory:** `api`
2. Add the following **Environment Variables** (generate secrets with `openssl rand -base64 32`):

   | Variable | Value |
   |----------|-------|
   | `DATABASE_URL` | Supabase Transaction pooler URL (`:6543/...?pgbouncer=true&connection_limit=1&schema=gridlife`) |
   | `DIRECT_URL` | Supabase Session pooler URL (`:5432/...?schema=gridlife`) |
   | `JWT_SECRET` | Random secret, **at least 32 characters** (required in production) |
   | `CORS_ORIGIN` | Your upcoming web URL, e.g. `https://my-gridlife-web.vercel.app` (update if the final domain differs) |
   | `SETUP_TOKEN` | One-time random secret used to claim the owner account on `/setup` |

3. **Set the Function Region to match your database:**
   - Open your API project in Vercel → **Settings → Functions → Function Region**.
   - Select the region closest to your Supabase project (Vercel Hobby allows **one** region; Vercel's default is Washington, D.C. `iad1`, so changing this avoids cross-continent round trips on multi-query requests).
4. Click **Deploy** (or redeploy after changing Function Region).
5. Verify the API is healthy:
   ```bash
   curl https://<your-api-project>.vercel.app/health
   # Expected: {"data":{"status":"ok"},"timestamp":"..."}
   ```

---

## Step 3: Deploy the Web App on Vercel

1. In Vercel, click **Add New… → Project** a second time, select the **same repository**, and set:
   - **Project Name:** e.g. `my-gridlife-web`
   - **Root Directory:** `web`
2. Add the build-time **Environment Variable**:

   | Variable | Value |
   |----------|-------|
   | `NEXT_PUBLIC_API_URL` | `https://<your-api-project>.vercel.app` (no trailing slash) |

   > `NEXT_PUBLIC_*` variables are inlined into the browser bundle during `next build`. Keep `NEXT_PUBLIC_DEMO_MODE` unset (or `false`).
3. Click **Deploy**.
4. Confirm `CORS_ORIGIN` on your API project exactly matches your deployed Web URL (e.g. `https://my-gridlife-web.vercel.app`). If you changed `CORS_ORIGIN`, redeploy the API project so the updated env var takes effect.

---

## Step 4: First Run — Claim Your Deployment

1. Open your deployed Web URL (`https://<your-web-project>.vercel.app`). While `0` users exist in `gridlife."User"`, the app automatically redirects to **`/setup`**.
2. Enter your `SETUP_TOKEN`, display name (optional), email, and password (`8+` characters), then submit.
   - Prefer the command line instead of `SETUP_TOKEN`? Leave `SETUP_TOKEN` unset and run:
     ```bash
     cd api
     DATABASE_URL="<transaction-pooler-url>" DIRECT_URL="<session-pooler-url>" npm run create-owner
     ```
3. Step through the mobile-first **`/onboarding`** wizard (currency, timezone, budget period, wallets, categories, task areas, daily check-in fields, floor-day label, starter habits, and optional SQL study plan pack) — or skip any step and customize later in **Settings**.
4. **Remove `SETUP_TOKEN`** from your Vercel API project's Environment Variables (and redeploy at your convenience). Once `1` user exists, `POST /setup` permanently returns `409 Conflict` even if `SETUP_TOKEN` were still present, but removing one-time secrets is good hygiene.

---

## Upgrading Your Deployment

Migrations are intentionally **not** executed during Vercel builds (running migrations inside serverless preview/production builds is racy and unsafe). Whenever you pull new commits from upstream:

1. Pull the latest code locally:
   ```bash
   git pull origin main
   ```
2. Check if new folders exist under `api/prisma/migrations/`. **Apply migrations BEFORE deploying the new code to Vercel:**
   ```bash
   cd api
   npm ci
   DATABASE_URL="<transaction-pooler-url>" \
   DIRECT_URL="<session-pooler-url>" \
   npx prisma migrate deploy
   ```
3. Push to your fork's `main` branch (or trigger a Vercel deploy) so the API and Web projects deploy against the updated schema.

---

## Free-Tier Limits & Pausing

*Checked on: December 10, 2026 (verify current vendor pricing pages if self-hosting much later).*

| Service & Plan | Key Free-Tier Limits | Notes for Gridlife |
|----------------|----------------------|--------------------|
| **Supabase Free** | **500 MB** database size · **1 GB** file storage · **2** active projects per account · **Pauses after 1 week (7 days)** of inactivity | Text/numeric habits, tasks, flashcards, and transactions use very little space (tens of thousands of rows fit well under 50 MB). Daily use keeps the database active. |
| **Vercel Hobby** | **1 Function Region** per project · Personal / non-commercial use · Serverless execution & bandwidth quotas | Pinning the API project's single Function Region next to your Supabase region keeps tab loads fast. |

### What to do if your Supabase project pauses

If you don't open Gridlife for 7 consecutive days on the Supabase Free plan, Supabase pauses the Postgres compute instance (your web app will show *"Unable to reach the server"* or `500` errors on login/fetch):

1. Sign in to the [Supabase Dashboard](https://supabase.com/dashboard) and open your project.
2. Click **Restore project** (or **Resume**).
3. Wait **1–2 minutes** for Postgres and Supavisor poolers to come back online. **No data is lost**, and you do not need to redeploy Vercel or re-run migrations.

---

## Optional: Sharing One Supabase Project with Another App

Because Supabase Free limits an organization to **2 active projects**, you may want to host Gridlife inside a Supabase project you already use for another personal app:

- Because both `DATABASE_URL` and `DIRECT_URL` include `schema=gridlife`, Prisma places `_prisma_migrations` and every Gridlife table and function strictly inside the `gridlife` schema and **never touches `public` or any other schema**.
- Back up your database before running migrations on a shared project, never run `prisma migrate reset` or `prisma db push`, and keep `gridlife` excluded from the Supabase Data API's exposed schemas.
