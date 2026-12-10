# Gridlife Web

Next.js 16 + React 19 + Tailwind CSS 4 frontend for [Gridlife](../README.md).

## Local Development

With the API running on `http://localhost:3000`:

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3001`.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Next.js dev server on port `3001` |
| `npm run lint` | Run ESLint |
| `npm run build` | Create a production build |
| `npm run start` | Serve the production build |

## Routes

| Route | Purpose |
|-------|---------|
| `/` | Redirects to `/tasks` |
| `/setup` | First-run owner creation when `0` users exist (requires `SETUP_TOKEN`) |
| `/login` | Sign in + theme toggle |
| `/onboarding` | Skippable setup wizard shown until `settings.onboardedAt` is set |
| `/tasks` | Daily tasks, daily check-in card, overdue open loops, and completion calendar |
| `/habits` | Habit cards, contribution heatmaps, streaks, and per-habit calendar |
| `/study` | Study plans, phase ladders, structured session runner, materials, and FSRS flashcards |
| `/finance` | Wallets, transactions, network charts, and planned transaction queue |
| `/settings` | Theme, spending budget & locale, categories, task areas, check-in fields, and logout |

See [`docs/CONFIGURATION.md`](../docs/CONFIGURATION.md) and [`docs/SELF_HOSTING.md`](../docs/SELF_HOSTING.md) for configuration and deployment.
