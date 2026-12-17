import { Prisma } from '@prisma/client';
import {
  addDaysToDateKey,
  formatDateKeyUtc,
  parseDateKey,
  todayDateKey,
} from '../common/date.utils';
import { PrismaService } from '../prisma.service';
import { PlannedTransactionsService } from './planned-transactions.service';

describe('PlannedTransactionsService', () => {
  it('computes projection starting balances, everyday discretionary deduction, and assumptions via Prisma without raw SQL', async () => {
    const walletFindMany = jest
      .fn()
      .mockResolvedValue([
        { id: 'wallet-1', name: 'Checking', currency: 'USD' },
      ]);
    const txGroupBy = jest
      .fn()
      .mockResolvedValueOnce([
        {
          toWalletId: 'wallet-1',
          _sum: { amount: new Prisma.Decimal('1000.00') },
        },
      ])
      .mockResolvedValueOnce([
        {
          fromWalletId: 'wallet-1',
          _sum: { amount: new Prisma.Decimal('250.00') },
        },
      ]);
    const plannedFindMany = jest.fn().mockResolvedValue([]);
    const settingsFindUnique = jest.fn().mockResolvedValue({
      currency: 'USD',
      budgetPeriod: 'monthly',
      budgetTarget: new Prisma.Decimal('365.00'),
      defaultSpendWallet: 'Checking',
    });

    const prisma = {
      wallet: { findMany: walletFindMany },
      transaction: {
        groupBy: txGroupBy,
        findMany: jest.fn().mockResolvedValue([]),
      },
      plannedTransaction: { findMany: plannedFindMany },
      userSettings: { findUnique: settingsFindUnique },
    } as unknown as PrismaService;

    const service = new PlannedTransactionsService(prisma);

    // 365/month * 12 / 365 = 12/day deduction when includeEveryday = true
    const withEveryday = await service.getProjection('user-1', 'week', 1, true);
    expect(walletFindMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true, name: true, currency: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(withEveryday.points).toHaveLength(7);
    expect(withEveryday.points[0]?.totals).toEqual({ USD: 750 });
    expect(withEveryday.points[1]?.totals).toEqual({ USD: 738 });
    expect(withEveryday.assumptions).toEqual({
      currency: 'USD',
      incomePerMonth: 0,
      billsPerMonth: 0,
      everydayPerMonth: 365,
      netPerMonth: -365,
    });

    // When includeEveryday = false, everydayPerMonth is 0 and balance stays flat
    txGroupBy
      .mockResolvedValueOnce([
        {
          toWalletId: 'wallet-1',
          _sum: { amount: new Prisma.Decimal('1000.00') },
        },
      ])
      .mockResolvedValueOnce([
        {
          fromWalletId: 'wallet-1',
          _sum: { amount: new Prisma.Decimal('250.00') },
        },
      ]);

    const withoutEveryday = await service.getProjection(
      'user-1',
      'week',
      1,
      false,
    );
    expect(withoutEveryday.points[1]?.totals).toEqual({ USD: 750 });
    expect(withoutEveryday.assumptions.everydayPerMonth).toBe(0);
  });

  it('does not materialize autoPost=false rules during materializeDue', async () => {
    const txCreate = jest.fn();
    const occCreate = jest.fn();
    const plannedFindMany = jest.fn().mockResolvedValue([
      {
        id: 'expected-income',
        userId: 'user-1',
        type: 'income',
        category: 'paycheck',
        autoPost: false,
        amount: new Prisma.Decimal('2400.00'),
        note: 'Paycheck',
        fromWalletId: null,
        toWalletId: 'wallet-1',
        kind: 'recurring',
        scheduledDate: null,
        frequency: 'monthly',
        scheduleDays: { monthly: [1, 15] },
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: null,
        active: true,
        occurrences: [],
      },
    ]);

    const prisma = {
      plannedTransaction: { findMany: plannedFindMany },
      transaction: {
        create: txCreate,
        findMany: jest.fn().mockResolvedValue([]),
      },
      plannedOccurrence: { create: occCreate },
      $transaction: jest.fn(),
    } as unknown as PrismaService;

    const service = new PlannedTransactionsService(prisma);
    await service.materializeDue('user-1');

    expect(txCreate).not.toHaveBeenCalled();
    expect(occCreate).not.toHaveBeenCalled();
  });

  it('skips auto-post dates on or before the wallet balance sync', async () => {
    const today = todayDateKey();
    const syncDate = addDaysToDateKey(today, -3);
    const plannedFindMany = jest.fn().mockResolvedValue([
      {
        id: 'sim-load',
        userId: 'user-1',
        type: 'expense',
        category: 'bills',
        autoPost: true,
        amount: new Prisma.Decimal('100.00'),
        note: 'SIM load',
        fromWalletId: 'wallet-1',
        toWalletId: null,
        kind: 'recurring',
        scheduledDate: null,
        frequency: 'weekly',
        scheduleDays: { weekly: [0, 1, 2, 3, 4, 5, 6] },
        startDate: parseDateKey(addDaysToDateKey(today, -5)),
        endDate: null,
        active: true,
        occurrences: [],
      },
    ]);
    const txFindMany = jest.fn().mockResolvedValue([
      {
        date: parseDateKey(syncDate),
        fromWalletId: null,
        toWalletId: 'wallet-1',
      },
    ]);
    const occCreate = jest.fn().mockResolvedValue({});
    const txCreate = jest.fn().mockResolvedValue({ id: 'tx' });
    const prisma = {
      plannedTransaction: { findMany: plannedFindMany },
      transaction: { findMany: txFindMany },
      plannedOccurrence: { create: occCreate },
      $transaction: jest.fn(
        (fn: (tx: unknown) => Promise<unknown>): Promise<unknown> =>
          fn({
            plannedOccurrence: {
              findUnique: jest.fn().mockResolvedValue(null),
              create: jest.fn(),
            },
            transaction: { create: txCreate },
          }),
      ),
    } as unknown as PrismaService;

    const service = new PlannedTransactionsService(prisma);
    await service.materializeDue('user-1');

    // today-5 .. today-3 are covered by the sync; today-2 .. today post.
    const skipped = occCreate.mock.calls.map(
      ([arg]: [{ data: { dueDate: Date; skippedAt: Date } }]) =>
        formatDateKeyUtc(arg.data.dueDate),
    );
    expect(skipped).toEqual([
      addDaysToDateKey(today, -5),
      addDaysToDateKey(today, -4),
      syncDate,
    ]);
    expect(txCreate).toHaveBeenCalledTimes(3);
  });
});
