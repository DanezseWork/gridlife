# Gridlife API

NestJS 11 + Prisma 6 REST API for [Gridlife](../README.md).

## Local Development

Start PostgreSQL from the repository root (`docker compose up -d`), then:

```bash
cp .env.example .env
npm install
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

- **API base URL:** `http://localhost:3000`
- **Health check:** `GET http://localhost:3000/health`
- **Swagger UI** (outside production, or when `ENABLE_SWAGGER=true`): `http://localhost:3000/api/docs`

## Scripts

| Command | Description |
|---------|-------------|
| `npm run start:dev` | Start NestJS in watch mode |
| `npm run build` | Compile API and seed scripts to `dist/` |
| `npm run start:prod` | Run compiled production server (`node dist/main`) |
| `npm run lint` | Run ESLint checks (non-mutating) |
| `npm run lint:fix` | Run ESLint with `--fix` |
| `npm run format` | Format `src/` and `test/` with Prettier |
| `npm test` | Run Jest unit tests |
| `npm run test:e2e` | Run end-to-end REST & PostgreSQL function tests (`--runInBand`) |
| `npm run prisma:migrate` | Create/apply local migrations (`prisma migrate dev`) |
| `npm run prisma:migrate:deploy` | Apply committed migrations (`prisma migrate deploy`) |
| `npm run prisma:seed` | Reset and seed the local `demo@example.com` demo user |
| `npm run create-owner` | Interactive CLI to create the single owner account when 0 users exist |

See [`docs/CONFIGURATION.md`](../docs/CONFIGURATION.md) for environment variables and [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) for module details.
