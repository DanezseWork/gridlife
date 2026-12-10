import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { WalletsService } from './wallets.service';

describe('WalletsService', () => {
  it('computes wallet balances via Prisma findMany and groupBy without raw SQL', async () => {
    const createdAt = new Date('2026-12-09T00:00:00.000Z');
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'wallet-1',
        userId: 'user-1',
        name: 'Checking',
        currency: 'USD',
        color: '#22c55e',
        icon: 'wallet',
        createdAt,
      },
      {
        id: 'wallet-2',
        userId: 'user-1',
        name: 'Credit Card',
        currency: 'USD',
        color: '#ef4444',
        icon: 'credit-card',
        createdAt,
      },
      {
        id: 'wallet-3',
        userId: 'user-1',
        name: 'Empty Savings',
        currency: 'EUR',
        color: '#3b82f6',
        icon: 'piggy-bank',
        createdAt,
      },
    ]);

    const groupBy = jest
      .fn()
      .mockResolvedValueOnce([
        {
          toWalletId: 'wallet-1',
          _sum: { amount: new Prisma.Decimal('1500.50') },
        },
        {
          toWalletId: 'wallet-2',
          _sum: { amount: new Prisma.Decimal('200.00') },
        },
      ])
      .mockResolvedValueOnce([
        {
          fromWalletId: 'wallet-1',
          _sum: { amount: new Prisma.Decimal('350.25') },
        },
        {
          fromWalletId: 'wallet-2',
          _sum: { amount: new Prisma.Decimal('500.00') },
        },
      ]);

    const prisma = {
      wallet: { findMany },
      transaction: { groupBy },
    } as unknown as PrismaService;

    const service = new WalletsService(prisma);
    const result = await service.findAll('user-1');

    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      orderBy: { createdAt: 'asc' },
    });
    expect(groupBy).toHaveBeenNthCalledWith(1, {
      by: ['toWalletId'],
      where: { userId: 'user-1', toWalletId: { not: null } },
      _sum: { amount: true },
    });
    expect(groupBy).toHaveBeenNthCalledWith(2, {
      by: ['fromWalletId'],
      where: { userId: 'user-1', fromWalletId: { not: null } },
      _sum: { amount: true },
    });
    expect(result).toEqual([
      {
        id: 'wallet-1',
        name: 'Checking',
        currency: 'USD',
        color: '#22c55e',
        icon: 'wallet',
        createdAt,
        balance: '1150.25',
      },
      {
        id: 'wallet-2',
        name: 'Credit Card',
        currency: 'USD',
        color: '#ef4444',
        icon: 'credit-card',
        createdAt,
        balance: '-300',
      },
      {
        id: 'wallet-3',
        name: 'Empty Savings',
        currency: 'EUR',
        color: '#3b82f6',
        icon: 'piggy-bank',
        createdAt,
        balance: '0',
      },
    ]);
  });

  it('marks opening balance and opening debt transactions with isAdjustment=true', async () => {
    const txCreate = jest.fn().mockResolvedValue({});
    const walletCreate = jest
      .fn()
      .mockResolvedValue({ id: 'wallet-new', currency: 'USD' });

    const prisma = {
      userSettings: {
        findUnique: jest.fn().mockResolvedValue({ currency: 'USD' }),
      },
      $transaction: jest.fn(
        async (fn: (client: Record<string, unknown>) => Promise<unknown>) =>
          fn({
            wallet: { create: walletCreate },
            transaction: { create: txCreate },
          }),
      ),
    } as unknown as PrismaService;

    const service = new WalletsService(prisma);

    await service.create('user-1', { name: 'Checking', initialAmount: 500 });
    expect(txCreate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'income',
          note: 'Initial balance',
          isAdjustment: true,
        }) as unknown,
      }),
    );

    await service.create('user-1', { name: 'Card', initialAmount: -200 });
    expect(txCreate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'expense',
          note: 'Opening debt',
          excludeFromFlex: true,
          isAdjustment: true,
        }) as unknown,
      }),
    );
  });
});
