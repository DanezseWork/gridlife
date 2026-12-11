import { BudgetsService } from '../budgets/budgets.service';
import { CategoriesService } from '../categories/categories.service';
import { PlannedTransactionsService } from '../planned-transactions/planned-transactions.service';
import { PrismaService } from '../prisma.service';
import { TransactionsService } from './transactions.service';

describe('TransactionsService (delete unlinks PlannedOccurrence)', () => {
  function makeService(existingTx: unknown) {
    const occDelete = jest.fn().mockResolvedValue({});
    const occUpdate = jest.fn().mockResolvedValue({});
    const txDelete = jest.fn().mockResolvedValue({});

    const prisma = {
      transaction: {
        findUnique: jest.fn().mockResolvedValue(existingTx),
      },
      $transaction: jest.fn(
        async (fn: (client: Record<string, unknown>) => Promise<unknown>) =>
          fn({
            plannedOccurrence: {
              delete: occDelete,
              update: occUpdate,
            },
            transaction: {
              delete: txDelete,
            },
          }),
      ),
    } as unknown as PrismaService;

    const service = new TransactionsService(
      prisma,
      {} as PlannedTransactionsService,
      {} as CategoriesService,
      {} as BudgetsService,
    );

    return { service, occDelete, occUpdate, txDelete };
  }

  it('deletes the PlannedOccurrence row when deleting a transaction linked to an autoPost=false rule so it becomes Expected/Late again', async () => {
    const { service, occDelete, occUpdate, txDelete } = makeService({
      id: 'tx-income-1',
      userId: 'user-1',
      occurrence: {
        id: 'occ-1',
        skippedAt: null,
        plannedTransaction: { autoPost: false },
      },
    });

    const result = await service.remove('user-1', 'tx-income-1');

    expect(result).toEqual({ deleted: true, id: 'tx-income-1' });
    expect(occDelete).toHaveBeenCalledWith({ where: { id: 'occ-1' } });
    expect(occUpdate).not.toHaveBeenCalled();
    expect(txDelete).toHaveBeenCalledWith({ where: { id: 'tx-income-1' } });
  });

  it('keeps the PlannedOccurrence row with transactionId=null when deleting a transaction linked to an autoPost=true rule so it is not re-posted', async () => {
    const { service, occDelete, occUpdate, txDelete } = makeService({
      id: 'tx-bill-1',
      userId: 'user-1',
      occurrence: {
        id: 'occ-bill-1',
        skippedAt: null,
        plannedTransaction: { autoPost: true },
      },
    });

    const result = await service.remove('user-1', 'tx-bill-1');

    expect(result).toEqual({ deleted: true, id: 'tx-bill-1' });
    expect(occUpdate).toHaveBeenCalledWith({
      where: { id: 'occ-bill-1' },
      data: { transactionId: null },
    });
    expect(occDelete).not.toHaveBeenCalled();
    expect(txDelete).toHaveBeenCalledWith({ where: { id: 'tx-bill-1' } });
  });
});
