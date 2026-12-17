import 'dotenv/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { computeBudgetPeriodBounds } from '../src/common/budget-period.utils';
import { parseDateKey } from '../src/common/date.utils';
import { DEFAULT_AREAS, DEFAULT_CATEGORIES } from '../src/common/defaults';
import { PrismaService } from '../src/prisma.service';

interface SqlResultRow {
  result: unknown;
}

interface BoundsRow {
  period: string;
  curr_start: Date | string | null;
  curr_end: Date | string | null;
  prev_start: Date | string | null;
  prev_end: Date | string | null;
}

function toIsoDate(val: Date | string | null): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val.slice(0, 10);
  return val.toISOString().slice(0, 10);
}

/**
 * Splits a PostgreSQL script (including dollar-quoted DO $$ ... $$; blocks)
 * into individual top-level executable SQL statements for $executeRawUnsafe.
 */
function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inDollar = false;
  let inSingleQuote = false;
  let inLineComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }

    if (!inDollar && !inSingleQuote && ch === '-' && next === '-') {
      inLineComment = true;
      current += ch;
      continue;
    }

    if (!inDollar && ch === "'") {
      current += ch;
      if (inSingleQuote && next === "'") {
        current += next;
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }

    if (!inSingleQuote && ch === '$' && next === '$') {
      inDollar = !inDollar;
      current += '$$';
      i += 1;
      continue;
    }

    if (!inDollar && !inSingleQuote && ch === ';') {
      const trimmed = current.trim();
      const withoutComments = trimmed
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim();
      if (withoutComments.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const trailing = current.trim();
  const trailingWithoutComments = trailing
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .trim();
  if (trailingWithoutComments.length > 0) {
    statements.push(trailing);
  }

  return statements;
}

describe('Public Self-Hostable Release & Contract Migration (e2e & SQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let ipCounter = 0;

  function nextTestIp(): string {
    ipCounter += 1;
    return `10.30.0.${ipCounter}`;
  }

  async function callSqlJson<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T> {
    const rows = await prisma.$queryRawUnsafe<SqlResultRow[]>(sql, ...params);
    return rows[0].result as T;
  }

  async function wipeAllTables() {
    await prisma.reviewLog.deleteMany();
    await prisma.card.deleteMany();
    await prisma.deck.deleteMany();
    await prisma.studySessionAttempt.deleteMany();
    await prisma.studySessionMaterial.deleteMany();
    await prisma.studyMaterial.deleteMany();
    await prisma.studySession.deleteMany();
    await prisma.studyPhase.deleteMany();
    await prisma.studyPlan.deleteMany();
    await prisma.dailyCheckin.deleteMany();
    await prisma.checkinField.deleteMany();
    await prisma.category.deleteMany();
    await prisma.area.deleteMany();
    await prisma.subtask.deleteMany();
    await prisma.task.deleteMany();
    await prisma.plannedOccurrence.deleteMany();
    await prisma.plannedTransaction.deleteMany();
    await prisma.transaction.deleteMany();
    await prisma.wallet.deleteMany();
    await prisma.habitDaySkip.deleteMany();
    await prisma.habitLog.deleteMany();
    await prisma.habit.deleteMany();
    await prisma.userSettings.deleteMany();
    await prisma.user.deleteMany();
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await wipeAllTables();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('1. First-run /setup & rate limiting', () => {
    it('reports needsSetup=true when 0 users exist, refuses missing/wrong SETUP_TOKEN, works once, then refuses when a user exists', async () => {
      const prevSetupToken = process.env.SETUP_TOKEN;
      try {
        delete process.env.SETUP_TOKEN;

        const statusBefore = await request(app.getHttpServer())
          .get('/setup/status')
          .expect(200);
        expect(
          (statusBefore.body as { data: { needsSetup: boolean } }).data,
        ).toEqual({ needsSetup: true });

        // Refused when SETUP_TOKEN env var is not configured
        await request(app.getHttpServer())
          .post('/setup')
          .set('x-forwarded-for', nextTestIp())
          .send({
            setupToken: 'anything',
            email: 'owner@example.com',
            password: 'secure-password-123',
            name: 'Alex',
          })
          .expect(403);

        process.env.SETUP_TOKEN = 'correct-setup-token-secret';

        // Refused with wrong token
        await request(app.getHttpServer())
          .post('/setup')
          .set('x-forwarded-for', nextTestIp())
          .send({
            setupToken: 'wrong-setup-token',
            email: 'owner@example.com',
            password: 'secure-password-123',
            name: 'Alex',
          })
          .expect(403);

        // Succeeds once with matching token
        const setupRes = await request(app.getHttpServer())
          .post('/setup')
          .set('x-forwarded-for', nextTestIp())
          .send({
            setupToken: 'correct-setup-token-secret',
            email: 'owner@example.com',
            password: 'secure-password-123',
            name: 'Alex',
          })
          .expect(201);

        const jwt = (setupRes.body as { data: { token: string } }).data.token;
        expect(typeof jwt).toBe('string');
        expect(jwt.length).toBeGreaterThan(20);

        // Returned JWT works immediately on /me and defaults to USD + onboardedAt = null
        const meRes = await request(app.getHttpServer())
          .get('/me')
          .set('Authorization', `Bearer ${jwt}`)
          .expect(200);

        expect(
          (meRes.body as { data: Record<string, unknown> }).data,
        ).toMatchObject({
          email: 'owner@example.com',
          name: 'Alex',
          settings: {
            currency: 'USD',
            budgetPeriod: 'monthly',
            periodAnchors: [1],
            floorDayLabel: 'Rest day',
            onboardedAt: null,
          },
        });

        // Default categories and areas were provisioned so account works even if onboarding is skipped
        const [catsRes, areasRes] = await Promise.all([
          request(app.getHttpServer())
            .get('/categories')
            .set('Authorization', `Bearer ${jwt}`)
            .expect(200),
          request(app.getHttpServer())
            .get('/areas')
            .set('Authorization', `Bearer ${jwt}`)
            .expect(200),
        ]);
        expect((catsRes.body as { data: unknown[] }).data).toHaveLength(
          DEFAULT_CATEGORIES.length,
        );
        expect((areasRes.body as { data: unknown[] }).data).toHaveLength(
          DEFAULT_AREAS.length,
        );

        // Status now reports needsSetup = false, and second POST /setup is refused
        const statusAfter = await request(app.getHttpServer())
          .get('/setup/status')
          .expect(200);
        expect(
          (statusAfter.body as { data: { needsSetup: boolean } }).data,
        ).toEqual({ needsSetup: false });

        await request(app.getHttpServer())
          .post('/setup')
          .set('x-forwarded-for', nextTestIp())
          .send({
            setupToken: 'correct-setup-token-secret',
            email: 'intruder@example.com',
            password: 'secure-password-123',
          })
          .expect(409);
      } finally {
        if (prevSetupToken === undefined) {
          delete process.env.SETUP_TOKEN;
        } else {
          process.env.SETUP_TOKEN = prevSetupToken;
        }
      }
    });

    it('throttles rapid POST /auth/login attempts from the same IP with 429', async () => {
      const fixedIp = '198.51.100.77';
      for (let i = 0; i < 5; i++) {
        await request(app.getHttpServer())
          .post('/auth/login')
          .set('x-forwarded-for', fixedIp)
          .send({ email: 'nobody@example.com', password: 'wrong-password' })
          .expect(401);
      }

      await request(app.getHttpServer())
        .post('/auth/login')
        .set('x-forwarded-for', fixedIp)
        .send({ email: 'nobody@example.com', password: 'wrong-password' })
        .expect(429);
    });
  });

  describe('2. Contract migration pre-drop assertion (20261210120000_public_release_contract)', () => {
    const testSchema = 'contract_migration_assertion_test';
    const migrationPath = path.resolve(
      __dirname,
      '../prisma/migrations/20261210120000_public_release_contract/migration.sql',
    );
    const fullMigrationSql = fs.readFileSync(migrationPath, 'utf8');
    const part3Index = fullMigrationSql.indexOf('-- Part 3:');
    const contractDdlStatements = splitSqlStatements(
      part3Index >= 0
        ? fullMigrationSql.slice(0, part3Index)
        : fullMigrationSql,
    );

    async function recreatePreContractFixtureSchema() {
      await prisma.$executeRawUnsafe(
        `DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`,
      );
      await prisma.$executeRawUnsafe(`CREATE SCHEMA "${testSchema}"`);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE "${testSchema}"."DailyCheckin" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "userId" TEXT NOT NULL,
          "date" DATE NOT NULL,
          "values" JSONB NOT NULL DEFAULT '{}'::jsonb,
          "noSpend" BOOLEAN NOT NULL DEFAULT false,
          "bibleRecapDay" INTEGER,
          "runKm" DECIMAL(6,2),
          "runSeconds" INTEGER,
          "studySession" TEXT,
          "floorDay" BOOLEAN NOT NULL DEFAULT false,
          "phoneOut" BOOLEAN NOT NULL DEFAULT false,
          "notes" TEXT
        )
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE "${testSchema}"."UserSettings" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "userId" TEXT NOT NULL UNIQUE,
          "budgetPeriod" TEXT NOT NULL DEFAULT 'monthly',
          "periodAnchors" JSONB NOT NULL DEFAULT '[1]'::jsonb,
          "budgetTarget" DECIMAL(12,2),
          "flexTargetPerHalf" DECIMAL(12,2),
          "paydays" JSONB NOT NULL DEFAULT '[15, "last"]'::jsonb,
          "onboardedAt" TIMESTAMP(3)
        )
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE "${testSchema}"."CheckinField" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "userId" TEXT NOT NULL,
          "key" TEXT NOT NULL,
          "archivedAt" TIMESTAMP(3)
        )
      `);
    }

    async function executeContractDdlInSchema() {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `SET LOCAL search_path = "${testSchema}", pg_catalog`,
        );
        for (const stmt of contractDdlStatements) {
          await tx.$executeRawUnsafe(stmt);
        }
      });
    }

    afterEach(async () => {
      await prisma.$executeRawUnsafe(
        `DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`,
      );
    });

    it('fails with RAISE EXCEPTION and preserves legacy columns whenever an unmigrated legacy value exists', async () => {
      expect(contractDdlStatements.length).toBeGreaterThanOrEqual(4);

      // Case A: unmigrated DailyCheckin.runKm (not present in DailyCheckin.values)
      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."DailyCheckin" ("id", "userId", "date", "values", "runKm")
        VALUES ('dc-1', 'u-1', '2026-05-10'::date, '{}'::jsonb, 6.25)
      `);

      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated DailyCheckin\.runKm/,
      );

      // Verify transaction aborted before dropping any column
      const colsAfterAbort = await prisma.$queryRawUnsafe<
        Array<{ column_name: string }>
      >(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'DailyCheckin'`,
        testSchema,
      );
      expect(colsAfterAbort.map((c) => c.column_name)).toEqual(
        expect.arrayContaining([
          'bibleRecapDay',
          'runKm',
          'runSeconds',
          'studySession',
          'phoneOut',
        ]),
      );

      // Case B: unmigrated DailyCheckin.bibleRecapDay, runSeconds, studySession, and phoneOut
      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."DailyCheckin" ("id", "userId", "date", "values", "bibleRecapDay")
        VALUES ('dc-bible', 'u-1', '2026-05-11'::date, '{}'::jsonb, 42)
      `);
      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated DailyCheckin\.bibleRecapDay/,
      );

      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."DailyCheckin" ("id", "userId", "date", "values", "runSeconds")
        VALUES ('dc-sec', 'u-1', '2026-05-11'::date, '{}'::jsonb, 1500)
      `);
      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated DailyCheckin\.runSeconds/,
      );

      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."DailyCheckin" ("id", "userId", "date", "values", "studySession")
        VALUES ('dc-study', 'u-1', '2026-05-11'::date, '{}'::jsonb, 'Joins 1')
      `);
      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated DailyCheckin\.studySession/,
      );

      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."DailyCheckin" ("id", "userId", "date", "values", "phoneOut")
        VALUES ('dc-2', 'u-1', '2026-05-11'::date, '{}'::jsonb, true)
      `);
      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated DailyCheckin\.phoneOut/,
      );

      // Case C: unmigrated UserSettings.flexTargetPerHalf
      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."UserSettings" ("id", "userId", "budgetPeriod", "periodAnchors", "budgetTarget", "flexTargetPerHalf", "paydays")
        VALUES ('us-1', 'u-1', 'semi_monthly', '[15, "last"]'::jsonb, NULL, 4200, '[15, "last"]'::jsonb)
      `);
      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated UserSettings\.flexTargetPerHalf/,
      );

      // Case D: unmigrated custom UserSettings.paydays left on default periodAnchors
      await recreatePreContractFixtureSchema();
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."UserSettings" ("id", "userId", "budgetPeriod", "periodAnchors", "paydays")
        VALUES ('us-2', 'u-1', 'monthly', '[1]'::jsonb, '[10, "last"]'::jsonb)
      `);
      await expect(executeContractDdlInSchema()).rejects.toThrow(
        /Contract migration aborted: unmigrated UserSettings\.paydays/,
      );
    });

    it('passes on a migrated fixture, drops all legacy columns, and archives any legacy study_session CheckinField', async () => {
      await recreatePreContractFixtureSchema();

      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."DailyCheckin" (
          "id", "userId", "date", "values", "noSpend",
          "bibleRecapDay", "runKm", "runSeconds", "studySession", "phoneOut"
        ) VALUES (
          'dc-migrated',
          'u-1',
          '2026-05-10'::date,
          '{"bible_recap_day": 130, "run_km": 6.25, "run_seconds": 1875, "study_session": "Joins 2", "phone_out": true}'::jsonb,
          true,
          130,
          6.25,
          1875,
          'Joins 2',
          true
        )
      `);

      // Migrated semi-monthly user + freshly provisioned /setup monthly user
      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."UserSettings" (
          "id", "userId", "budgetPeriod", "periodAnchors", "budgetTarget", "flexTargetPerHalf", "paydays"
        ) VALUES
          ('us-migrated', 'u-1', 'semi_monthly', '[10, "last"]'::jsonb, 4200, 4200, '[10, "last"]'::jsonb),
          ('us-fresh', 'u-2', 'monthly', '[1]'::jsonb, NULL, NULL, '[15, "last"]'::jsonb)
      `);

      await prisma.$executeRawUnsafe(`
        INSERT INTO "${testSchema}"."CheckinField" ("id", "userId", "key", "archivedAt")
        VALUES
          ('cf-study', 'u-1', 'study_session', NULL),
          ('cf-mood', 'u-1', 'mood', NULL)
      `);

      await executeContractDdlInSchema();

      const checkinCols = await prisma.$queryRawUnsafe<
        Array<{ column_name: string }>
      >(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'DailyCheckin'`,
        testSchema,
      );
      const checkinColNames = checkinCols.map((c) => c.column_name);
      expect(checkinColNames).toEqual(
        expect.arrayContaining(['values', 'noSpend', 'floorDay', 'notes']),
      );
      expect(checkinColNames).not.toEqual(
        expect.arrayContaining([
          'bibleRecapDay',
          'runKm',
          'runSeconds',
          'studySession',
          'phoneOut',
        ]),
      );

      const settingsCols = await prisma.$queryRawUnsafe<
        Array<{ column_name: string }>
      >(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'UserSettings'`,
        testSchema,
      );
      const settingsColNames = settingsCols.map((c) => c.column_name);
      expect(settingsColNames).toEqual(
        expect.arrayContaining([
          'budgetPeriod',
          'periodAnchors',
          'budgetTarget',
        ]),
      );
      expect(settingsColNames).not.toEqual(
        expect.arrayContaining(['paydays', 'flexTargetPerHalf']),
      );

      const fieldsAfter = await prisma.$queryRawUnsafe<
        Array<{ key: string; archived: boolean }>
      >(
        `SELECT "key", ("archivedAt" IS NOT NULL) AS archived FROM "${testSchema}"."CheckinField" ORDER BY "key" ASC`,
      );
      expect(fieldsAfter).toEqual([
        { key: 'mood', archived: false },
        { key: 'study_session', archived: true },
      ]);
    });
  });

  describe('3. SQL _budget_period_bounds, claude_flex, checkin(), claude_payday(), claude_config(), and safe-delete guards', () => {
    it('matches SQL _budget_period_bounds with TypeScript computeBudgetPeriodBounds across all period types and month ends (28/29/30/31)', async () => {
      const cases: Array<{
        date: string;
        period: 'monthly' | 'semi_monthly' | 'biweekly' | 'weekly';
        anchors: unknown;
      }> = [
        { date: '2026-02-27', period: 'monthly', anchors: [31] },
        { date: '2026-02-28', period: 'monthly', anchors: [31] },
        { date: '2028-02-28', period: 'monthly', anchors: [31] },
        { date: '2028-02-29', period: 'monthly', anchors: [31] },
        { date: '2026-04-30', period: 'monthly', anchors: ['last'] },
        { date: '2026-01-31', period: 'semi_monthly', anchors: [15, 'last'] },
        { date: '2026-06-14', period: 'semi_monthly', anchors: [1, 15] },
        {
          date: '2026-01-14',
          period: 'biweekly',
          anchors: { anchor: '2026-01-15' },
        },
        {
          date: '2026-01-29',
          period: 'biweekly',
          anchors: { anchor: '2026-01-15' },
        },
        { date: '2026-06-21', period: 'weekly', anchors: { weekStart: 1 } },
        { date: '2026-06-21', period: 'weekly', anchors: { weekStart: 0 } },
      ];

      for (const tc of cases) {
        const expected = computeBudgetPeriodBounds(
          tc.date,
          tc.period,
          tc.anchors,
        )!;
        const rows = await prisma.$queryRawUnsafe<BoundsRow[]>(
          `SELECT * FROM gridlife._budget_period_bounds($1::date, $2::text, $3::jsonb)`,
          tc.date,
          tc.period,
          JSON.stringify(tc.anchors),
        );
        expect({
          period: rows[0].period,
          currStart: toIsoDate(rows[0].curr_start),
          currEnd: toIsoDate(rows[0].curr_end),
          prevStart: toIsoDate(rows[0].prev_start),
          prevEnd: toIsoDate(rows[0].prev_end),
        }).toEqual(expected);
      }

      const noneRows = await prisma.$queryRawUnsafe<BoundsRow[]>(
        `SELECT * FROM gridlife._budget_period_bounds('2026-06-21'::date, 'none', '[]'::jsonb)`,
      );
      expect(toIsoDate(noneRows[0].curr_start)).toBeNull();
    });

    it('supports checkin() generic top-level keys, fields{}, validation, unknown keys, no_spend, derived claude_payday latest_session, countsTowardBudget, budgetPeriod=none, claude_config(), and refuses deleting slugs with data', async () => {
      const password = await bcrypt.hash('owner-pass', 4);
      const user = await prisma.user.create({
        data: {
          email: 'owner@example.com',
          password,
          settings: {
            create: {
              currency: 'USD',
              timezone: 'America/New_York',
              budgetPeriod: 'monthly',
              periodAnchors: [1],
              budgetTarget: 1000,
              floorDayLabel: 'Recovery day',
              defaultSpendWallet: 'Checking',
              onboardedAt: new Date(),
            },
          },
          categories: {
            create: [
              {
                slug: 'food',
                name: 'Food',
                kind: 'expense',
                sortOrder: 0,
                countsTowardBudget: true,
              },
              {
                slug: 'savings',
                name: 'Savings',
                kind: 'both',
                sortOrder: 1,
                countsTowardBudget: false,
              },
              {
                slug: 'other',
                name: 'Other',
                kind: 'both',
                sortOrder: 2,
                countsTowardBudget: true,
              },
            ],
          },
          areas: {
            create: [
              { slug: 'work', name: 'Work', sortOrder: 0 },
              { slug: 'health', name: 'Health', sortOrder: 1 },
            ],
          },
          checkinFields: {
            create: [
              {
                key: 'reading_pages',
                label: 'Reading pages',
                type: 'integer',
                min: 1,
                max: 366,
                sortOrder: 0,
              },
              {
                key: 'mood',
                label: 'Mood',
                type: 'rating',
                min: 1,
                max: 5,
                sortOrder: 1,
              },
              {
                key: 'run_km',
                label: 'Run distance',
                type: 'decimal',
                unit: 'km',
                min: 0,
                group: 'run',
                sortOrder: 2,
              },
              {
                key: 'run_seconds',
                label: 'Run time',
                type: 'duration',
                min: 0,
                group: 'run',
                sortOrder: 3,
              },
            ],
          },
          wallets: {
            create: [{ name: 'Checking', currency: 'USD' }],
          },
        },
        include: {
          categories: true,
          areas: true,
          checkinFields: true,
          wallets: true,
        },
      });

      // Wallet balances can't go below zero (database guard): fund Checking
      // with an old opening adjustment before the spends below.
      await prisma.transaction.create({
        data: {
          userId: user.id,
          type: 'income',
          amount: 100000,
          category: 'income',
          isAdjustment: true,
          date: new Date('2000-01-01T00:00:00.000Z'),
          note: 'Test opening balance',
          toWalletId: user.wallets[0].id,
        },
      });

      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .set('x-forwarded-for', nextTestIp())
        .send({ email: 'owner@example.com', password: 'owner-pass' })
        .expect(201);
      const token = (loginRes.body as { data: { token: string } }).data.token;

      // 1. claude_config() returns compact setup snapshot
      const cfg = await callSqlJson<{
        settings: Record<string, unknown>;
        categories: Array<{ slug: string; counts_toward_budget: boolean }>;
        areas: Array<{ slug: string }>;
        checkin_fields: Array<{ key: string; type: string }>;
        wallets: Array<{ name: string; currency: string }>;
      }>(`SELECT gridlife.claude_config() AS result`);

      expect(cfg.settings).toMatchObject({
        currency: 'USD',
        timezone: 'America/New_York',
        budget_period: 'monthly',
        period_anchors: [1],
        budget_target: 1000,
        floor_day_label: 'Recovery day',
      });
      expect(cfg.categories.map((c) => c.slug)).toEqual([
        'food',
        'savings',
        'other',
      ]);
      expect(cfg.areas.map((a) => a.slug)).toEqual(['work', 'health']);
      expect(cfg.checkin_fields.map((f) => f.key)).toEqual([
        'reading_pages',
        'mood',
        'run_km',
        'run_seconds',
      ]);

      // 2. checkin(): generic top-level keys + fields{} + no_spend + unknown keys
      const checkinRes = await callSqlJson<{
        checkin_saved: boolean;
        unmatched?: { fields?: string[] };
      }>(
        `SELECT gridlife.checkin($1::jsonb, '2026-06-10'::date) AS result`,
        JSON.stringify({
          reading_pages: 113,
          run_km: 5.5,
          fields: {
            mood: 4,
            run_seconds: '27:30',
            unknown_nested: 'ignored',
          },
          unknown_top: 999,
          no_spend: true,
          floor_day: true,
        }),
      );
      expect(checkinRes.checkin_saved).toBe(true);
      expect(checkinRes.unmatched?.fields).toEqual(
        expect.arrayContaining(['unknown_top', 'unknown_nested']),
      );

      // Verify values JSONB + noSpend stored cleanly
      const savedRow = await prisma.dailyCheckin.findUniqueOrThrow({
        where: {
          userId_date: { userId: user.id, date: parseDateKey('2026-06-10') },
        },
      });
      expect(savedRow.noSpend).toBe(true);
      expect(savedRow.values).toEqual({
        reading_pages: 113,
        run_km: 5.5,
        run_seconds: 1650,
        mood: 4,
      });

      // Unknown-only payload changes nothing
      const unknownOnlyRes = await callSqlJson<{
        checkin_saved?: boolean;
        unmatched?: { fields?: string[] };
      }>(
        `SELECT gridlife.checkin($1::jsonb, '2026-06-11'::date) AS result`,
        JSON.stringify({ nonexistent_field: 42 }),
      );
      expect(unknownOnlyRes.checkin_saved).toBeUndefined();
      expect(unknownOnlyRes.unmatched?.fields).toEqual(['nonexistent_field']);
      const untouchedRow = await prisma.dailyCheckin.findUnique({
        where: {
          userId_date: { userId: user.id, date: parseDateKey('2026-06-11') },
        },
      });
      expect(untouchedRow).toBeNull();

      // Type and min/max validation failures
      await expect(
        callSqlJson(
          `SELECT gridlife.checkin($1::jsonb, '2026-06-10'::date) AS result`,
          JSON.stringify({ reading_pages: 400 }),
        ),
      ).rejects.toThrow(/<= 366/);

      await expect(
        callSqlJson(
          `SELECT gridlife.checkin($1::jsonb, '2026-06-10'::date) AS result`,
          JSON.stringify({ fields: { mood: 6 } }),
        ),
      ).rejects.toThrow(/between 1 and 5/);

      await expect(
        callSqlJson(
          `SELECT gridlife.checkin($1::jsonb, '2026-06-10'::date) AS result`,
          JSON.stringify({ fields: { run_km: 'five' } }),
        ),
      ).rejects.toThrow(/expects a number/);

      // claude_today returns {values, floor_day, no_spend, spending_logged}
      const todayJune10 = await callSqlJson<{
        checkin: Record<string, unknown>;
        flex?: Record<string, unknown>;
      }>(`SELECT gridlife.claude_today('2026-06-10'::date) AS result`);
      expect(todayJune10.checkin).toEqual({
        values: {
          reading_pages: 113,
          run_km: 5.5,
          run_seconds: 1650,
          mood: 4,
        },
        floor_day: true,
        no_spend: true,
        spending_logged: true,
      });

      // claude_payday derives study.latest_session from finished StudySessionAttempt
      await callSqlJson(
        `SELECT gridlife.add_sessions('Database Internals', 'Indexing', $1::jsonb) AS result`,
        JSON.stringify([
          { title: 'Build B-tree page layout', kind: 'build', minutes: 60 },
        ]),
      );
      await callSqlJson(
        `SELECT gridlife.complete_session('Build B-tree page layout', 'Done', '2026-06-10'::date) AS result`,
      );
      const paydayJune15 = await callSqlJson<{
        study: { done: number; latest_session?: string };
      }>(`SELECT gridlife.claude_payday('2026-06-15'::date) AS result`);
      expect(paydayJune15.study).toMatchObject({
        done: 1,
        latest_session: 'Build B-tree page layout',
      });

      // 3. Category countsTowardBudget=false excluded from flex, and unknown category/area errors list valid slugs
      const spendRes = await callSqlJson<{
        flex: { period: string; spent: number; left: number };
      }>(
        `SELECT gridlife.log_spend($1::jsonb, '2026-06-12'::date) AS result`,
        JSON.stringify([
          { amount: 120, category: 'food', note: 'Groceries' },
          { amount: 500, category: 'savings', note: 'Emergency fund' },
        ]),
      );
      expect(spendRes.flex).toMatchObject({
        period: 'monthly',
        spent: 120,
        left: 880,
      });

      await expect(
        callSqlJson(
          `SELECT gridlife.log_spend($1::jsonb, '2026-06-12'::date) AS result`,
          JSON.stringify([{ amount: 25, category: 'yacht_fuel' }]),
        ),
      ).rejects.toThrow(
        /Unknown category "yacht_fuel"\. Valid categories: food, savings, other/,
      );

      await expect(
        callSqlJson(
          `SELECT gridlife.add_task('Test', '2026-06-15'::date, 'task', 'mars_colony') AS result`,
        ),
      ).rejects.toThrow(
        /Unknown area "mars_colony"\. Valid areas: work, health/,
      );

      await callSqlJson(
        `SELECT gridlife.add_task('Prepare slides', '2026-06-15'::date, 'task', 'work') AS result`,
      );

      // 4. Hard-deleting a category, area, or check-in field that has data is refused (400)
      const foodCat = user.categories.find((c) => c.slug === 'food')!;
      const workArea = user.areas.find((a) => a.slug === 'work')!;
      const moodField = user.checkinFields.find((f) => f.key === 'mood')!;

      await request(app.getHttpServer())
        .delete(`/categories/${foodCat.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/areas/${workArea.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/checkins/fields/${moodField.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      // 5. With budgetPeriod = 'none', omit the flex block everywhere
      await request(app.getHttpServer())
        .patch('/settings')
        .set('Authorization', `Bearer ${token}`)
        .send({ budgetPeriod: 'none' })
        .expect(200);

      const flexNone = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-06-12'::date) AS result`,
      );
      expect(flexNone).toBeNull();

      const todayNone = await callSqlJson<Record<string, unknown>>(
        `SELECT gridlife.claude_today('2026-06-12'::date) AS result`,
      );
      expect(todayNone.flex).toBeUndefined();
    });
  });
});
