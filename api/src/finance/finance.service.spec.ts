import { Prisma } from '@prisma/client';
import { PlannedTransactionsService } from '../planned-transactions/planned-transactions.service';
import { PrismaService } from '../prisma.service';
import { WalletsService } from '../wallets/wallets.service';
import { FinanceService } from './finance.service';

describe('FinanceService (adjustments exclusion & summary calculation)', () => {
  it('excludes isAdjustment=true transactions from received/spent/discretionary while keeping them in wallet balance', async () => {
    const txFindMany = jest.fn().mockResolvedValue([
      {
        id: 'tx-pay',
        type: 'income',
        category: 'paycheck',
        isAdjustment: false,
        amount: new Prisma.Decimal('2400.00'),
        toWallet: { currency: 'USD' },
        fromWallet: null,
        occurrence: null,
      },
      {
        id: 'tx-bill',
        type: 'expense',
        category: 'housing',
        isAdjustment: false,
        amount: new Prisma.Decimal('1200.00'),
        fromWallet: { currency: 'USD' },
        toWallet: null,
        occurrence: { id: 'occ-rent' },
      },
      {
        id: 'tx-food',
        type: 'expense',
        category: 'food',
        isAdjustment: false,
        amount: new Prisma.Decimal('150.00'),
        fromWallet: { currency: 'USD' },
        toWallet: null,
        occurrence: null,
      },
    ]);

    const prisma = {
      userSettings: {
        findUnique: jest.fn().mockResolvedValue({
          currency: 'USD',
          budgetPeriod: 'none',
          budgetTarget: null,
        }),
      },
      category: {
        findMany: jest.fn().mockResolvedValue([
          {
            slug: 'paycheck',
            name: 'Paycheck',
            color: '#10b981',
            icon: 'briefcase',
            countsTowardBudget: false,
          },
          {
            slug: 'housing',
            name: 'Housing',
            color: '#a855f7',
            icon: 'home',
            countsTowardBudget: true,
          },
          {
            slug: 'food',
            name: 'Food & Dining',
            color: '#fb923c',
            icon: 'utensils',
            countsTowardBudget: true,
          },
        ]),
      },
      transaction: {
        findMany: txFindMany,
      },
      plannedTransaction: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;

    // Wallet balance includes a $5,000 Initial balance adjustment -> total $6,050
    const walletsService = {
      findAll: jest.fn().mockResolvedValue([
        {
          id: 'w-1',
          name: 'Checking',
          currency: 'USD',
          color: '#00ffff',
          icon: 'wallet',
          createdAt: new Date(),
          balance: '6050.00',
        },
      ]),
    } as unknown as WalletsService;

    const plannedService = {
      materializeDue: jest.fn().mockResolvedValue(undefined),
      computeTrailing90DayEverydaySpend: jest.fn().mockResolvedValue(450),
      toRuleInput: jest.fn(),
    } as unknown as PlannedTransactionsService;

    const service = new FinanceService(prisma, plannedService, walletsService);
    const summary = await service.getSummary('user-1', '2026-06');

    expect(txFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          isAdjustment: false,
        }) as unknown,
      }),
    );
    expect(summary.balance).toBe(6050);
    expect(summary.received.total).toBe(2400);
    expect(summary.received.bySource).toEqual([
      {
        slug: 'paycheck',
        name: 'Paycheck',
        color: '#10b981',
        icon: 'briefcase',
        amount: 2400,
      },
    ]);
    expect(summary.spent).toEqual({
      planned: 1200,
      everyday: 150,
      total: 1350,
    });
    expect(summary.netThisMonth).toBe(1050);
    // 450 trailing 90d spend / 3 = 150/month discretionary
    expect(summary.perMonth.discretionary).toBe(150);
  });
});
