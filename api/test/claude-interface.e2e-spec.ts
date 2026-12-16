import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  todayDateKey,
  addDaysToDateKey,
  parseDateKey,
} from '../src/common/date.utils';
import { DEFAULT_AREAS, DEFAULT_CATEGORIES } from '../src/common/defaults';
import { PrismaService } from '../src/prisma.service';

interface FlexJson {
  start: string;
  end: string;
  target?: number;
  spent: number;
  left?: number;
  days_left: number;
  per_day_left?: number;
  prev: {
    start: string;
    end: string;
    spent: number;
    target?: number;
  };
}

interface CheckinResultJson {
  date: string;
  checkin_saved?: boolean;
  habits_done?: string[];
  tasks_done?: Array<{ id8: string; title: string }>;
  spend?: { logged: number; total: number };
  unmatched?: {
    habits?: Array<{ query: string; reason: string; matches?: string[] }>;
    tasks?: Array<{
      query: string;
      reason: string;
      matches?: Array<{ id8: string; title: string; due: string }>;
    }>;
  };
  flex: FlexJson;
}

interface PaydayResultJson {
  date: string;
  prev_flex: FlexJson['prev'];
  study: { done: number; target?: number; latest_session?: string };
  overdue_tasks: Array<Record<string, unknown>>;
  upcoming_bills: {
    items: Array<Record<string, unknown>>;
    total: number;
  };
  wallets: Array<{ name: string; currency: string; balance: number }>;
  savings_floor?: number;
  month_spend_by_category?: Record<string, number>;
  next_month_bills_total?: number;
}

interface SqlResultRow {
  result: unknown;
}

describe('Gridlife Data Model & Claude SQL Interface (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let userId: string;
  let cashWalletId: string;
  let bankWalletId: string;
  let loginIpCounter = 0;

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

  async function resetSingleTestUser(timezone = 'UTC') {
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

    const password = await bcrypt.hash('test-password', 4);
    const user = await prisma.user.create({
      data: {
        email: 'test@example.com',
        password,
        name: 'Test Owner',
        settings: {
          create: {
            currency: 'USD',
            timezone,
            budgetPeriod: 'semi_monthly',
            periodAnchors: [15, 'last'],
            budgetTarget: 5000,
            savingsFloor: 20000,
            studySessionsPerWeek: 3,
            defaultSpendWallet: 'Cash',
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
              key: 'reading_pages',
              label: 'Reading pages',
              type: 'integer',
              min: 0,
              max: 1000,
              sortOrder: 0,
            },
            {
              key: 'run_km',
              label: 'Run distance',
              type: 'decimal',
              unit: 'km',
              min: 0,
              group: 'run',
              sortOrder: 1,
            },
            {
              key: 'run_seconds',
              label: 'Run time',
              type: 'duration',
              min: 0,
              group: 'run',
              sortOrder: 2,
            },
          ],
        },
        wallets: {
          create: [
            { name: 'Cash', currency: 'USD', color: '#00ffff', icon: 'wallet' },
            {
              name: 'Bank',
              currency: 'USD',
              color: '#34d399',
              icon: 'landmark',
            },
          ],
        },
      },
      include: { wallets: true },
    });

    userId = user.id;
    cashWalletId = user.wallets.find((w) => w.name === 'Cash')!.id;
    bankWalletId = user.wallets.find((w) => w.name === 'Bank')!.id;

    loginIpCounter += 1;
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-forwarded-for', `10.10.0.${loginIpCounter}`)
      .send({ email: 'test@example.com', password: 'test-password' })
      .expect(201);

    const loginBody = loginRes.body as { data: { token: string } };
    token = loginBody.data.token;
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
    await resetSingleTestUser();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Half-month flex window across paydays and 28, 30, 31-day month ends', () => {
    it('computes current and previous windows on each side of paydays for 28, 30, and 31-day months', async () => {
      // 31-day month (Jan 2026): day before month-end payday vs on month-end payday
      const jan30 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-01-30'::date) AS result`,
      );
      expect(jan30).toMatchObject({
        start: '2026-01-15',
        end: '2026-01-30',
        days_left: 1,
        prev: { start: '2025-12-31', end: '2026-01-14' },
      });

      const jan31 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-01-31'::date) AS result`,
      );
      expect(jan31).toMatchObject({
        start: '2026-01-31',
        end: '2026-02-14',
        days_left: 15,
        prev: { start: '2026-01-15', end: '2026-01-30' },
      });

      // 28-day month (Feb 2026): either side of the 15th and at Feb 28 month end
      const feb14 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-02-14'::date) AS result`,
      );
      expect(feb14).toMatchObject({
        start: '2026-01-31',
        end: '2026-02-14',
        days_left: 1,
        prev: { start: '2026-01-15', end: '2026-01-30' },
      });

      const feb15 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-02-15'::date) AS result`,
      );
      expect(feb15).toMatchObject({
        start: '2026-02-15',
        end: '2026-02-27',
        days_left: 13,
        prev: { start: '2026-01-31', end: '2026-02-14' },
      });

      const feb27 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-02-27'::date) AS result`,
      );
      expect(feb27).toMatchObject({
        start: '2026-02-15',
        end: '2026-02-27',
        days_left: 1,
      });

      const feb28 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-02-28'::date) AS result`,
      );
      expect(feb28).toMatchObject({
        start: '2026-02-28',
        end: '2026-03-14',
        days_left: 15,
        prev: { start: '2026-02-15', end: '2026-02-27' },
      });

      const mar01 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-03-01'::date) AS result`,
      );
      expect(mar01).toMatchObject({
        start: '2026-02-28',
        end: '2026-03-14',
        days_left: 14,
        prev: { start: '2026-02-15', end: '2026-02-27' },
      });

      // 30-day month (Apr 2026): Apr 29 vs Apr 30 month-end payday
      const apr29 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-04-29'::date) AS result`,
      );
      expect(apr29).toMatchObject({
        start: '2026-04-15',
        end: '2026-04-29',
        days_left: 1,
      });

      const apr30 = await callSqlJson(
        `SELECT gridlife.claude_flex('2026-04-30'::date) AS result`,
      );
      expect(apr30).toMatchObject({
        start: '2026-04-30',
        end: '2026-05-14',
        days_left: 15,
        prev: { start: '2026-04-15', end: '2026-04-29' },
      });
    });
  });

  describe('Flex exclusions, zero-amount expenses, and wallet errors', () => {
    it('excludes planned bills and excludeFromFlex expenses from flex spending', async () => {
      await fundWallet(cashWalletId);
      await fundWallet(bankWalletId);
      // 1. Regular flex expense (400) + excludeFromFlex expense (1500) + zero expense (0)
      const spendRes = await callSqlJson(
        `SELECT gridlife.log_spend($1::jsonb, '2026-06-16'::date) AS result`,
        JSON.stringify([
          { amount: 400, note: 'Groceries', category: 'food' },
          {
            amount: 1500,
            note: 'Equipment from savings',
            category: 'personal',
            wallet: 'bank',
            exclude_flex: true,
          },
          { amount: 0, note: 'Covered coffee', category: 'gifts' },
        ]),
      );

      expect(spendRes).toMatchObject({
        date: '2026-06-16',
        logged: 3,
        total: 1900,
        flex: {
          start: '2026-06-15',
          end: '2026-06-29',
          target: 5000,
          spent: 400,
          left: 4600,
        },
      });

      // 2. Materialized planned bill on 2026-06-18 (must NEVER count against flex)
      const plan = await prisma.plannedTransaction.create({
        data: {
          userId,
          type: 'expense',
          amount: 2200,
          note: 'Utility bill',
          fromWalletId: bankWalletId,
          kind: 'recurring',
          frequency: 'monthly',
          scheduleDays: { monthly: [18] },
          startDate: parseDateKey('2026-06-01'),
          active: true,
        },
      });
      const billTx = await prisma.transaction.create({
        data: {
          userId,
          type: 'expense',
          amount: 2200,
          category: 'bills',
          note: 'Utility bill',
          fromWalletId: bankWalletId,
          date: parseDateKey('2026-06-18'),
        },
      });
      await prisma.plannedOccurrence.create({
        data: {
          plannedTransactionId: plan.id,
          dueDate: parseDateKey('2026-06-18'),
          transactionId: billTx.id,
        },
      });

      const flexAfterBill = await callSqlJson<FlexJson>(
        `SELECT gridlife.claude_flex('2026-06-18'::date) AS result`,
      );
      expect(flexAfterBill.spent).toBe(400);
      expect(flexAfterBill.left).toBe(4600);
    });

    it('raises an error listing valid wallet names when log_spend receives an unknown wallet', async () => {
      await expect(
        callSqlJson(
          `SELECT gridlife.log_spend($1::jsonb, '2026-06-16'::date) AS result`,
          JSON.stringify([{ amount: 120, note: 'Bus', wallet: 'Vault' }]),
        ),
      ).rejects.toThrow(/Unknown wallet "Vault"\. Valid wallets: Bank, Cash/);
    });

    it('allows amount 0 only for immediate expenses on POST /transactions', async () => {
      const today = todayDateKey();

      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'expense',
          amount: 0,
          date: today,
          category: 'food',
          note: 'Hosted meal',
          fromWalletId: cashWalletId,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'income',
          amount: 0,
          date: today,
          toWalletId: cashWalletId,
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'transfer',
          amount: 0,
          date: today,
          fromWalletId: cashWalletId,
          toWalletId: bankWalletId,
        })
        .expect(400);
    });
  });

  describe('Evening checkin, task matching, payday review, and API endpoints', () => {
    it('leaves ambiguous task matches untouched in gridlife.checkin while completing unique matches and habits', async () => {
      await fundWallet(cashWalletId);
      await fundWallet(bankWalletId);
      await prisma.habit.createMany({
        data: [
          {
            userId,
            name: 'Study block',
            targetCount: 1,
            frequency: 'daily',
            sortOrder: 0,
          },
          {
            userId,
            name: 'Flashcards',
            targetCount: 3,
            frequency: 'daily',
            sortOrder: 1,
          },
        ],
      });

      const taskA = await prisma.task.create({
        data: {
          userId,
          title: 'Review monthly budget',
          date: parseDateKey('2026-06-16'),
          status: 'todo',
          kind: 'task',
          area: 'money',
        },
      });
      const taskB = await prisma.task.create({
        data: {
          userId,
          title: 'Review quarterly budget',
          date: parseDateKey('2026-06-15'),
          status: 'doing',
          kind: 'decision',
          area: 'money',
        },
      });
      const taskUnique = await prisma.task.create({
        data: {
          userId,
          title: 'Book dental checkup',
          date: parseDateKey('2026-06-16'),
          status: 'todo',
          kind: 'task',
          area: 'personal',
        },
      });

      const res = await callSqlJson<CheckinResultJson>(
        `SELECT gridlife.checkin($1::jsonb, '2026-06-16'::date) AS result`,
        JSON.stringify({
          reading_pages: 42,
          run_km: 5,
          run_seconds: 1560,
          floor_day: true,
          habits: ['stud', 'flash'],
          done: ['budget', 'dental'],
          spend: [{ amount: 85, note: 'Snack', category: 'food' }],
        }),
      );

      expect(res.checkin_saved).toBe(true);
      expect(res.habits_done).toEqual(['Study block', 'Flashcards']);
      expect(res.tasks_done).toEqual([
        { id8: taskUnique.id.slice(0, 8), title: 'Book dental checkup' },
      ]);
      expect(res.spend).toEqual({ logged: 1, total: 85 });
      const unmatchedTasks = res.unmatched?.tasks ?? [];
      expect(unmatchedTasks).toHaveLength(1);
      expect(unmatchedTasks[0]).toMatchObject({
        query: 'budget',
        reason: 'ambiguous',
      });
      expect(unmatchedTasks[0]?.matches).toHaveLength(2);
      expect(unmatchedTasks[0]?.matches?.[0]?.id8).toHaveLength(8);

      // Verify ambiguous tasks were NOT modified in DB
      const [afterA, afterB, afterUnique] = await Promise.all([
        prisma.task.findUniqueOrThrow({ where: { id: taskA.id } }),
        prisma.task.findUniqueOrThrow({ where: { id: taskB.id } }),
        prisma.task.findUniqueOrThrow({ where: { id: taskUnique.id } }),
      ]);
      expect(afterA.status).toBe('todo');
      expect(afterA.completedAt).toBeNull();
      expect(afterB.status).toBe('doing');
      expect(afterB.completedAt).toBeNull();
      expect(afterUnique.status).toBe('done');
      expect(afterUnique.completedAt).not.toBeNull();

      // Resolving by id8 via set_task now uniquely drops taskA with a reason
      const dropRes = await callSqlJson(
        `SELECT gridlife.set_task($1, 'dropped', NULL, 'Merged into quarterly review') AS result`,
        taskA.id.slice(0, 8),
      );
      expect(dropRes.task).toMatchObject({
        id8: taskA.id.slice(0, 8),
        status: 'dropped',
        details: 'Merged into quarterly review',
      });

      // claude_today hides dropped tasks and exposes 8-char IDs only
      const todaySummary = await callSqlJson(
        `SELECT gridlife.claude_today('2026-06-16'::date) AS result`,
      );
      expect(todaySummary.tasks).toEqual([
        {
          id8: taskB.id.slice(0, 8),
          title: 'Review quarterly budget',
          due: '2026-06-15',
          status: 'doing',
          kind: 'decision',
          area: 'money',
          overdue: true,
        },
      ]);
      expect(todaySummary.checkin).toMatchObject({
        values: {
          reading_pages: 42,
          run_km: 5,
          run_seconds: 1560,
        },
        floor_day: true,
        no_spend: false,
        spending_logged: true,
      });
    });

    it('includes month-end category totals and next-month planned bills in claude_payday on the last day of a month', async () => {
      await callSqlJson(
        `SELECT gridlife.log_income(10000, 'bank', 'Opening deposit', '2026-06-01'::date) AS result`,
      );
      await callSqlJson(
        `SELECT gridlife.log_transfer(2000, 'bank', 'cash', 'ATM withdrawal', '2026-06-02'::date) AS result`,
      );
      await callSqlJson(
        `SELECT gridlife.log_spend($1::jsonb, '2026-06-20'::date) AS result`,
        JSON.stringify([
          { amount: 250, note: 'Lunch', category: 'food' },
          { amount: 150, note: 'Train', category: 'transport' },
        ]),
      );

      await prisma.plannedTransaction.create({
        data: {
          userId,
          type: 'expense',
          amount: 1200,
          note: 'Internet plan',
          fromWalletId: bankWalletId,
          kind: 'recurring',
          frequency: 'monthly',
          scheduleDays: { monthly: [5, 20] },
          startDate: parseDateKey('2026-06-01'),
          active: true,
        },
      });

      const midMonth = await callSqlJson<PaydayResultJson>(
        `SELECT gridlife.claude_payday('2026-06-15'::date) AS result`,
      );
      expect(midMonth.month_spend_by_category).toBeUndefined();
      expect(midMonth.next_month_bills_total).toBeUndefined();

      const monthEnd = await callSqlJson<PaydayResultJson>(
        `SELECT gridlife.claude_payday('2026-06-30'::date) AS result`,
      );
      expect(monthEnd.month_spend_by_category).toEqual({
        food: 250,
        transport: 150,
      });
      // Next month (July) has occurrences on July 5 and July 20 -> 2400
      expect(monthEnd.next_month_bills_total).toBe(2400);
      // Next 14 days from June 30 (June 30..July 14) includes July 5 -> 1200
      expect(monthEnd.upcoming_bills.total).toBe(1200);
      expect(monthEnd.wallets).toEqual([
        { name: 'Cash', currency: 'USD', balance: 1600 },
        { name: 'Bank', currency: 'USD', balance: 8000 },
      ]);

      // add_task + single-user guard check
      const added = await callSqlJson<{
        task: { id8: string; kind: string; area: string };
      }>(
        `SELECT gridlife.add_task('Confirm team schedule', '2026-07-02'::date, 'waiting', 'work', 'Reply expected') AS result`,
      );
      expect(added.task.id8).toHaveLength(8);
      expect(added.task.kind).toBe('waiting');
      expect(added.task.area).toBe('work');

      await prisma.user.create({
        data: { email: 'extra@example.com', password: 'x' },
      });
      await expect(
        callSqlJson(
          `SELECT gridlife.claude_today('2026-06-30'::date) AS result`,
        ),
      ).rejects.toThrow(/Expected exactly 1 user/);
    });

    it('supports actionable overdue tasks and daily check-in via the REST API', async () => {
      const today = todayDateKey();
      const fiveDaysAgo = addDaysToDateKey(today, -5);

      const oldTask = await prisma.task.create({
        data: {
          userId,
          title: 'Follow up pending form',
          date: parseDateKey(fiveDaysAgo),
          status: 'todo',
          kind: 'waiting',
          area: 'work',
        },
      });
      const oldTaskToDrop = await prisma.task.create({
        data: {
          userId,
          title: 'Compare old vendor quote',
          date: parseDateKey(fiveDaysAgo),
          status: 'todo',
          kind: 'decision',
          area: 'money',
        },
      });

      const overdueRes = await request(app.getHttpServer())
        .get('/tasks/overdue')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const overdueBody = overdueRes.body as { data: Array<{ id: string }> };
      expect(overdueBody.data.map((t) => t.id)).toEqual([
        oldTask.id,
        oldTaskToDrop.id,
      ]);

      // Move 5-day-old overdue task to today
      await request(app.getHttpServer())
        .post(`/tasks/${oldTask.id}/transfer-to-today`)
        .set('Authorization', `Bearer ${token}`)
        .expect(201);

      // Drop 5-day-old overdue task with a one-line reason
      const dropApiRes = await request(app.getHttpServer())
        .patch(`/tasks/${oldTaskToDrop.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'dropped', dropReason: 'Vendor discontinued plan' })
        .expect(200);
      const dropApiBody = dropApiRes.body as {
        data: { status: string; details: string };
      };
      expect(dropApiBody.data).toMatchObject({
        status: 'dropped',
        details: 'Vendor discontinued plan',
      });

      // Overdue list is now empty
      const overdueAfter = await request(app.getHttpServer())
        .get('/tasks/overdue')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect((overdueAfter.body as { data: unknown[] }).data).toEqual([]);

      // Check-in derives spendingLogged strictly from transactions or noSpend (never from "no spend" notes)
      const notesOnlyRes = await request(app.getHttpServer())
        .put(`/checkins/${today}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          values: {
            reading_pages: 15,
          },
          floorDay: false,
          noSpend: false,
          notes: 'Quiet evening, no spend today',
        })
        .expect(200);
      expect(
        (notesOnlyRes.body as { data: { spendingLogged: boolean } }).data
          .spendingLogged,
      ).toBe(false);

      const sqlNotesOnly = await callSqlJson<{
        checkin: { spending_logged: boolean };
      }>(`SELECT gridlife.claude_today($1::date) AS result`, today);
      expect(sqlNotesOnly.checkin.spending_logged).toBe(false);

      const checkinRes = await request(app.getHttpServer())
        .put(`/checkins/${today}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          values: {
            reading_pages: 30,
            run_km: 4.5,
            run_seconds: 1350,
          },
          floorDay: false,
          noSpend: true,
          notes: 'Quiet evening',
        })
        .expect(200);
      expect(
        (checkinRes.body as { data: { spendingLogged: boolean } }).data
          .spendingLogged,
      ).toBe(true);
    });
  });
});
