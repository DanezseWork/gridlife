import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BudgetsService } from '../budgets/budgets.service';
import { CategoriesService } from '../categories/categories.service';
import { isValidIsoDateKey } from '../common/budget-period.utils';
import {
  formatDateKeyUtc,
  parseDateKey,
  todayDateKey,
} from '../common/date.utils';
import { PlannedTransactionsService } from '../planned-transactions/planned-transactions.service';
import { PrismaService } from '../prisma.service';
import {
  CreateTransactionDto,
  UpdateTransactionDto,
} from './dto/transaction.dto';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plannedTransactionsService: PlannedTransactionsService,
    private readonly categoriesService: CategoriesService,
    private readonly budgetsService: BudgetsService,
  ) {}

  async findAll(userId: string) {
    await this.plannedTransactionsService.materializeDue(userId);

    const transactions = await this.prisma.transaction.findMany({
      where: { userId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      include: {
        ...this.walletInclude,
        occurrence: {
          select: {
            id: true,
            plannedTransactionId: true,
            dueDate: true,
          },
        },
      },
    });

    return transactions.map((t) => ({
      ...t,
      amount: t.amount.toString(),
      occurrence: t.occurrence
        ? {
            id: t.occurrence.id,
            plannedTransactionId: t.occurrence.plannedTransactionId,
            dueDate: formatDateKeyUtc(t.occurrence.dueDate),
          }
        : null,
    }));
  }

  async create(userId: string, dto: CreateTransactionDto) {
    if (!isValidIsoDateKey(dto.date)) {
      throw new BadRequestException('Invalid date format');
    }

    const today = todayDateKey();
    if (dto.date > today) {
      throw new BadRequestException('Transaction date cannot be in the future');
    }

    const date = parseDateKey(dto.date);
    const amount = new Prisma.Decimal(dto.amount);
    const isAdjustment = dto.isAdjustment ?? false;
    const rawBudgetId = dto.budgetId?.trim() || null;

    if (rawBudgetId && dto.type !== 'expense') {
      throw new BadRequestException(
        'budgetId is only allowed on expense transactions',
      );
    }

    if (dto.type === 'income') {
      if (!dto.toWalletId) {
        throw new BadRequestException('toWalletId required for income');
      }
      await this.ensureWalletOwnership(userId, dto.toWalletId);
      const category = await this.categoriesService.resolveValidSlug(
        userId,
        dto.category,
        'income',
        'income',
      );

      const { tx, linked } = await this.prisma.$transaction(async (prisma) => {
        const created = await prisma.transaction.create({
          data: {
            userId,
            type: 'income',
            amount,
            category,
            excludeFromFlex: false,
            isAdjustment,
            date,
            note: dto.note,
            toWalletId: dto.toWalletId,
          },
          include: this.walletInclude,
        });

        const autoLinked =
          await this.plannedTransactionsService.autoLinkExpectedIncome(
            userId,
            {
              transactionId: created.id,
              txDateKey: dto.date,
              category,
              toWalletId: dto.toWalletId!,
              isAdjustment,
            },
            prisma,
          );

        return { tx: created, linked: autoLinked };
      });

      return {
        ...tx,
        amount: tx.amount.toString(),
        ...(linked ? { linkedOccurrence: linked } : {}),
      };
    }

    if (dto.type === 'expense') {
      if (!dto.fromWalletId) {
        throw new BadRequestException('fromWalletId required for expense');
      }
      await this.ensureWalletOwnership(userId, dto.fromWalletId);
      if (rawBudgetId) {
        await this.budgetsService.validateActiveBudgetId(userId, rawBudgetId);
      }
      const category = await this.categoriesService.resolveValidSlug(
        userId,
        dto.category,
        'other',
        'expense',
      );

      const tx = await this.prisma.transaction.create({
        data: {
          userId,
          type: 'expense',
          amount,
          category,
          budgetId: rawBudgetId,
          excludeFromFlex: dto.excludeFromFlex ?? false,
          isAdjustment,
          date,
          note: dto.note,
          fromWalletId: dto.fromWalletId,
        },
        include: this.walletInclude,
      });

      const budgetImpact =
        await this.budgetsService.computeBudgetImpactForExpense(userId, {
          dateKey: dto.date,
          category,
          budgetId: tx.budgetId,
          isAdjustment,
        });

      return {
        ...tx,
        amount: tx.amount.toString(),
        budgetImpact,
      };
    }

    if (dto.type === 'transfer') {
      if (!dto.fromWalletId || !dto.toWalletId) {
        throw new BadRequestException(
          'fromWalletId and toWalletId required for transfer',
        );
      }
      if (dto.fromWalletId === dto.toWalletId) {
        throw new BadRequestException('Cannot transfer to the same wallet');
      }

      const fromWallet = await this.ensureWalletOwnership(
        userId,
        dto.fromWalletId,
      );
      const toWallet = await this.ensureWalletOwnership(userId, dto.toWalletId);

      if (fromWallet.currency !== toWallet.currency) {
        throw new BadRequestException(
          'Transfers require wallets with the same currency',
        );
      }

      const category = await this.categoriesService.resolveValidSlug(
        userId,
        dto.category,
        'other',
      );

      const tx = await this.prisma.transaction.create({
        data: {
          userId,
          type: 'transfer',
          amount,
          category,
          excludeFromFlex: false,
          isAdjustment,
          date,
          note: dto.note,
          fromWalletId: dto.fromWalletId,
          toWalletId: dto.toWalletId,
        },
        include: this.walletInclude,
      });

      return { ...tx, amount: tx.amount.toString() };
    }

    throw new BadRequestException('Invalid transaction type');
  }

  async update(userId: string, txId: string, dto: UpdateTransactionDto) {
    const existing = await this.ensureTransactionOwnership(userId, txId);

    const nextType = (dto.type ?? existing.type) as
      | 'income'
      | 'expense'
      | 'transfer';
    const nextDateKey =
      dto.date !== undefined ? dto.date : formatDateKeyUtc(existing.date);

    if (!isValidIsoDateKey(nextDateKey)) {
      throw new BadRequestException('Invalid date format');
    }

    const today = todayDateKey();
    if (nextDateKey > today) {
      throw new BadRequestException('Transaction date cannot be in the future');
    }

    const nextAmount =
      dto.amount !== undefined
        ? new Prisma.Decimal(dto.amount)
        : existing.amount;

    if (nextType === 'expense') {
      if (nextAmount.lessThan(0)) {
        throw new BadRequestException('Expense amount must be >= 0');
      }
    } else if (nextAmount.lessThan(new Prisma.Decimal('0.01'))) {
      throw new BadRequestException(
        `${nextType === 'income' ? 'Income' : 'Transfer'} amount must be at least 0.01`,
      );
    }

    let nextFromWalletId =
      dto.fromWalletId !== undefined ? dto.fromWalletId : existing.fromWalletId;
    let nextToWalletId =
      dto.toWalletId !== undefined ? dto.toWalletId : existing.toWalletId;

    if (nextType === 'income') {
      if (!nextToWalletId) {
        throw new BadRequestException('toWalletId required for income');
      }
      await this.ensureWalletOwnership(userId, nextToWalletId);
      nextFromWalletId = null;
    } else if (nextType === 'expense') {
      if (!nextFromWalletId) {
        throw new BadRequestException('fromWalletId required for expense');
      }
      await this.ensureWalletOwnership(userId, nextFromWalletId);
      nextToWalletId = null;
    } else {
      if (!nextFromWalletId || !nextToWalletId) {
        throw new BadRequestException(
          'fromWalletId and toWalletId required for transfer',
        );
      }
      if (nextFromWalletId === nextToWalletId) {
        throw new BadRequestException('Cannot transfer to the same wallet');
      }
      const [fromWallet, toWallet] = await Promise.all([
        this.ensureWalletOwnership(userId, nextFromWalletId),
        this.ensureWalletOwnership(userId, nextToWalletId),
      ]);
      if (fromWallet.currency !== toWallet.currency) {
        throw new BadRequestException(
          'Transfers require wallets with the same currency',
        );
      }
    }

    let nextCategory = existing.category;
    if (dto.category !== undefined) {
      // Preserve unchanged archived category if caller echoed the existing slug
      const normalized = dto.category.trim().toLowerCase();
      if (normalized !== existing.category || dto.type !== undefined) {
        nextCategory = await this.categoriesService.resolveValidSlug(
          userId,
          dto.category,
          nextType === 'income' ? 'income' : 'other',
          nextType === 'income'
            ? 'income'
            : nextType === 'expense'
              ? 'expense'
              : undefined,
        );
      }
    } else if (dto.type !== undefined && dto.type !== existing.type) {
      nextCategory = await this.categoriesService.resolveValidSlug(
        userId,
        undefined,
        nextType === 'income' ? 'income' : 'other',
        nextType === 'income'
          ? 'income'
          : nextType === 'expense'
            ? 'expense'
            : undefined,
      );
    }

    const nextExcludeFromFlex =
      nextType === 'expense'
        ? (dto.excludeFromFlex ?? existing.excludeFromFlex)
        : false;
    const nextIsAdjustment = dto.isAdjustment ?? existing.isAdjustment;
    const nextNote =
      dto.note !== undefined ? dto.note?.trim() || null : existing.note;

    let nextBudgetId: string | null;
    if (nextType !== 'expense') {
      if (
        dto.budgetId !== undefined &&
        dto.budgetId !== null &&
        dto.budgetId.trim() !== ''
      ) {
        throw new BadRequestException(
          'budgetId is only allowed on expense transactions',
        );
      }
      nextBudgetId = null;
    } else if (dto.budgetId === undefined) {
      nextBudgetId = existing.budgetId;
    } else if (dto.budgetId === null || dto.budgetId.trim() === '') {
      nextBudgetId = null;
    } else {
      const trimmedBudgetId = dto.budgetId.trim();
      if (trimmedBudgetId !== existing.budgetId) {
        await this.budgetsService.validateActiveBudgetId(
          userId,
          trimmedBudgetId,
        );
      }
      nextBudgetId = trimmedBudgetId;
    }

    const updated = await this.prisma.transaction.update({
      where: { id: txId },
      data: {
        type: nextType,
        amount: nextAmount,
        date: parseDateKey(nextDateKey),
        category: nextCategory,
        budgetId: nextBudgetId,
        excludeFromFlex: nextExcludeFromFlex,
        isAdjustment: nextIsAdjustment,
        note: nextNote,
        fromWalletId: nextFromWalletId,
        toWalletId: nextToWalletId,
      },
      include: this.walletInclude,
    });

    return {
      ...updated,
      amount: updated.amount.toString(),
    };
  }

  async remove(userId: string, txId: string) {
    const existing = await this.prisma.transaction.findUnique({
      where: { id: txId },
      include: {
        occurrence: {
          include: {
            plannedTransaction: { select: { autoPost: true } },
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Transaction not found');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException();
    }

    await this.prisma.$transaction(async (prisma) => {
      if (existing.occurrence) {
        if (
          existing.occurrence.plannedTransaction.autoPost === false &&
          existing.occurrence.skippedAt === null
        ) {
          await prisma.plannedOccurrence.delete({
            where: { id: existing.occurrence.id },
          });
        } else {
          await prisma.plannedOccurrence.update({
            where: { id: existing.occurrence.id },
            data: { transactionId: null },
          });
        }
      }

      await prisma.transaction.delete({ where: { id: txId } });
    });

    return { deleted: true, id: txId };
  }

  private readonly walletInclude = {
    fromWallet: { select: { id: true, name: true, currency: true } },
    toWallet: { select: { id: true, name: true, currency: true } },
    budget: { select: { id: true, name: true, color: true, icon: true } },
  } as const;

  private async ensureTransactionOwnership(userId: string, txId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
    });
    if (!tx) {
      throw new NotFoundException('Transaction not found');
    }
    if (tx.userId !== userId) {
      throw new ForbiddenException();
    }
    return tx;
  }

  private async ensureWalletOwnership(userId: string, walletId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { id: walletId },
    });

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    if (wallet.userId !== userId) {
      throw new ForbiddenException();
    }

    return wallet;
  }
}
