import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  addDaysToDateKey,
  formatDateKeyUtc,
  parseDateKey,
  todayDateKey,
} from '../src/common/date.utils';
import { DEFAULT_AREAS, DEFAULT_CATEGORIES } from '../src/common/defaults';
import { PrismaService } from '../src/prisma.service';

interface SqlResultRow {
  result: unknown;
}

describe('Income Sources, Expected Income, Editable Transactions & Cash-Flow (e2e & SQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let userId: string;
  let checkingWalletId: string;
  let savingsWalletId: string;
  let eurWalletId: string;
  let ipCounter = 0;

  function nextTestIp(): string {
    ipCounter += 1;
    return `10.45.0.${ipCounter}`;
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
          create: [
            ...DEFAULT_CATEGORIES.map((c) => ({ ...c })),
            {
              slug: 'paycheck',
              name: 'Paycheck',
              kind: 'income',
              color: '#10b981',
              icon: 'briefcase',
              sortOrder: 14,
              countsTowardBudget: false,
            },
            {
              slug: 'freelance',
              name: 'Side Projects',
              kind: 'income',
              color: '#14b8a6',
              icon: 'sparkles',
              sortOrder: 15,
              countsTowardBudget: false,
            },
          ],
        },
        areas: {
          create: DEFAULT_AREAS.map((a) => ({ ...a })),
        },
        wallets: {
          create: [
            {
              name: 'Checking',
              currency: 'USD',
              color: '#00ffff',
              icon: 'wallet',
            },
            {
              name: 'Savings',
              currency: 'USD',
              color: '#34d399',
              icon: 'piggy-bank',
            },
            {
              name: 'EUR Travel',
              currency: 'EUR',
              color: '#60a5fa',
              icon: 'circle-dollar-sign',
            },
          ],
        },
      },
      include: { wallets: true },
    });

    userId = user.id;
    checkingWalletId = user.wallets.find((w) => w.name === 'Checking')!.id;
    savingsWalletId = user.wallets.find((w) => w.name === 'Savings')!.id;
    eurWalletId = user.wallets.find((w) => w.name === 'EUR Travel')!.id;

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

  describe('1. Expected income receive, skip, edit, and delete unlinking flows', () => {
    it('keeps autoPost=false income unmaterialized until received or skipped, handles idempotent receive, edits transactions, and unlinks properly on delete', async () => {
      const today = todayDateKey();
      const threeDaysAgo = addDaysToDateKey(today, -3);
      const twoDaysAgo = addDaysToDateKey(today, -2);
      const yesterday = addDaysToDateKey(today, -1);

      // Reject expense-only category on an income PlannedTransaction
      await request(app.getHttpServer())
        .post('/planned-transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'income',
          category: 'food',
          autoPost: false,
          amount: 2400,
          note: 'Invalid category rule',
          toWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'monthly',
          monthlyDays: [15],
          startDate: threeDaysAgo,
        })
        .expect(400);

      // Create an autoPost=false recurring paycheck rule whose startDate = threeDaysAgo
      // with weekly day matching threeDaysAgo so threeDaysAgo is past-due ('late')
      const pastDow = parseDateKey(threeDaysAgo).getUTCDay();
      const createRuleRes = await request(app.getHttpServer())
        .post('/planned-transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'income',
          category: 'paycheck',
          autoPost: false,
          amount: 2400,
          note: 'Bi-weekly paycheck',
          toWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'weekly',
          weeklyDays: [pastDow],
          startDate: threeDaysAgo,
        })
        .expect(201);

      const ruleId = (createRuleRes.body as { data: { id: string } }).data.id;

      // Hard-deleting a category referenced by a PlannedTransaction is blocked (400)
      const paycheckCat = await prisma.category.findFirstOrThrow({
        where: { userId, slug: 'paycheck' },
      });
      await request(app.getHttpServer())
        .delete(`/categories/${paycheckCat.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      // Reading transactions does NOT auto-materialize autoPost=false rules
      const txBeforeRes = await request(app.getHttpServer())
        .get('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect((txBeforeRes.body as { data: unknown[] }).data).toHaveLength(0);

      // Queue reports the past-due occurrence as 'late'
      const queueBeforeRes = await request(app.getHttpServer())
        .get('/planned-transactions/queue')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const queueBefore = (
        queueBeforeRes.body as {
          data: Array<{
            plannedTransactionId: string;
            dueDate: string;
            occurrenceStatus: string | null;
            autoPost: boolean;
            category: string | null;
          }>;
        }
      ).data;
      expect(queueBefore).toHaveLength(1);
      expect(queueBefore[0]).toMatchObject({
        plannedTransactionId: ruleId,
        dueDate: threeDaysAgo,
        occurrenceStatus: 'late',
        autoPost: false,
        category: 'paycheck',
      });

      // Confirm receipt on yesterday with an edited amount (2450)
      const receiveRes1 = await request(app.getHttpServer())
        .post(
          `/planned-transactions/${ruleId}/occurrences/${threeDaysAgo}/receive`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({
          amount: 2450,
          date: yesterday,
          walletId: checkingWalletId,
        })
        .expect(201);

      const received1 = (
        receiveRes1.body as {
          data: {
            idempotent: boolean;
            transaction: { id: string; amount: string; category: string };
          };
        }
      ).data;
      expect(received1.idempotent).toBe(false);
      expect(received1.transaction).toMatchObject({
        amount: '2450',
        category: 'paycheck',
      });

      // Calling receive again for the same occurrence is idempotent (no duplicate tx)
      const receiveRes2 = await request(app.getHttpServer())
        .post(
          `/planned-transactions/${ruleId}/occurrences/${threeDaysAgo}/receive`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({ amount: 9999 })
        .expect(201);
      const received2 = (
        receiveRes2.body as {
          data: { idempotent: boolean; transaction: { id: string } };
        }
      ).data;
      expect(received2.idempotent).toBe(true);
      expect(received2.transaction.id).toBe(received1.transaction.id);

      const allTxAfterReceive = await prisma.transaction.findMany({
        where: { userId },
      });
      expect(allTxAfterReceive).toHaveLength(1);

      // Edit the received transaction via PATCH /transactions/:id
      const patchRes = await request(app.getHttpServer())
        .patch(`/transactions/${received1.transaction.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          amount: 2500,
          date: today,
          category: 'freelance',
          note: 'Paycheck + bonus',
          toWalletId: savingsWalletId,
        })
        .expect(200);
      expect(
        (patchRes.body as { data: Record<string, unknown> }).data,
      ).toMatchObject({
        id: received1.transaction.id,
        amount: '2500',
        category: 'freelance',
        note: 'Paycheck + bonus',
        toWalletId: savingsWalletId,
      });

      // Wallet balances stay computed on read (Checking = 0, Savings = 2500)
      const walletsAfterPatch = await request(app.getHttpServer())
        .get('/wallets')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const walletMap = new Map(
        (
          walletsAfterPatch.body as {
            data: Array<{ id: string; balance: string }>;
          }
        ).data.map((w) => [w.id, w.balance]),
      );
      expect(walletMap.get(checkingWalletId)).toBe('0');
      expect(walletMap.get(savingsWalletId)).toBe('2500');

      // Delete the linked transaction -> unlinks PlannedOccurrence so threeDaysAgo becomes 'late' again!
      await request(app.getHttpServer())
        .delete(`/transactions/${received1.transaction.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const queueAfterDelete = (
        (
          await request(app.getHttpServer())
            .get('/planned-transactions/queue')
            .set('Authorization', `Bearer ${token}`)
            .expect(200)
        ).body as {
          data: Array<{ dueDate: string; occurrenceStatus: string | null }>;
        }
      ).data;
      expect(queueAfterDelete[0]).toMatchObject({
        dueDate: threeDaysAgo,
        occurrenceStatus: 'late',
      });

      // Skip threeDaysAgo -> stops showing as late and advances queue to next week's 'expected' occurrence
      await request(app.getHttpServer())
        .post(
          `/planned-transactions/${ruleId}/occurrences/${threeDaysAgo}/skip`,
        )
        .set('Authorization', `Bearer ${token}`)
        .expect(201);

      const nextExpectedDate = addDaysToDateKey(threeDaysAgo, 7);
      const queueAfterSkip = (
        (
          await request(app.getHttpServer())
            .get('/planned-transactions/queue')
            .set('Authorization', `Bearer ${token}`)
            .expect(200)
        ).body as {
          data: Array<{ dueDate: string; occurrenceStatus: string | null }>;
        }
      ).data;
      expect(queueAfterSkip[0]).toMatchObject({
        dueDate: nextExpectedDate,
        occurrenceStatus: 'expected',
      });

      await fundWallet(checkingWalletId);

      // Verify autoPost=true bill deletion keeps PlannedOccurrence with transactionId=null so it is NOT re-posted
      const billDow = parseDateKey(twoDaysAgo).getUTCDay();
      const billRuleRes = await request(app.getHttpServer())
        .post('/planned-transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'expense',
          category: 'housing',
          autoPost: true,
          amount: 1200,
          note: 'Rent',
          fromWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'weekly',
          weeklyDays: [billDow],
          startDate: twoDaysAgo,
        })
        .expect(201);
      const billRuleId = (billRuleRes.body as { data: { id: string } }).data.id;

      const materializedBillTx = await prisma.transaction.findFirstOrThrow({
        where: { userId, note: 'Rent' },
      });

      await request(app.getHttpServer())
        .delete(`/transactions/${materializedBillTx.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Re-reading GET /transactions runs materializeDue, which must NOT re-post twoDaysAgo!
      const txAfterBillDelete = (
        (
          await request(app.getHttpServer())
            .get('/transactions')
            .set('Authorization', `Bearer ${token}`)
            .expect(200)
        ).body as { data: unknown[] }
      ).data;
      // Only the test opening balance remains; Rent was not re-posted.
      expect(
        (txAfterBillDelete as Array<{ note: string | null }>).filter(
          (t) => t.note === 'Rent',
        ),
      ).toHaveLength(0);

      const keptOccurrence = await prisma.plannedOccurrence.findFirstOrThrow({
        where: { plannedTransactionId: billRuleId },
      });
      expect(keptOccurrence.transactionId).toBeNull();
    });
  });

  describe('2. Auto-link parity (REST POST /transactions ↔ SQL gridlife.log_income)', () => {
    it('has exactly one gridlife.log_income overload, supports 2-5 args, and auto-links ±7-day expected occurrences identically across REST and SQL', async () => {
      // Verify single overload in pg_proc for log_income and _resolve_category
      const overloadRows = await prisma.$queryRawUnsafe<
        Array<{ proname: string; cnt: number }>
      >(`
        SELECT p.proname, COUNT(*)::int AS cnt
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'gridlife'
          AND p.proname IN ('log_income', '_resolve_category')
        GROUP BY p.proname
        ORDER BY p.proname ASC
      `);
      expect(overloadRows).toEqual([
        { proname: '_resolve_category', cnt: 1 },
        { proname: 'log_income', cnt: 1 },
      ]);

      // Create a weekly Friday autoPost=false paycheck rule on Checking:
      // Fridays in June 2026: 2026-06-05, 2026-06-12, 2026-06-19, 2026-06-26
      await prisma.plannedTransaction.create({
        data: {
          userId,
          type: 'income',
          category: 'paycheck',
          autoPost: false,
          amount: 2400,
          note: 'Friday paycheck',
          toWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'weekly',
          scheduleDays: { weekly: [5] },
          startDate: parseDateKey('2026-06-05'),
          active: true,
        },
      });

      // 1) 2-arg, 3-arg, and 4-arg calls to gridlife.log_income work and default category='income'
      //    (does NOT link 'paycheck' rule because category differs)
      const res2Arg = await callSqlJson<{
        category: string;
        received?: unknown;
      }>(`SELECT gridlife.log_income(100, 'Checking') AS result`);
      expect(res2Arg.category).toBe('income');
      expect(res2Arg.received).toBeUndefined();

      const res3Arg = await callSqlJson<{ category: string }>(
        `SELECT gridlife.log_income(50, 'Checking', 'Refund') AS result`,
      );
      expect(res3Arg.category).toBe('income');

      const res4Arg = await callSqlJson<{ category: string; date: string }>(
        `SELECT gridlife.log_income(75, 'Checking', 'Rebate', '2026-06-06'::date) AS result`,
      );
      expect(res4Arg).toMatchObject({ date: '2026-06-06', category: 'income' });

      // Expense-only category rejected by log_income
      await expect(
        callSqlJson(
          `SELECT gridlife.log_income(100, 'Checking', 'Bad cat', '2026-06-06'::date, 'food') AS result`,
        ),
      ).rejects.toThrow(/Unknown category "food"/);

      // 2) SQL 5-arg call on Monday 2026-06-15 (+3d from Jun 12, -4d from Jun 19 -> both within ±7d!)
      //    Must link to the EARLIEST unreceived occurrence: 2026-06-12!
      const sqlLink1 = await callSqlJson<{
        category: string;
        received?: { note: string; due: string };
      }>(
        `SELECT gridlife.log_income(2400, 'Checking', 'Delayed payday', '2026-06-15'::date, 'paycheck') AS result`,
      );
      expect(sqlLink1).toMatchObject({
        category: 'paycheck',
        received: {
          note: 'Friday paycheck',
          due: '2026-06-12',
        },
      });

      // 3) REST POST /transactions on 2026-06-15 with same category & wallet -> Jun 12 is already linked,
      //    so it links the NEXT earliest within ±7d: 2026-06-19 (never links Jun 12 twice!)
      const restLinkRes = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'income',
          amount: 2400,
          date: '2026-06-15',
          category: 'paycheck',
          note: 'Early next payday',
          toWalletId: checkingWalletId,
        })
        .expect(201);
      expect(
        (
          restLinkRes.body as {
            data: { linkedOccurrence?: { dueDate: string; note: string } };
          }
        ).data.linkedOccurrence,
      ).toMatchObject({
        dueDate: '2026-06-19',
        note: 'Friday paycheck',
      });

      // 4) Out of ±7d window: 2026-05-28 is -8d before 2026-06-05 -> does NOT link
      const outOfWindowSql = await callSqlJson<{ received?: unknown }>(
        `SELECT gridlife.log_income(2400, 'Checking', 'May pay', '2026-05-28'::date, 'paycheck') AS result`,
      );
      expect(outOfWindowSql.received).toBeUndefined();

      // Boundary +7d: 2026-06-05 + 7d = 2026-06-12 -> DOES link 2026-06-05!
      const boundarySql = await callSqlJson<{
        received?: { due: string };
      }>(
        `SELECT gridlife.log_income(2400, 'Checking', 'Late Jun 5 pay', '2026-06-12'::date, 'paycheck') AS result`,
      );
      expect(boundarySql.received?.due).toBe('2026-06-05');
    });
  });

  describe('3. Adjustments, GET /finance/summary, Projection everyday toggle, and SQL claude_cashflow / claude_config', () => {
    it('excludes adjustments from summary & flex, matches GET /finance/summary with gridlife.claude_cashflow, and applies includeEveryday on projections', async () => {
      // Create a wallet with opening balance (+5000) and adjust Checking to +3000 via POST /wallets/:id/adjust-balance
      await request(app.getHttpServer())
        .post('/wallets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Reserve',
          currency: 'USD',
          initialAmount: 5000,
        })
        .expect(201);

      const adjustRes = await request(app.getHttpServer())
        .post(`/wallets/${checkingWalletId}/adjust-balance`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          targetBalance: 3000,
          note: 'Reconcile statement',
          date: '2026-06-01',
        })
        .expect(201);
      expect(
        (
          adjustRes.body as {
            data: {
              wallet: { balance: string };
              transaction: { isAdjustment: boolean };
            };
          }
        ).data,
      ).toMatchObject({
        wallet: { balance: '3000' },
        transaction: { isAdjustment: true },
      });

      // Downward balance adjustment (-200 expense adjustment) must NOT count toward flex or spent!
      await request(app.getHttpServer())
        .post(`/wallets/${checkingWalletId}/adjust-balance`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          targetBalance: 2800,
          note: 'Balance downward fix',
          date: '2026-06-02',
        })
        .expect(201);

      // Real transactions in June 2026:
      // - Received paycheck: +2400
      // - Received freelance: +600
      // - EUR income: +500 EUR (separate currency, never mixed into USD)
      // - Everyday food spend: -180
      await callSqlJson(
        `SELECT gridlife.log_income(2400, 'Checking', 'Mid-month pay', '2026-06-15'::date, 'paycheck') AS result`,
      );
      await callSqlJson(
        `SELECT gridlife.log_income(600, 'Checking', 'Design sprint', '2026-06-16'::date, 'freelance') AS result`,
      );
      await callSqlJson(
        `SELECT gridlife.log_income(500, 'EUR Travel', 'EU client', '2026-06-16'::date, 'freelance') AS result`,
      );
      await callSqlJson(
        `SELECT gridlife.log_spend($1::jsonb, '2026-06-17'::date) AS result`,
        JSON.stringify([{ amount: 180, category: 'food', note: 'Groceries' }]),
      );

      // Active recurring rules:
      // - Expected income rule (autoPost=false): $2400 on 15th & 28th starting Jun 20 -> Jun 28 is still expected this month; normalized monthly = 4800
      // - Planned bill rule (autoPost=true): $1200 on 5th starting Jun 1 -> materialized on Jun 5 as planned expense; normalized monthly = 1200
      await prisma.plannedTransaction.create({
        data: {
          userId,
          type: 'income',
          category: 'paycheck',
          autoPost: false,
          amount: 2400,
          note: 'Semi-monthly paycheck',
          toWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'monthly',
          scheduleDays: { monthly: [15, 28] },
          startDate: parseDateKey('2026-06-20'),
          active: true,
        },
      });

      const rentRule = await prisma.plannedTransaction.create({
        data: {
          userId,
          type: 'expense',
          category: 'housing',
          autoPost: true,
          amount: 1200,
          note: 'Apartment rent',
          fromWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'monthly',
          scheduleDays: { monthly: [5] },
          startDate: parseDateKey(addDaysToDateKey(todayDateKey(), 20)),
          active: true,
        },
      });
      const rentTx = await prisma.transaction.create({
        data: {
          userId,
          type: 'expense',
          category: 'housing',
          amount: 1200,
          date: parseDateKey('2026-06-05'),
          note: 'Apartment rent',
          fromWalletId: checkingWalletId,
        },
      });
      await prisma.plannedOccurrence.create({
        data: {
          plannedTransactionId: rentRule.id,
          dueDate: parseDateKey('2026-06-05'),
          transactionId: rentTx.id,
        },
      });

      // Flex spending in June only counts the 180 everyday food expense (excludes -200 adjustment and -1200 planned rent)
      const flexJune = await callSqlJson<{ spent: number; left: number }>(
        `SELECT gridlife.claude_flex('2026-06-20'::date) AS result`,
      );
      expect(flexJune.spent).toBe(180);
      expect(flexJune.left).toBe(1320);

      // Compare GET /finance/summary?month=2026-06 with gridlife.claude_cashflow('2026-06-20')
      const summaryRes = await request(app.getHttpServer())
        .get('/finance/summary?month=2026-06')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const apiSummary = (
        summaryRes.body as {
          data: {
            month: string;
            currency: string;
            balance: number;
            received: {
              total: number;
              bySource: Array<{ slug: string; amount: number }>;
            };
            expected: { total: number };
            spent: { planned: number; everyday: number; total: number };
            netThisMonth: number;
            perMonth: {
              income: number;
              bills: number;
              discretionary: number;
              net: number;
              savingsRate: number;
            };
            projected: { m3: number; m6: number; m12: number };
            otherCurrencies: Array<{
              currency: string;
              balance: number;
              received: { total: number };
            }>;
          };
        }
      ).data;

      const sqlCashflow = await callSqlJson<{
        month: string;
        currency: string;
        balance: number;
        mtd: {
          received: number;
          by_source: Record<string, number>;
          expected: number;
          spent: { planned: number; everyday: number; total: number };
          net: number;
        };
        per_month: {
          income: number;
          bills: number;
          discretionary: number;
          net: number;
          savings_rate: number;
        };
        projected: { m3: number; m6: number; m12: number };
        other_currencies: Record<string, { balance: number; received: number }>;
      }>(`SELECT gridlife.claude_cashflow('2026-06-20'::date) AS result`);

      // USD balance = Reserve (5000) + Checking (2800 + 2400 + 600 - 180 - 1200 = 4420) = 9420
      expect(apiSummary.balance).toBe(9420);
      expect(apiSummary.received.total).toBe(3000);
      expect(apiSummary.expected.total).toBe(2400); // Jun 28 paycheck
      expect(apiSummary.spent).toEqual({
        planned: 1200,
        everyday: 180,
        total: 1380,
      });
      expect(apiSummary.netThisMonth).toBe(1620);
      expect(apiSummary.perMonth).toEqual({
        income: 4800,
        bills: 1200,
        discretionary: 1500,
        net: 2100,
        savingsRate: 0.44,
      });
      expect(apiSummary.projected).toEqual({
        m3: 9420 + 3 * 2100,
        m6: 9420 + 6 * 2100,
        m12: 9420 + 12 * 2100,
      });
      expect(apiSummary.otherCurrencies).toHaveLength(1);
      expect(apiSummary.otherCurrencies[0]).toMatchObject({
        currency: 'EUR',
        balance: 500,
        received: { total: 500 },
      });

      // Exact parity between API summary and SQL claude_cashflow
      expect(sqlCashflow).toEqual({
        month: '2026-06',
        currency: 'USD',
        balance: apiSummary.balance,
        mtd: {
          received: apiSummary.received.total,
          by_source: { paycheck: 2400, freelance: 600 },
          expected: apiSummary.expected.total,
          spent: apiSummary.spent,
          net: apiSummary.netThisMonth,
        },
        per_month: {
          income: apiSummary.perMonth.income,
          bills: apiSummary.perMonth.bills,
          discretionary: apiSummary.perMonth.discretionary,
          net: apiSummary.perMonth.net,
          savings_rate: apiSummary.perMonth.savingsRate,
        },
        projected: apiSummary.projected,
        other_currencies: {
          EUR: { balance: 500, received: 500 },
        },
      });

      // Projection endpoint includes assumptions and toggles includeEveryday
      const projOnRes = await request(app.getHttpServer())
        .get('/planned-transactions/projection?unit=month&count=1')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const projOn = (
        projOnRes.body as {
          data: {
            points: Array<{ totals: Record<string, number> }>;
            assumptions: {
              incomePerMonth: number;
              billsPerMonth: number;
              everydayPerMonth: number;
              netPerMonth: number;
            };
          };
        }
      ).data;

      const projOffRes = await request(app.getHttpServer())
        .get(
          '/planned-transactions/projection?unit=month&count=1&includeEveryday=false',
        )
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const projOff = (
        projOffRes.body as {
          data: {
            points: Array<{ totals: Record<string, number> }>;
            assumptions: { everydayPerMonth: number; netPerMonth: number };
          };
        }
      ).data;

      expect(projOn.assumptions).toMatchObject({
        incomePerMonth: 4800,
        billsPerMonth: 1200,
        everydayPerMonth: 1500,
        netPerMonth: 2100,
      });
      expect(projOff.assumptions).toMatchObject({
        everydayPerMonth: 0,
        netPerMonth: 3600,
      });
      expect(projOn.points.at(-1)!.totals.USD).toBeLessThan(
        projOff.points.at(-1)!.totals.USD,
      );

      // claude_config() includes additive income_sources and expected_income while keeping all existing keys
      const cfg = await callSqlJson<{
        settings: Record<string, unknown>;
        categories: unknown[];
        income_sources: Array<{ slug: string; name: string }>;
        expected_income: Array<{
          note: string;
          category: string;
          amount: number;
          schedule: string;
          wallet: string;
          auto_post: boolean;
        }>;
        areas: unknown[];
        wallets: unknown[];
      }>(`SELECT gridlife.claude_config() AS result`);

      expect(cfg.income_sources).toEqual(
        expect.arrayContaining([
          { slug: 'income', name: 'Income' },
          { slug: 'paycheck', name: 'Paycheck' },
          { slug: 'freelance', name: 'Side Projects' },
        ]),
      );
      expect(cfg.expected_income).toEqual([
        {
          note: 'Semi-monthly paycheck',
          category: 'paycheck',
          amount: 2400,
          schedule: 'monthly 15, 28',
          wallet: 'Checking',
          auto_post: false,
        },
      ]);

      // Avoid unused variable lint on eurWalletId check
      expect(eurWalletId).toBeDefined();
    });

    it('keeps seeded gridlife.claude_cashflow() output compact (< 1 KB) and preserves existing SQL read shapes', async () => {
      // Clear owner@example.com from beforeEach so seed.ts produces the single demo@example.com owner
      await prisma.user.deleteMany();

      // Run actual prisma/seed.ts against the local test database
      const apiRoot = path.resolve(__dirname, '..');
      const tsxBin = path.resolve(apiRoot, 'node_modules/.bin/tsx');
      execFileSync(tsxBin, ['prisma/seed.ts'], {
        cwd: apiRoot,
        env: process.env,
        stdio: 'pipe',
      });

      const cashflow = await callSqlJson<Record<string, unknown>>(
        `SELECT gridlife.claude_cashflow() AS result`,
      );
      const serialized = JSON.stringify(cashflow);
      const byteSize = Buffer.byteLength(serialized, 'utf8');

      // Assert token-budget invariants: no UUIDs, under 1 KB (and well under ~600 bytes)
      expect(byteSize).toBeLessThan(1024);
      expect(byteSize).toBeLessThan(600);
      expect(serialized).not.toMatch(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );

      // Existing read functions keep their exact top-level shapes without unexpected keys
      const [todayRes, flexRes, paydayRes, studyRes] = await Promise.all([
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
      ]);

      expect(Object.keys(flexRes).sort()).toEqual([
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
      expect(Object.keys(todayRes)).toEqual(
        expect.arrayContaining(['date', 'habits', 'tasks', 'tx', 'flex']),
      );
      expect(Object.keys(paydayRes)).toEqual(
        expect.arrayContaining([
          'date',
          'prev_flex',
          'study',
          'overdue_tasks',
          'upcoming_bills',
          'wallets',
        ]),
      );
      expect(Object.keys(studyRes)).toEqual(
        expect.arrayContaining([
          'date',
          'streak',
          'level',
          'xp',
          'cards_due',
          'new_left',
          'plans',
        ]),
      );
    });
  });

  describe('5. Wallet balances never go below zero', () => {
    it('rejects REST and SQL spends, transfers and income deletes that would overdraw a wallet, and leaves an unfunded auto-post unposted', async () => {
      const today = todayDateKey();
      const yesterday = addDaysToDateKey(today, -1);
      await fundWallet(checkingWalletId, 100);

      const incomeRes = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'income',
          amount: 50,
          date: today,
          toWalletId: checkingWalletId,
        })
        .expect(201);
      const incomeId = (incomeRes.body as { data: { id: string } }).data.id;

      // 150 available: a 200 spend is refused with a readable 400.
      const overRes = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'expense',
          amount: 200,
          date: today,
          category: 'food',
          fromWalletId: checkingWalletId,
        })
        .expect(400);
      expect((overRes.body as { message: string }).message).toBe(
        'Not enough in Checking. This would leave it at -50.00.',
      );

      // Spending exactly to zero is fine.
      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'expense',
          amount: 150,
          date: today,
          category: 'food',
          fromWalletId: checkingWalletId,
        })
        .expect(201);

      // Transfers out of an empty wallet are refused too.
      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'transfer',
          amount: 1,
          date: today,
          fromWalletId: checkingWalletId,
          toWalletId: savingsWalletId,
        })
        .expect(400);

      // Deleting income that was already spent would overdraw the wallet.
      await request(app.getHttpServer())
        .delete(`/transactions/${incomeId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      // The assistant SQL path hits the same guard.
      await expect(
        prisma.$queryRawUnsafe(
          `SELECT gridlife.log_spend($1::jsonb, $2::date) AS result`,
          JSON.stringify([{ amount: 5, category: 'food', wallet: 'checking' }]),
          today,
        ),
      ).rejects.toThrow(/GRIDLIFE_WALLET_NEGATIVE/);

      // An auto-post bill the wallet can't cover stays unposted and does not
      // break reads; it posts on a later read once the wallet is funded.
      const billDow = parseDateKey(yesterday).getUTCDay();
      await request(app.getHttpServer())
        .post('/planned-transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'expense',
          autoPost: true,
          amount: 30,
          note: 'Phone load',
          fromWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'weekly',
          weeklyDays: [billDow],
          startDate: yesterday,
        })
        .expect(201);
      await request(app.getHttpServer())
        .get('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(
        await prisma.transaction.count({ where: { note: 'Phone load' } }),
      ).toBe(0);

      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'income',
          amount: 30,
          date: today,
          toWalletId: checkingWalletId,
        })
        .expect(201);
      await request(app.getHttpServer())
        .get('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(
        await prisma.transaction.count({ where: { note: 'Phone load' } }),
      ).toBe(1);
    });

    it('does not back-fill auto-post dates on or before the wallet balance sync', async () => {
      const today = todayDateKey();
      const fourDaysAgo = addDaysToDateKey(today, -4);
      const twoDaysAgo = addDaysToDateKey(today, -2);

      // Balance sync two days ago (adjustment), e.g. after checking the app.
      await prisma.transaction.create({
        data: {
          userId,
          type: 'income',
          amount: 500,
          category: 'income',
          isAdjustment: true,
          date: parseDateKey(twoDaysAgo),
          note: 'Balance sync',
          toWalletId: checkingWalletId,
        },
      });

      // A daily bill starting four days ago: only dates after the sync post.
      await request(app.getHttpServer())
        .post('/planned-transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'expense',
          autoPost: true,
          amount: 10,
          note: 'SIM load',
          fromWalletId: checkingWalletId,
          kind: 'recurring',
          frequency: 'weekly',
          weeklyDays: [0, 1, 2, 3, 4, 5, 6],
          startDate: fourDaysAgo,
        })
        .expect(201);

      const posted = await prisma.transaction.findMany({
        where: { userId, note: 'SIM load' },
        orderBy: { date: 'asc' },
      });
      expect(posted.map((t) => formatDateKeyUtc(t.date))).toEqual([
        addDaysToDateKey(today, -1),
        today,
      ]);

      const skipped = await prisma.plannedOccurrence.findMany({
        where: { skippedAt: { not: null }, transactionId: null },
        orderBy: { dueDate: 'asc' },
      });
      expect(skipped.map((o) => formatDateKeyUtc(o.dueDate))).toEqual([
        fourDaysAgo,
        addDaysToDateKey(today, -3),
        twoDaysAgo,
      ]);
    });
  });
});
