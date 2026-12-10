import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { parseDateKey, todayDateKey } from '../common/date.utils';
import { PrismaService } from '../prisma.service';
import {
  AdjustWalletBalanceDto,
  CreateWalletDto,
  UpdateWalletDto,
} from './dto/wallet.dto';

export interface WalletWithBalance {
  id: string;
  name: string;
  currency: string;
  color: string;
  icon: string;
  createdAt: Date;
  balance: string;
}

@Injectable()
export class WalletsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string): Promise<WalletWithBalance[]> {
    const [wallets, incomingGroups, outgoingGroups] = await Promise.all([
      this.prisma.wallet.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.transaction.groupBy({
        by: ['toWalletId'],
        where: { userId, toWalletId: { not: null } },
        _sum: { amount: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['fromWalletId'],
        where: { userId, fromWalletId: { not: null } },
        _sum: { amount: true },
      }),
    ]);

    const zero = new Prisma.Decimal(0);
    const incomingByWallet = new Map<string, Prisma.Decimal>();
    for (const group of incomingGroups) {
      if (group.toWalletId && group._sum.amount) {
        incomingByWallet.set(group.toWalletId, group._sum.amount);
      }
    }
    const outgoingByWallet = new Map<string, Prisma.Decimal>();
    for (const group of outgoingGroups) {
      if (group.fromWalletId && group._sum.amount) {
        outgoingByWallet.set(group.fromWalletId, group._sum.amount);
      }
    }

    return wallets.map((wallet) => {
      const incoming = incomingByWallet.get(wallet.id) ?? zero;
      const outgoing = outgoingByWallet.get(wallet.id) ?? zero;
      return {
        id: wallet.id,
        name: wallet.name,
        currency: wallet.currency,
        color: wallet.color,
        icon: wallet.icon,
        createdAt: wallet.createdAt,
        balance: incoming.minus(outgoing).toString(),
      };
    });
  }

  async create(userId: string, dto: CreateWalletDto) {
    const hasInitialAmount =
      dto.initialAmount != null && dto.initialAmount !== 0;

    let currency = dto.currency;
    if (!currency) {
      const settings = await this.prisma.userSettings.findUnique({
        where: { userId },
        select: { currency: true },
      });
      currency = settings?.currency ?? 'USD';
    }

    return this.prisma.$transaction(async (prisma) => {
      const wallet = await prisma.wallet.create({
        data: {
          userId,
          name: dto.name,
          currency,
          color: dto.color ?? '#00ffff',
          icon: dto.icon ?? 'wallet',
        },
      });

      if (hasInitialAmount) {
        const date = parseDateKey(todayDateKey());
        const amount = new Prisma.Decimal(Math.abs(dto.initialAmount!));

        if (dto.initialAmount! > 0) {
          await prisma.transaction.create({
            data: {
              userId,
              type: 'income',
              category: 'income',
              isAdjustment: true,
              amount,
              date,
              note: 'Initial balance',
              toWalletId: wallet.id,
            },
          });
        } else {
          await prisma.transaction.create({
            data: {
              userId,
              type: 'expense',
              category: 'other',
              excludeFromFlex: true,
              isAdjustment: true,
              amount,
              date,
              note: 'Opening debt',
              fromWalletId: wallet.id,
            },
          });
        }
      }

      return wallet;
    });
  }

  async update(userId: string, walletId: string, dto: UpdateWalletDto) {
    await this.ensureOwnership(userId, walletId);

    return this.prisma.wallet.update({
      where: { id: walletId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.icon !== undefined && { icon: dto.icon }),
      },
    });
  }

  async delete(userId: string, walletId: string) {
    await this.ensureOwnership(userId, walletId);

    const txCount = await this.prisma.transaction.count({
      where: {
        OR: [{ fromWalletId: walletId }, { toWalletId: walletId }],
      },
    });

    if (txCount > 0) {
      throw new BadRequestException(
        'Cannot delete a wallet that has transactions',
      );
    }

    await this.prisma.wallet.delete({ where: { id: walletId } });
  }

  async adjustBalance(
    userId: string,
    walletId: string,
    dto: AdjustWalletBalanceDto,
  ) {
    await this.ensureOwnership(userId, walletId);

    const today = todayDateKey();
    const dateKey = dto.date ?? today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new BadRequestException('Invalid date format');
    }
    if (dateKey > today) {
      throw new BadRequestException('Adjustment date cannot be in the future');
    }

    const date = parseDateKey(dateKey);
    const target = new Prisma.Decimal(dto.targetBalance);
    const note = dto.note?.trim() || 'Balance adjustment';

    return this.prisma.$transaction(async (prisma) => {
      const [wallet, incomingAgg, outgoingAgg] = await Promise.all([
        prisma.wallet.findUniqueOrThrow({ where: { id: walletId } }),
        prisma.transaction.aggregate({
          where: { userId, toWalletId: walletId },
          _sum: { amount: true },
        }),
        prisma.transaction.aggregate({
          where: { userId, fromWalletId: walletId },
          _sum: { amount: true },
        }),
      ]);

      const zero = new Prisma.Decimal(0);
      const currentBalance = (incomingAgg._sum.amount ?? zero).minus(
        outgoingAgg._sum.amount ?? zero,
      );
      const delta = target.minus(currentBalance);

      if (delta.isZero()) {
        return {
          wallet: {
            id: wallet.id,
            name: wallet.name,
            currency: wallet.currency,
            color: wallet.color,
            icon: wallet.icon,
            createdAt: wallet.createdAt,
            balance: currentBalance.toString(),
          },
          transaction: null,
        };
      }

      const tx = delta.greaterThan(0)
        ? await prisma.transaction.create({
            data: {
              userId,
              type: 'income',
              category: 'income',
              isAdjustment: true,
              excludeFromFlex: false,
              amount: delta,
              date,
              note,
              toWalletId: wallet.id,
            },
            include: {
              fromWallet: { select: { id: true, name: true, currency: true } },
              toWallet: { select: { id: true, name: true, currency: true } },
            },
          })
        : await prisma.transaction.create({
            data: {
              userId,
              type: 'expense',
              category: 'other',
              isAdjustment: true,
              excludeFromFlex: true,
              amount: delta.abs(),
              date,
              note,
              fromWalletId: wallet.id,
            },
            include: {
              fromWallet: { select: { id: true, name: true, currency: true } },
              toWallet: { select: { id: true, name: true, currency: true } },
            },
          });

      return {
        wallet: {
          id: wallet.id,
          name: wallet.name,
          currency: wallet.currency,
          color: wallet.color,
          icon: wallet.icon,
          createdAt: wallet.createdAt,
          balance: target.toString(),
        },
        transaction: {
          ...tx,
          amount: tx.amount.toString(),
        },
      };
    });
  }

  private async ensureOwnership(userId: string, walletId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { id: walletId },
    });

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    if (wallet.userId !== userId) {
      throw new ForbiddenException();
    }
  }
}
