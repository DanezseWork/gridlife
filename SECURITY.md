# Security Policy

## Supported Versions

Gridlife is maintained as a rolling release on `main`. Security fixes land on `main` first; self-hosters should track `main` (applying any Prisma migrations before deploying).

| Version | Supported |
|---------|-----------|
| `main` (latest) | Yes |
| Older commits / forks | No — upgrade to latest `main` |

---

## Reporting a Vulnerability Privately

**Please do NOT open a public GitHub issue or pull request for suspected security vulnerabilities.**

Instead, report vulnerabilities privately through **GitHub Private Vulnerability Reporting**:

1. Open the repository's **Security** tab on GitHub.
2. Click **Report a vulnerability** (`../../security/advisories/new`).
3. Include:
   - Affected component (`api`, `web`, `gridlife.*` SQL functions, or deployment config)
   - Step-by-step reproduction or proof of concept
   - Impact assessment (what an unauthenticated attacker or cross-origin page could achieve)

We aim to acknowledge reports within **72 hours** and coordinate a fix and advisory before public disclosure.

---

## Self-Hosted Deployment Hardening Checklist

Because every Gridlife deployment is single-owner and self-hosted, your security posture depends on a handful of configuration choices. Verify every item below when going live (see [`docs/SELF_HOSTING.md`](docs/SELF_HOSTING.md)):

- [ ] **Use a strong `JWT_SECRET` (32+ random characters)**
  - Generate with `openssl rand -base64 32`. In production (`NODE_ENV=production` or `VERCEL=1`), the API refuses to start without `JWT_SECRET` and warns if shorter than 32 characters.
- [ ] **Remove `SETUP_TOKEN` after claiming your instance**
  - `POST /setup` requires both `0` existing users and a constant-time match against `SETUP_TOKEN` (and is rate-limited to `5/min` per IP). Once your owner account exists, remove `SETUP_TOKEN` from your API environment variables.
- [ ] **Set `CORS_ORIGIN` to your exact frontend origin(s)**
  - Example: `https://my-gridlife-web.vercel.app` (no `*` wildcards, no trailing slash). Add `capacitor://localhost` only if you use an iOS Capacitor build.
- [ ] **Keep Swagger disabled in production**
  - Leave `ENABLE_SWAGGER` unset (or `false`) so `/api/docs` is not publicly served.
- [ ] **Keep Demo Mode disabled in production**
  - Leave `NEXT_PUBLIC_DEMO_MODE` unset (or `false`), and **never** run `npm run prisma:seed` against production.
- [ ] **Keep `gridlife` OUT of Supabase Data API's Exposed schemas**
  - In Supabase **Project Settings → Data API → Exposed schemas**, ensure `gridlife` is **not** exposed. Gridlife's migrations also revoke `USAGE` and `EXECUTE` on `gridlife` from `PUBLIC`, `anon`, and `authenticated`.
- [ ] **Scope optional MCP / SQL assistant connections carefully**
  - Direct SQL connectors (such as the Supabase MCP server) bypass the REST API and execute arbitrary SQL on your database project. Pass `--read-only` when read-only summaries suffice, and prefer a dedicated Supabase project rather than sharing credentials with untrusted tools.
