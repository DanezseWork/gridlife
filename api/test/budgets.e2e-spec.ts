import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { addDaysToDateKey, todayDateKeyUtc } from '../src/common/date.utils';
import { DEFAULT_AREAS, DEFAULT_CATEGORIES } from '../src/common/defaults';
import { PrismaService } from '../src/prisma.service';

interface SqlResultRow {
  result: unknown;
}

describe('Budgets Data, REST API & SQL Assistant Interface (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let userId: string;
  let checkingWalletId: string;
  let ipCounter = 0;

  function nextTestIp(): string {
    ipCounter += 1;
    return `10.88.0.${ipCounter}`;
  }

  async function callSqlJson<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T> {
    const rows = await prisma.$queryRawUnsafe<SqlResultRow[]>(sql, ...params);
    return rows[0].result as T;
  }

  // Wallet balances can't go below zero (database guard), so tests that
  // spend from a fresh wallet fund it first with an old opening adjustment.
  async function fundWallet(walletId: string, amount = 100000) {
    await prisma.transaction.create({
      data: {
        userId,
        type: 'income',
        amount,
        category: 'income',
        isAdjustment: true,
        date: new Date('2000-01-01T00:00:00.000Z'),
        note: 'Test opening balance',
        toWalletId: walletId,
      },
    });
  }

  async function resetFixture() {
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
    await prisma.budget.deleteMany();
    await prisma.wallet.deleteMany();
    await prisma.habitDaySkip.deleteMany();
    await prisma.habitLog.deleteMany();
    await prisma.habit.deleteMany();
    await prisma.userSettings.deleteMany();
    await prisma.user.deleteMany();

    const password = await bcrypt.hash('test-password', 4);
    const user = await prisma.user.create({
      data: {
        email: 'owner@example.com',
        password,
        name: 'Test Owner',
        settings: {
          create: {
            currency: 'USD',
            timezone: 'UTC',
            budgetPeriod: 'monthly',
            periodAnchors: [1],
            budgetTarget: 1500,
            defaultSpendWallet: 'Checking',
            onboardedAt: new Date(),
          },
        },
        categories: {
          create: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
        },
        areas: {
          create: DEFAULT_AREAS.map((a) => ({ ...a })),
        },
        checkinFields: {
          create: [
            {
              key: 'mood',
              label: 'Mood',
              type: 'rating',
              min: 1,
              max: 5,
              sortOrder: 0,
            },
          ],
        },
        wallets: {
          create: [
            {
              name: 'Checking',
              currency: 'USD',
              color: '#00ffff',
              icon: 'wallet',
            },
          ],
        },
      },
      include: { wallets: true },
    });

    userId = user.id;
    checkingWalletId = user.wallets[0].id;

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-forwarded-for', nextTestIp())
      .send({ email: 'owner@example.com', password: 'test-password' })
      .expect(201);

    token = (loginRes.body as { data: { token: string } }).data.token;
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
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await resetFixture();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('1. Budgets CRUD, expense matching, budgetImpact warnings, cursor pagination, and archive/restore', () => {
    it('supports CRUD, category vs explicit budgetId matching, warning/over budgetImpact, cursor pagination, and soft-archive/restore', async () => {
      await fundWallet(checkingWalletId);
      const today = todayDateKeyUtc();
      const startOnce = addDaysToDateKey(today, -3);
      const endOnce = addDaysToDateKey(today, 4);

      // Validation: 'once' requires startDate <= endDate
      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Invalid Trip',
          amount: 500,
          period: 'once',
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Inverted Trip',
          amount: 500,
          period: 'once',
          startDate: endOnce,
          endDate: startOnce,
        })
        .expect(400);

      // Validation: income-only category rejected on budget
      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Bad Cat',
          amount: 200,
          period: 'monthly',
          categories: ['income'],
        })
        .expect(400);

      // Create monthly category budget ("Food", $300, ['food', 'groceries'])
      const foodRes = await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Food',
          amount: 300,
          period: 'monthly',
          categories: ['food', 'groceries'],
          color: '#fb923c',
          icon: 'utensils',
        })
        .expect(201);

      const foodBudget = (
        foodRes.body as {
          data: { id: string; name: string; amount: number; spent: number };
        }
      ).data;
      expect(foodBudget).toMatchObject({
        name: 'Food',
        amount: 300,
        spent: 0,
      });

      // Duplicate active name (case-insensitive) is rejected
      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'food',
          amount: 400,
          period: 'weekly',
        })
        .expect(400);

      // Create one-off budget ("Coast Trip", $500)
      const tripRes = await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Coast Trip',
          amount: 500,
          period: 'once',
          startDate: startOnce,
          endDate: endOnce,
          color: '#60a5fa',
          icon: 'plane',
        })
        .expect(201);

      const tripBudget = (tripRes.body as { data: { id: string } }).data;

      // 1) Automatic category match: $100 food -> Food spentAfter = 100 ('ok')
      const tx1Res = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 100,
          date: today,
          category: 'food',
          note: 'Groceries run 1',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      expect(
        (tx1Res.body as { data: { budgetImpact: unknown[] } }).data
          .budgetImpact,
      ).toEqual([
        {
          budgetId: foodBudget.id,
          name: 'Food',
          spentAfter: 100,
          amount: 300,
          status: 'ok',
        },
      ]);

      // 2) excludeFromFlex=true still counts toward category budget -> pushes Food to 250/300 (83.33% -> 'warning')
      const tx2Res = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 150,
          date: today,
          category: 'groceries',
          excludeFromFlex: true,
          note: 'Hosting dinner party',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      expect(
        (tx2Res.body as { data: { budgetImpact: unknown[] } }).data
          .budgetImpact,
      ).toEqual([
        {
          budgetId: foodBudget.id,
          name: 'Food',
          spentAfter: 250,
          amount: 300,
          status: 'warning',
        },
      ]);

      // 3) Push Food over 100%: +$70 -> 320/300 ('over')
      const tx3Res = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 70,
          date: today,
          category: 'food',
          note: 'Bistro dinner',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      expect(
        (tx3Res.body as { data: { budgetImpact: unknown[] } }).data
          .budgetImpact,
      ).toEqual([
        {
          budgetId: foodBudget.id,
          name: 'Food',
          spentAfter: 320,
          amount: 300,
          status: 'over',
        },
      ]);

      // 4) Explicit budgetId overrides category match: 'food' expense assigned to Coast Trip
      //    lands ONLY in Coast Trip (Food stays at 320)
      const tx4Res = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 85,
          date: today,
          category: 'food',
          budgetId: tripBudget.id,
          note: 'Beachfront lunch',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      expect(
        (tx4Res.body as { data: { budgetImpact: unknown[] } }).data
          .budgetImpact,
      ).toEqual([
        {
          budgetId: tripBudget.id,
          name: 'Coast Trip',
          spentAfter: 85,
          amount: 500,
          status: 'ok',
        },
      ]);

      // 5) Adjustment expense is excluded from both flex and budgets
      const adjRes = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 999,
          date: today,
          category: 'food',
          isAdjustment: true,
          note: 'Reconciliation',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      expect(
        (adjRes.body as { data: { budgetImpact: unknown[] } }).data
          .budgetImpact,
      ).toEqual([]);

      // 6) Add a 4th Food expense with explicit budgetId = foodBudget.id (no double counting!)
      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 15,
          date: today,
          category: 'food',
          budgetId: foodBudget.id,
          note: 'Coffee beans',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      // GET /budgets reflects Food = 335 (over), Coast Trip = 85 (ok), flex = 100 + 70 + 85 + 15 = 270 (excludes tx2 150 & adj 999)
      const listRes = await request(app.getHttpServer())
        .get('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const overview = (
        listRes.body as {
          data: {
            flex: { target: number; spent: number; left: number };
            budgets: Array<{
              id: string;
              name: string;
              spent: number;
              left: number;
              status: string;
              recentTransactions: Array<{ id: string }>;
            }>;
          };
        }
      ).data;

      expect(overview.flex).toMatchObject({
        target: 1500,
        spent: 270,
        left: 1230,
      });

      const foodSummary = overview.budgets.find((b) => b.id === foodBudget.id)!;
      expect(foodSummary).toMatchObject({
        name: 'Food',
        spent: 335,
        left: -35,
        status: 'over',
      });
      expect(foodSummary.recentTransactions).toHaveLength(3);

      // Cursor pagination: GET /budgets/:id/transactions?limit=2 paginates all 4 Food transactions
      const page1Res = await request(app.getHttpServer())
        .get(`/budgets/${foodBudget.id}/transactions?limit=2`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const page1 = (
        page1Res.body as {
          data: { items: Array<{ id: string }>; nextCursor: string | null };
        }
      ).data;
      expect(page1.items).toHaveLength(2);
      expect(page1.nextCursor).toBeTruthy();

      const page2Res = await request(app.getHttpServer())
        .get(
          `/budgets/${foodBudget.id}/transactions?limit=2&cursor=${page1.nextCursor}`,
        )
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const page2 = (
        page2Res.body as {
          data: { items: Array<{ id: string }>; nextCursor: string | null };
        }
      ).data;
      expect(page2.items).toHaveLength(2);
      expect(page2.nextCursor).toBeNull();
      const allPagedIds = new Set([
        ...page1.items.map((i) => i.id),
        ...page2.items.map((i) => i.id),
      ]);
      expect(allPagedIds.size).toBe(4);

      // Archive Coast Trip via DELETE /budgets/:id (soft archive, not hard delete)
      const archiveRes = await request(app.getHttpServer())
        .delete(`/budgets/${tripBudget.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(
        (archiveRes.body as { data: { archivedAt: string | null } }).data
          .archivedAt,
      ).toBeTruthy();

      // Archived budget cannot be assigned on new transactions
      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Timezone-Offset', '0')
        .send({
          type: 'expense',
          amount: 20,
          date: today,
          category: 'transport',
          budgetId: tripBudget.id,
          fromWalletId: checkingWalletId,
        })
        .expect(400);

      // Creating a new budget with the same name while archived is allowed
      const dupTripRes = await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Coast Trip',
          amount: 800,
          period: 'once',
          startDate: startOnce,
          endDate: endOnce,
        })
        .expect(201);
      const dupTripId = (dupTripRes.body as { data: { id: string } }).data.id;

      // Restoring original while active name collides is blocked (400)
      await request(app.getHttpServer())
        .post(`/budgets/${tripBudget.id}/restore`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      // Archive the duplicate, then restore original -> historical $85 spend is intact
      await request(app.getHttpServer())
        .patch(`/budgets/${dupTripId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ archived: true })
        .expect(200);

      const restoredRes = await request(app.getHttpServer())
        .post(`/budgets/${tripBudget.id}/restore`)
        .set('Authorization', `Bearer ${token}`)
        .expect(201);
      expect(
        (
          restoredRes.body as {
            data: { archivedAt: null; spent: number };
          }
        ).data,
      ).toMatchObject({
        archivedAt: null,
        spent: 85,
      });

      // Avoid unused userId lint warning
      expect(userId).toBeTruthy();
    });
  });

  describe('2. SQL Interface: claude_budgets, claude_config, log_spend, and checkin budget support', () => {
    it('evaluates claude_budgets sorted by pct desc, supports case-insensitive budget & unmatched in log_spend/checkin, and omits budgets key when none hit', async () => {
      await fundWallet(checkingWalletId);
      const today = todayDateKeyUtc();

      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Dining Out',
          amount: 200,
          period: 'monthly',
          categories: ['food'],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Festival Weekend',
          amount: 400,
          period: 'once',
          startDate: addDaysToDateKey(today, -1),
          endDate: addDaysToDateKey(today, 3),
        })
        .expect(201);

      // claude_config includes additive budgets key
      const cfg = await callSqlJson<{
        budgets: Array<{
          name: string;
          amount: number;
          period: string;
          categories: string[];
        }>;
      }>(`SELECT gridlife.claude_config() AS result`);

      expect(cfg.budgets).toEqual([
        {
          name: 'Dining Out',
          amount: 200,
          period: 'monthly',
          categories: ['food'],
        },
        {
          name: 'Festival Weekend',
          amount: 400,
          period: 'once',
          categories: [],
        },
      ]);

      // 1) log_spend with category not in any budget -> 'budgets' key is omitted completely
      const noHitRes = await callSqlJson<Record<string, unknown>>(
        `SELECT gridlife.log_spend($1::jsonb, $2::date) AS result`,
        JSON.stringify([{ amount: 25, category: 'transport', note: 'Taxi' }]),
        today,
      );
      expect(noHitRes).not.toHaveProperty('budgets');
      expect(noHitRes).not.toHaveProperty('unmatched');

      // 2) log_spend hitting category budget + case-insensitive explicit budget + unknown budget
      const hitRes = await callSqlJson<{
        logged: number;
        total: number;
        budgets: Array<{ name: string; left: number; status: string }>;
        unmatched: string[];
      }>(
        `SELECT gridlife.log_spend($1::jsonb, $2::date) AS result`,
        JSON.stringify([
          { amount: 170, category: 'food', note: 'Sushi dinner' },
          {
            amount: 120,
            category: 'food',
            budget: 'festival weekend',
            note: 'Festival food pass',
          },
          {
            amount: 15,
            category: 'transport',
            budget: 'Nonexistent Trip',
            note: 'Bus',
          },
        ]),
        today,
      );

      expect(hitRes.logged).toBe(3);
      expect(hitRes.total).toBe(305);
      expect(hitRes.unmatched).toEqual(['Nonexistent Trip']);
      // Dining Out: 170/200 (85% -> warning, left 30); Festival Weekend: 120/400 (30% -> ok, left 280)
      expect(hitRes.budgets).toEqual([
        { name: 'Dining Out', left: 30, status: 'warning' },
        { name: 'Festival Weekend', left: 280, status: 'ok' },
      ]);

      // 3) checkin passes spend items (including budget & unmatched) through
      const checkinRes = await callSqlJson<{
        checkin_saved: boolean;
        spend: { logged: number; total: number };
        budgets: Array<{ name: string; left: number; status: string }>;
        unmatched: { budgets: string[] };
      }>(
        `SELECT gridlife.checkin($1::jsonb, $2::date) AS result`,
        JSON.stringify({
          mood: 5,
          spend: [
            {
              amount: 40,
              category: 'food',
              note: 'Late-night ramen',
            },
            {
              amount: 10,
              category: 'other',
              budget: 'Mystery Pot',
            },
          ],
        }),
        today,
      );

      expect(checkinRes.checkin_saved).toBe(true);
      expect(checkinRes.spend).toEqual({ logged: 2, total: 50 });
      expect(checkinRes.budgets).toEqual([
        { name: 'Dining Out', left: -10, status: 'over' },
      ]);
      expect(checkinRes.unmatched).toEqual({ budgets: ['Mystery Pot'] });

      // 4) claude_budgets returns active budgets sorted by pct desc (Dining Out 105% > Festival Weekend 30%)
      const claudeBudgets = await callSqlJson<
        Array<{
          name: string;
          amount: number;
          spent: number;
          left: number;
          pct: number;
          status: string;
          window: { start: string; end: string };
          per_day_left: number;
        }>
      >(`SELECT gridlife.claude_budgets($1::date) AS result`, today);

      expect(claudeBudgets).toHaveLength(2);
      expect(claudeBudgets[0]).toMatchObject({
        name: 'Dining Out',
        amount: 200,
        spent: 210,
        left: -10,
        pct: 105,
        status: 'over',
        per_day_left: 0,
      });
      expect(claudeBudgets[1]).toMatchObject({
        name: 'Festival Weekend',
        amount: 400,
        spent: 120,
        left: 280,
        pct: 30,
        status: 'ok',
      });
    });
  });

  describe('3. Seeded data parity with claude_flex, < 1 KB token budget, and unchanged existing SQL outputs', () => {
    it('matches GET /budgets flex against gridlife.claude_flex(), keeps seeded claude_budgets() < 600 bytes (< 1 KB), and preserves existing SQL read shapes', async () => {
      await prisma.user.deleteMany();

      const apiRoot = path.resolve(__dirname, '..');
      const tsxBin = path.resolve(apiRoot, 'node_modules/.bin/tsx');
      execFileSync(tsxBin, ['prisma/seed.ts'], {
        cwd: apiRoot,
        env: process.env,
        stdio: 'pipe',
      });

      const demoLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .set('x-forwarded-for', nextTestIp())
        .send({ email: 'demo@example.com', password: 'password123' })
        .expect(201);
      const demoToken = (demoLoginRes.body as { data: { token: string } }).data
        .token;

      // Compare GET /budgets flex with gridlife.claude_flex() on the seeded dataset
      const apiRes = await request(app.getHttpServer())
        .get('/budgets')
        .set('Authorization', `Bearer ${demoToken}`)
        .expect(200);

      const apiOverview = (
        apiRes.body as {
          data: {
            today: string;
            flex: {
              period: string;
              window: { start: string; end: string };
              target: number;
              spent: number;
              left: number;
              daysLeft: number;
              perDayLeft: number;
            };
            budgets: Array<{
              name: string;
              amount: number;
              spent: number;
              left: number;
            }>;
          };
        }
      ).data;

      const sqlFlex = await callSqlJson<{
        period: string;
        start: string;
        end: string;
        target: number;
        spent: number;
        left: number;
        days_left: number;
        per_day_left: number;
      }>(`SELECT gridlife.claude_flex($1::date) AS result`, apiOverview.today);

      expect(apiOverview.flex).toEqual({
        period: sqlFlex.period,
        window: { start: sqlFlex.start, end: sqlFlex.end },
        target: sqlFlex.target,
        spent: sqlFlex.spent,
        left: sqlFlex.left,
        daysLeft: sqlFlex.days_left,
        perDayLeft: sqlFlex.per_day_left,
      });

      // Seeded claude_budgets() stays compact (< 1 KB and < 600 bytes) with zero UUIDs and zero nulls
      const sqlBudgets = await callSqlJson<
        Array<{
          name: string;
          amount: number;
          spent: number;
          left: number;
          pct: number;
          status: string;
          window: { start: string; end: string };
          per_day_left: number;
        }>
      >(
        `SELECT gridlife.claude_budgets($1::date) AS result`,
        apiOverview.today,
      );

      expect(sqlBudgets).toHaveLength(2);
      const serialized = JSON.stringify(sqlBudgets);
      const byteSize = Buffer.byteLength(serialized, 'utf8');
      expect(byteSize).toBeLessThan(1024);
      expect(byteSize).toBeLessThan(600);
      expect(serialized).not.toMatch(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      expect(serialized).not.toContain(':null');

      // Parity between REST budgets and SQL claude_budgets on seeded data
      for (const sb of sqlBudgets) {
        const ab = apiOverview.budgets.find((b) => b.name === sb.name);
        expect(ab).toBeDefined();
        expect(ab).toMatchObject({
          name: sb.name,
          amount: sb.amount,
          spent: sb.spent,
          left: sb.left,
        });
      }

      // Existing read functions keep their exact output shapes (unchanged)
      const [todayRes, flexDefaultRes, paydayRes, studyRes] = await Promise.all(
        [
          callSqlJson<Record<string, unknown>>(
            `SELECT gridlife.claude_today() AS result`,
          ),
          callSqlJson<Record<string, unknown>>(
            `SELECT gridlife.claude_flex() AS result`,
          ),
          callSqlJson<Record<string, unknown>>(
            `SELECT gridlife.claude_payday() AS result`,
          ),
          callSqlJson<Record<string, unknown>>(
            `SELECT gridlife.claude_study() AS result`,
          ),
        ],
      );

      expect(Object.keys(flexDefaultRes).sort()).toEqual([
        'days_left',
        'end',
        'left',
        'per_day_left',
        'period',
        'prev',
        'spent',
        'start',
        'target',
      ]);
      expect(todayRes).not.toHaveProperty('budgets');
      expect(paydayRes).not.toHaveProperty('budgets');
      expect(studyRes).not.toHaveProperty('budgets');
    });
  });
});
