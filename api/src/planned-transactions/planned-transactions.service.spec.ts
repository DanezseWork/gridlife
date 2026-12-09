import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { PlannedTransactionsService } from './planned-transactions.service';

describe('PlannedTransactionsService', () => {
  it('computes projection starting balances via Prisma findMany and groupBy without raw SQL', async () => {
    const walletFindMany = jest
      .fn()
      .mockResolvedValue([{ id: 'wallet-1', currency: 'PHP' }]);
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

    const prisma = {
      wallet: { findMany: walletFindMany },
      transaction: { groupBy: txGroupBy },
      plannedTransaction: { findMany: plannedFindMany },
    } as unknown as PrismaService;

    const service = new PlannedTransactionsService(prisma);
    const points = await service.getProjection('user-1', 'week', 1);

    expect(walletFindMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true, currency: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(txGroupBy).toHaveBeenCalledTimes(2);
    expect(points).toHaveLength(7);
    expect(points[0]?.totals).toEqual({ PHP: 750 });
  });
});
