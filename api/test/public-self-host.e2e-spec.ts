import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { computeBudgetPeriodBounds } from '../src/common/budget-period.utils';
import { parseDateKey, todayDateKey } from '../src/common/date.utils';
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

describe('Public Self-Hostable Expand Step (e2e & SQL)', () => {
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

  describe('2. Migration backfill (_backfill_expand_data) on legacy fixture DB', () => {
    it('preserves legacy check-in values, used custom categories/areas, "no spend" notes, spendingLogged, UserSettings budget fields, and links single "Anki" habit to decks', async () => {
      const password = await bcrypt.hash('legacy-pass', 4);
      const today = todayDateKey();
      const dayNoSpend = '2026-05-10';
      const dayWithTx = '2026-05-11';
      const dayUnlogged = '2026-05-12';

      // Create legacy-shaped user with 0 categories, 0 areas, 0 checkinFields, onboardedAt = null
      const user = await prisma.user.create({
        data: {
          email: 'legacy@example.com',
          password,
          settings: {
            create: {
              currency: 'EUR',
              timezone: 'Europe/Berlin',
              paydays: [10, 'last'],
              flexTargetPerHalf: 4200,
              onboardedAt: null,
            },
          },
          wallets: {
            create: [{ name: 'Main', currency: 'EUR' }],
          },
        },
        include: { wallets: true },
      });

      const walletId = user.wallets[0].id;

      // Custom category slug on transaction + custom area slug on task
      await prisma.transaction.create({
        data: {
          userId: user.id,
          type: 'expense',
          category: 'coffee_roaster',
          amount: 14.5,
          date: parseDateKey(dayWithTx),
          fromWalletId: walletId,
        },
      });

      await prisma.task.create({
        data: {
          userId: user.id,
          title: 'Upgrade home server',
          date: parseDateKey(today),
          area: 'homelab',
        },
      });

      // Legacy DailyCheckin rows: notice phoneOut is false on all rows -> phone_out CheckinField should NOT be created!
      await prisma.dailyCheckin.createMany({
        data: [
          {
            userId: user.id,
            date: parseDateKey(dayNoSpend),
            bibleRecapDay: 130,
            runKm: 6.25,
            runSeconds: 1875,
            studySession: 'Joins 2',
            floorDay: true,
            phoneOut: false,
            notes: 'Rested well, NO SPEND today',
          },
          {
            userId: user.id,
            date: parseDateKey(dayWithTx),
            bibleRecapDay: 131,
            floorDay: false,
            phoneOut: false,
            notes: 'Grabbed beans',
          },
          {
            userId: user.id,
            date: parseDateKey(dayUnlogged),
            bibleRecapDay: 132,
            floorDay: false,
            phoneOut: false,
            notes: 'Forgot wallet',
          },
        ],
      });

      // Single habit named "Anki" (mixed case) + unlinked Deck
      const ankiHabit = await prisma.habit.create({
        data: {
          userId: user.id,
          name: 'Anki',
          frequency: 'daily',
        },
      });
      const deck = await prisma.deck.create({
        data: {
          userId: user.id,
          title: 'Core Deck',
          completionHabitId: null,
        },
      });

      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .set('x-forwarded-for', nextTestIp())
        .send({ email: 'legacy@example.com', password: 'legacy-pass' })
        .expect(201);
      const token = (loginRes.body as { data: { token: string } }).data.token;

      // Measure spendingLogged BEFORE backfill across all 3 dates
      const beforeSpendStatuses = await Promise.all(
        [dayNoSpend, dayWithTx, dayUnlogged].map(async (d) => {
          const r = await request(app.getHttpServer())
            .get(`/checkins?date=${d}`)
            .set('Authorization', `Bearer ${token}`)
            .expect(200);
          return (r.body as { data: { spendingLogged: boolean } }).data
            .spendingLogged;
        }),
      );
      expect(beforeSpendStatuses).toEqual([true, true, false]);

      // Run the exact SQL migration backfill function
      await prisma.$executeRawUnsafe(`SELECT gridlife._backfill_expand_data()`);

      // 1. Categories: 14 defaults + 'coffee_roaster'
      const categories = await prisma.category.findMany({
        where: { userId: user.id },
      });
      const catSlugs = categories.map((c) => c.slug);
      for (const def of DEFAULT_CATEGORIES) {
        expect(catSlugs).toContain(def.slug);
      }
      expect(catSlugs).toContain('coffee_roaster');

      // 2. Areas: 6 defaults + 'homelab'
      const areas = await prisma.area.findMany({
        where: { userId: user.id },
      });
      const areaSlugs = areas.map((a) => a.slug);
      for (const def of DEFAULT_AREAS) {
        expect(areaSlugs).toContain(def.slug);
      }
      expect(areaSlugs).toContain('homelab');

      // 3. CheckinFields: created ONLY for columns with non-null/true data (no phone_out!)
      const fields = await prisma.checkinField.findMany({
        where: { userId: user.id },
        orderBy: { sortOrder: 'asc' },
      });
      expect(fields.map((f) => f.key)).toEqual([
        'bible_recap_day',
        'study_session',
        'run_km',
        'run_seconds',
      ]);
      expect(fields.find((f) => f.key === 'run_km')).toMatchObject({
        type: 'decimal',
        unit: 'km',
        group: 'run',
      });
      expect(fields.find((f) => f.key === 'run_seconds')).toMatchObject({
        type: 'duration',
        group: 'run',
      });

      // 4. DailyCheckin values + noSpend preserved & spendingLogged matches before/after
      const migratedDay1 = await prisma.dailyCheckin.findUniqueOrThrow({
        where: {
          userId_date: { userId: user.id, date: parseDateKey(dayNoSpend) },
        },
      });
      expect(migratedDay1.noSpend).toBe(true);
      expect(migratedDay1.values).toEqual({
        bible_recap_day: 130,
        run_km: 6.25,
        run_seconds: 1875,
        study_session: 'Joins 2',
      });

      const afterSpendStatuses = await Promise.all(
        [dayNoSpend, dayWithTx, dayUnlogged].map(async (d) => {
          const r = await request(app.getHttpServer())
            .get(`/checkins?date=${d}`)
            .set('Authorization', `Bearer ${token}`)
            .expect(200);
          return (r.body as { data: { spendingLogged: boolean } }).data
            .spendingLogged;
        }),
      );
      expect(afterSpendStatuses).toEqual(beforeSpendStatuses);

      // 5. UserSettings migrated to semi_monthly + [10, 'last'] + 4200 + onboardedAt
      const settings = await prisma.userSettings.findUniqueOrThrow({
        where: { userId: user.id },
      });
      expect(settings.currency).toBe('EUR');
      expect(settings.budgetPeriod).toBe('semi_monthly');
      expect(settings.periodAnchors).toEqual([10, 'last']);
      expect(settings.budgetTarget?.toString()).toBe('4200');
      expect(settings.onboardedAt).not.toBeNull();
      // Legacy columns kept untouched until contract PR
      expect(settings.paydays).toEqual([10, 'last']);
      expect(settings.flexTargetPerHalf?.toString()).toBe('4200');

      // 6. Deck linked to the single "Anki" habit
      const migratedDeck = await prisma.deck.findUniqueOrThrow({
        where: { id: deck.id },
      });
      expect(migratedDeck.completionHabitId).toBe(ankiHabit.id);
    });
  });

  describe('3. SQL _budget_period_bounds, claude_flex, checkin(), claude_config(), and safe-delete guards', () => {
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

    it('supports checkin() legacy top-level keys, fields{}, validation, unknown keys, no_spend, countsTowardBudget, budgetPeriod=none, claude_config(), and refuses deleting slugs with data', async () => {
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
                key: 'bible_recap_day',
                label: 'Bible Recap day',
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
        include: { categories: true, areas: true, checkinFields: true },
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
        'bible_recap_day',
        'mood',
        'run_km',
        'run_seconds',
      ]);

      // 2. checkin(): legacy top-level keys + fields{} + no_spend + unknown keys
      const checkinRes = await callSqlJson<{
        checkin_saved: boolean;
        unmatched?: { fields?: string[] };
      }>(
        `SELECT gridlife.checkin($1::jsonb, '2026-06-10'::date) AS result`,
        JSON.stringify({
          bible_recap_day: 113,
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

      // Verify dual-write to legacy columns + values JSONB
      const savedRow = await prisma.dailyCheckin.findUniqueOrThrow({
        where: {
          userId_date: { userId: user.id, date: parseDateKey('2026-06-10') },
        },
      });
      expect(savedRow.bibleRecapDay).toBe(113);
      expect(savedRow.runKm?.toString()).toBe('5.5');
      expect(savedRow.runSeconds).toBe(1650);
      expect(savedRow.noSpend).toBe(true);
      expect(savedRow.values).toEqual({
        bible_recap_day: 113,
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
          JSON.stringify({ bible_recap_day: 400 }),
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

      // claude_today returns new checkin shape {values, floor_day, no_spend, spending_logged}
      const todayJune10 = await callSqlJson<{
        checkin: Record<string, unknown>;
        flex?: Record<string, unknown>;
      }>(`SELECT gridlife.claude_today('2026-06-10'::date) AS result`);
      expect(todayJune10.checkin).toEqual({
        values: {
          bible_recap_day: 113,
          run_km: 5.5,
          run_seconds: 1650,
          mood: 4,
        },
        floor_day: true,
        no_spend: true,
        spending_logged: true,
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
