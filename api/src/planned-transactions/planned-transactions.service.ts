import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CategoriesService } from '../categories/categories.service';
import { isValidIsoDateKey } from '../common/budget-period.utils';
import {
  addDaysToDateKey,
  formatDateKeyUtc,
  parseDateKey,
  todayDateKey,
} from '../common/date.utils';
import { isWalletNegativeError } from '../common/wallet-balance.utils';
import {
  computeMonthlyDiscretionary,
  findEarliestAutoLinkOccurrence,
  normalizeRuleToMonthly,
  round2,
  type AutoLinkMatch,
} from '../finance/finance.utils';
import { PrismaService } from '../prisma.service';
import { ReceiveOccurrenceDto } from './dto/occurrence-action.dto';
import {
  CreatePlannedTransactionDto,
  UpdatePlannedTransactionDto,
} from './dto/planned-transaction.dto';
import type {
  PlannedFrequency,
  PlannedKind,
  PlannedOccurrenceStatus,
  PlannedQueueItem,
  ScheduleDays,
  TransactionType,
} from './schedule.types';
import {
  formatScheduleSummary,
  generateOccurrenceDates,
  projectionHorizon,
  projectionPoints,
} from './schedule.utils';

type PlannedWithWallets = Prisma.PlannedTransactionGetPayload<{
  include: {
    fromWallet: { select: { id: true; name: true; currency: true } };
    toWallet: { select: { id: true; name: true; currency: true } };
    occurrences: {
      select: { dueDate: true; transactionId: true; skippedAt: true };
    };
  };
}>;

export interface ProjectionAssumptions {
  currency: string;
  incomePerMonth: number;
  billsPerMonth: number;
  everydayPerMonth: number;
  netPerMonth: number;
}

export interface ProjectionPoint {
  date: string;
  label: string;
  totals: Record<string, number>;
}

export interface ProjectionResponse {
  points: ProjectionPoint[];
  assumptions: ProjectionAssumptions;
}

const MS_PER_DAY = 86_400_000;

function daysBetweenDateKeys(fromKey: string, toKey: string): number {
  return Math.round(
    (parseDateKey(toKey).getTime() - parseDateKey(fromKey).getTime()) /
      MS_PER_DAY,
  );
}

@Injectable()
export class PlannedTransactionsService {
  private readonly materializeLocks = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly categoriesService?: CategoriesService,
  ) {}

  async findAll(userId: string) {
    await this.materializeDue(userId);

    const rules = await this.prisma.plannedTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: this.include,
    });

    return rules.map((rule) => this.serializeRule(rule));
  }

  async getQueue(userId: string): Promise<PlannedQueueItem[]> {
    await this.materializeDue(userId);

    const rules = await this.prisma.plannedTransaction.findMany({
      where: { userId, active: true },
      orderBy: [
        { kind: 'asc' },
        { startDate: 'asc' },
        { scheduledDate: 'asc' },
      ],
      include: this.include,
    });

    const today = todayDateKey();
    const horizon = projectionHorizon('year', 1, today);
    const earliest = '1970-01-01';
    const queue: PlannedQueueItem[] = [];

    for (const rule of rules) {
      const input = this.toRuleInput(rule);
      const scheduleDays = (rule.scheduleDays as ScheduleDays | null) ?? null;
      const scheduleSummary = formatScheduleSummary(
        rule.kind as PlannedKind,
        rule.frequency as PlannedFrequency | null,
        scheduleDays,
      );

      if (rule.autoPost === false) {
        const resolvedDates = new Set(
          rule.occurrences
            .filter((o) => o.transactionId !== null || o.skippedAt !== null)
            .map((o) => formatDateKeyUtc(o.dueDate)),
        );

        const allDates = generateOccurrenceDates(input, earliest, horizon);
        const unresolved = allDates.filter((d) => !resolvedDates.has(d));
        if (unresolved.length === 0) {
          continue;
        }

        const dueOrLate = unresolved.filter((d) => d <= today);
        const targetDates = dueOrLate.length > 0 ? dueOrLate : [unresolved[0]];
        const anchorBase =
          rule.kind === 'scheduled'
            ? (input.scheduledDate ?? targetDates[0])
            : (input.startDate ?? formatDateKeyUtc(rule.createdAt));

        for (const dueDate of targetDates) {
          const occurrenceStatus: PlannedOccurrenceStatus =
            dueDate < today ? 'late' : 'expected';
          queue.push({
            plannedTransactionId: rule.id,
            kind: rule.kind as PlannedKind,
            type: rule.type as TransactionType,
            category: rule.category,
            autoPost: false,
            amount: rule.amount.toString(),
            note: rule.note,
            fromWalletId: rule.fromWalletId,
            toWalletId: rule.toWalletId,
            fromWallet: rule.fromWallet,
            toWallet: rule.toWallet,
            anchorDate: rule.kind === 'scheduled' ? dueDate : anchorBase,
            scheduledDate:
              rule.kind === 'scheduled' ? input.scheduledDate : null,
            frequency:
              rule.kind === 'recurring'
                ? (rule.frequency as PlannedFrequency | null)
                : null,
            scheduleDays: rule.kind === 'recurring' ? scheduleDays : null,
            startDate: rule.kind === 'recurring' ? anchorBase : null,
            endDate: rule.kind === 'recurring' ? input.endDate : null,
            dueDate,
            nextDueDate: dueDate,
            occurrenceStatus,
            scheduleSummary,
          });
        }
        continue;
      }

      const postedDates = new Set(
        rule.occurrences.map((o) => formatDateKeyUtc(o.dueDate)),
      );

      if (rule.kind === 'scheduled') {
        const scheduledDate = input.scheduledDate;
        if (
          !scheduledDate ||
          scheduledDate < today ||
          postedDates.has(scheduledDate)
        ) {
          continue;
        }

        queue.push({
          plannedTransactionId: rule.id,
          kind: 'scheduled',
          type: rule.type as TransactionType,
          category: rule.category,
          autoPost: true,
          amount: rule.amount.toString(),
          note: rule.note,
          fromWalletId: rule.fromWalletId,
          toWalletId: rule.toWalletId,
          fromWallet: rule.fromWallet,
          toWallet: rule.toWallet,
          anchorDate: scheduledDate,
          scheduledDate,
          frequency: null,
          scheduleDays: null,
          startDate: null,
          endDate: null,
          dueDate: scheduledDate,
          nextDueDate: scheduledDate,
          occurrenceStatus: null,
          scheduleSummary,
        });
        continue;
      }

      const startDate = input.startDate ?? formatDateKeyUtc(rule.createdAt);
      const endDate = input.endDate;
      if (endDate && endDate < today) {
        continue;
      }

      const futureDates = generateOccurrenceDates(input, today, horizon).filter(
        (d) => !postedDates.has(d),
      );
      const nextDueDate = futureDates[0] ?? null;

      queue.push({
        plannedTransactionId: rule.id,
        kind: 'recurring',
        type: rule.type as TransactionType,
        category: rule.category,
        autoPost: true,
        amount: rule.amount.toString(),
        note: rule.note,
        fromWalletId: rule.fromWalletId,
        toWalletId: rule.toWalletId,
        fromWallet: rule.fromWallet,
        toWallet: rule.toWallet,
        anchorDate: startDate,
        scheduledDate: null,
        frequency: rule.frequency as PlannedFrequency | null,
        scheduleDays,
        startDate,
        endDate,
        dueDate: nextDueDate,
        nextDueDate,
        occurrenceStatus: null,
        scheduleSummary,
      });
    }

    queue.sort((left, right) => {
      const leftSort = left.dueDate ?? left.nextDueDate ?? left.anchorDate;
      const rightSort = right.dueDate ?? right.nextDueDate ?? right.anchorDate;
      if (leftSort !== rightSort) {
        return leftSort.localeCompare(rightSort);
      }
      return left.plannedTransactionId.localeCompare(
        right.plannedTransactionId,
      );
    });

    return queue;
  }

  async getProjection(
    userId: string,
    unit: 'week' | 'month' | 'year',
    count = 1,
    includeEveryday = true,
  ): Promise<ProjectionResponse> {
    await this.materializeDue(userId);

    const [wallets, rules, settings] = await Promise.all([
      this.getWalletBalances(userId),
      this.prisma.plannedTransaction.findMany({
        where: { userId, active: true },
        include: this.include,
      }),
      this.prisma.userSettings?.findUnique?.({
        where: { userId },
        select: {
          currency: true,
          budgetPeriod: true,
          budgetTarget: true,
          defaultSpendWallet: true,
        },
      }) ?? Promise.resolve(null),
    ]);

    const today = todayDateKey();
    const baseCurrency = settings?.currency?.trim() || 'USD';
    const budgetPeriod = settings?.budgetPeriod?.trim() || 'monthly';
    const budgetTarget =
      settings?.budgetTarget != null ? Number(settings.budgetTarget) : null;

    let trailing90DaySpend = 0;
    if (budgetPeriod === 'none' || budgetTarget === null) {
      trailing90DaySpend = await this.computeTrailing90DayEverydaySpend(
        userId,
        baseCurrency,
        today,
      );
    }

    const discretionaryPerMonth = computeMonthlyDiscretionary({
      budgetPeriod,
      budgetTarget,
      trailing90DayBudgetableSpend: trailing90DaySpend,
    });

    const walletCurrencyById = new Map(wallets.map((w) => [w.id, w.currency]));

    let rawIncomePerMonth = 0;
    let rawBillsPerMonth = 0;
    for (const rule of rules) {
      const ruleInput = this.toRuleInput(rule);
      const monthly = normalizeRuleToMonthly(ruleInput, today);
      if (monthly === 0) continue;

      if (rule.type === 'income') {
        const cur =
          (rule.toWalletId
            ? walletCurrencyById.get(rule.toWalletId)
            : undefined) ??
          rule.toWallet?.currency ??
          baseCurrency;
        if (cur === baseCurrency) {
          rawIncomePerMonth += monthly;
        }
      } else if (rule.type === 'expense') {
        const cur =
          (rule.fromWalletId
            ? walletCurrencyById.get(rule.fromWalletId)
            : undefined) ??
          rule.fromWallet?.currency ??
          baseCurrency;
        if (cur === baseCurrency) {
          rawBillsPerMonth += monthly;
        }
      }
    }

    const incomePerMonth = round2(rawIncomePerMonth);
    const billsPerMonth = round2(rawBillsPerMonth);
    const everydayPerMonth = includeEveryday ? discretionaryPerMonth : 0;
    const netPerMonth = round2(
      incomePerMonth - billsPerMonth - everydayPerMonth,
    );

    const points = projectionPoints(unit, count, today);
    const horizon = projectionHorizon(unit, count, today);
    const earliest = '1970-01-01';
    const balances = new Map(
      wallets.map((wallet) => [wallet.id, Number(wallet.balance)]),
    );

    const futureOccurrences = rules.flatMap((rule) => {
      const input = this.toRuleInput(rule);
      if (rule.autoPost === false) {
        const resolvedDates = new Set(
          rule.occurrences
            .filter((o) => o.transactionId !== null || o.skippedAt !== null)
            .map((o) => formatDateKeyUtc(o.dueDate)),
        );
        return generateOccurrenceDates(input, earliest, horizon)
          .filter((dueDate) => !resolvedDates.has(dueDate))
          .map((dueDate) => ({ rule, dueDate }));
      }

      const postedDates = new Set(
        rule.occurrences.map((o) => formatDateKeyUtc(o.dueDate)),
      );
      return generateOccurrenceDates(input, addDaysToDateKey(today, 1), horizon)
        .filter((dueDate) => !postedDates.has(dueDate))
        .map((dueDate) => ({ rule, dueDate }));
    });

    const defaultSpendWalletName = settings?.defaultSpendWallet
      ?.trim()
      .toLowerCase();
    const defaultSpendWallet = defaultSpendWalletName
      ? wallets.find(
          (w) =>
            w.currency === baseCurrency &&
            w.name?.trim().toLowerCase() === defaultSpendWalletName,
        )
      : undefined;

    const dailyEverydayRate = (everydayPerMonth * 12) / 365;

    const totalsByCurrency = (
      walletBalances: Map<string, number>,
      extraBaseDeduction: number,
    ): Record<string, number> => {
      const totals: Record<string, number> = {};
      for (const wallet of wallets) {
        totals[wallet.currency] =
          (totals[wallet.currency] ?? 0) + (walletBalances.get(wallet.id) ?? 0);
      }
      if (extraBaseDeduction > 0) {
        totals[baseCurrency] = (totals[baseCurrency] ?? 0) - extraBaseDeduction;
      }
      for (const cur of Object.keys(totals)) {
        totals[cur] = round2(totals[cur]);
      }
      return totals;
    };

    const pointSeries: ProjectionPoint[] = points.map((date) => {
      const pointBalances = new Map(balances);

      if (date > today) {
        for (const occurrence of futureOccurrences) {
          if (occurrence.dueDate > date) continue;

          const amount = Number(occurrence.rule.amount);
          if (occurrence.rule.fromWalletId) {
            pointBalances.set(
              occurrence.rule.fromWalletId,
              (pointBalances.get(occurrence.rule.fromWalletId) ?? 0) - amount,
            );
          }
          if (occurrence.rule.toWalletId) {
            pointBalances.set(
              occurrence.rule.toWalletId,
              (pointBalances.get(occurrence.rule.toWalletId) ?? 0) + amount,
            );
          }
        }
      }

      const elapsedDays = Math.max(0, daysBetweenDateKeys(today, date));
      const everydayDeduction =
        everydayPerMonth > 0 && elapsedDays > 0
          ? elapsedDays * dailyEverydayRate
          : 0;

      let extraBaseDeduction = 0;
      if (everydayDeduction > 0) {
        if (defaultSpendWallet) {
          pointBalances.set(
            defaultSpendWallet.id,
            (pointBalances.get(defaultSpendWallet.id) ?? 0) - everydayDeduction,
          );
        } else if (
          wallets.some((w) => w.currency === baseCurrency) ||
          wallets.length > 0
        ) {
          extraBaseDeduction = everydayDeduction;
        }
      }

      return {
        date,
        label: this.formatProjectionLabel(date, unit, count),
        totals: totalsByCurrency(pointBalances, extraBaseDeduction),
      };
    });

    return {
      points: pointSeries,
      assumptions: {
        currency: baseCurrency,
        incomePerMonth,
        billsPerMonth,
        everydayPerMonth,
        netPerMonth,
      },
    };
  }

  async create(userId: string, dto: CreatePlannedTransactionDto) {
    this.validatePlannedDto(dto);

    const scheduleDays = this.buildScheduleDays(dto);
    const amount = new Prisma.Decimal(dto.amount);

    if (dto.type === 'income') {
      await this.ensureWalletOwnership(userId, dto.toWalletId!);
    }
    if (dto.type === 'expense') {
      await this.ensureWalletOwnership(userId, dto.fromWalletId!);
    }
    if (dto.type === 'transfer') {
      await this.ensureTransferWallets(
        userId,
        dto.fromWalletId!,
        dto.toWalletId!,
      );
    }

    const category = await this.validateRuleCategory(
      userId,
      dto.category,
      dto.type,
    );
    const autoPost = dto.autoPost ?? true;

    const rule = await this.prisma.plannedTransaction.create({
      data: {
        userId,
        type: dto.type,
        category,
        autoPost,
        amount,
        note: dto.note,
        fromWalletId:
          dto.type === 'expense' || dto.type === 'transfer'
            ? dto.fromWalletId
            : null,
        toWalletId:
          dto.type === 'income' || dto.type === 'transfer'
            ? dto.toWalletId
            : null,
        kind: dto.kind,
        scheduledDate:
          dto.kind === 'scheduled' && dto.scheduledDate
            ? parseDateKey(dto.scheduledDate)
            : null,
        frequency: dto.kind === 'recurring' ? dto.frequency : null,
        scheduleDays: scheduleDays ?? Prisma.JsonNull,
        startDate:
          dto.kind === 'recurring' && dto.startDate
            ? parseDateKey(dto.startDate)
            : dto.kind === 'recurring'
              ? parseDateKey(todayDateKey())
              : null,
        endDate:
          dto.kind === 'recurring' && dto.endDate
            ? parseDateKey(dto.endDate)
            : null,
        active: true,
      },
      include: this.include,
    });

    await this.materializeDue(userId);

    return this.serializeRule(rule);
  }

  async update(
    userId: string,
    plannedId: string,
    dto: UpdatePlannedTransactionDto,
  ) {
    const existing = await this.ensureOwnership(userId, plannedId);

    if (dto.scheduledDate && existing.kind !== 'scheduled') {
      throw new BadRequestException(
        'scheduledDate only applies to scheduled transactions',
      );
    }

    const existingType = existing.type as TransactionType;
    const nextFromWalletId =
      dto.fromWalletId !== undefined ? dto.fromWalletId : existing.fromWalletId;
    const nextToWalletId =
      dto.toWalletId !== undefined ? dto.toWalletId : existing.toWalletId;

    if (dto.fromWalletId !== undefined || dto.toWalletId !== undefined) {
      if (existingType === 'income') {
        if (!nextToWalletId) {
          throw new BadRequestException('toWalletId required for income');
        }
        await this.ensureWalletOwnership(userId, nextToWalletId);
      } else if (existingType === 'expense') {
        if (!nextFromWalletId) {
          throw new BadRequestException('fromWalletId required for expense');
        }
        await this.ensureWalletOwnership(userId, nextFromWalletId);
      } else if (existingType === 'transfer') {
        if (!nextFromWalletId || !nextToWalletId) {
          throw new BadRequestException(
            'fromWalletId and toWalletId required for transfer',
          );
        }
        await this.ensureTransferWallets(
          userId,
          nextFromWalletId,
          nextToWalletId,
        );
      }
    }

    let nextCategory: string | null | undefined;
    if (dto.category !== undefined) {
      nextCategory = await this.validateRuleCategory(
        userId,
        dto.category,
        existingType,
      );
    }

    const nextFrequency = dto.frequency ?? existing.frequency;
    const scheduleDays =
      existing.kind === 'recurring'
        ? this.buildScheduleDaysFromUpdate(nextFrequency, dto)
        : undefined;

    const rule = await this.prisma.plannedTransaction.update({
      where: { id: plannedId },
      data: {
        ...(dto.amount !== undefined && {
          amount: new Prisma.Decimal(dto.amount),
        }),
        ...(dto.note !== undefined && { note: dto.note }),
        ...(nextCategory !== undefined && { category: nextCategory }),
        ...(dto.autoPost !== undefined && { autoPost: dto.autoPost }),
        ...(dto.fromWalletId !== undefined && {
          fromWalletId:
            existingType === 'expense' || existingType === 'transfer'
              ? dto.fromWalletId
              : null,
        }),
        ...(dto.toWalletId !== undefined && {
          toWalletId:
            existingType === 'income' || existingType === 'transfer'
              ? dto.toWalletId
              : null,
        }),
        ...(dto.active !== undefined && { active: dto.active }),
        ...(dto.scheduledDate !== undefined && {
          scheduledDate: parseDateKey(dto.scheduledDate),
        }),
        ...(dto.frequency !== undefined && { frequency: dto.frequency }),
        ...(scheduleDays !== undefined &&
          scheduleDays !== null && {
            scheduleDays,
          }),
        ...(dto.startDate !== undefined && {
          startDate: parseDateKey(dto.startDate),
        }),
        ...(dto.endDate !== undefined && {
          endDate: dto.endDate ? parseDateKey(dto.endDate) : null,
        }),
      },
      include: this.include,
    });

    await this.materializeDue(userId);

    return this.serializeRule(rule);
  }

  async remove(userId: string, plannedId: string) {
    await this.ensureOwnership(userId, plannedId);
    await this.prisma.plannedTransaction.delete({ where: { id: plannedId } });
  }

  async receiveOccurrence(
    userId: string,
    plannedId: string,
    dueDate: string,
    dto: ReceiveOccurrenceDto = {},
  ) {
    const rule = await this.ensureOwnership(userId, plannedId);

    if (!isValidIsoDateKey(dueDate)) {
      throw new BadRequestException(
        'Invalid dueDate format (expected YYYY-MM-DD)',
      );
    }

    const dueDateValue = parseDateKey(dueDate);
    const existing = await this.prisma.plannedOccurrence.findUnique({
      where: {
        plannedTransactionId_dueDate: {
          plannedTransactionId: rule.id,
          dueDate: dueDateValue,
        },
      },
      include: {
        transaction: {
          include: {
            fromWallet: { select: { id: true, name: true, currency: true } },
            toWallet: { select: { id: true, name: true, currency: true } },
          },
        },
      },
    });

    if (existing?.transactionId && existing.transaction) {
      return {
        idempotent: true,
        occurrence: {
          id: existing.id,
          plannedTransactionId: existing.plannedTransactionId,
          dueDate: formatDateKeyUtc(existing.dueDate),
          transactionId: existing.transactionId,
          skippedAt: null,
        },
        transaction: {
          ...existing.transaction,
          amount: existing.transaction.amount.toString(),
        },
      };
    }

    const matchesSchedule = generateOccurrenceDates(
      { ...this.toRuleInput(rule), active: true },
      dueDate,
      dueDate,
    ).includes(dueDate);

    if (!existing && !matchesSchedule) {
      throw new BadRequestException(
        `Occurrence date "${dueDate}" does not match rule schedule`,
      );
    }

    const today = todayDateKey();
    const txDateKey = dto.date ?? today;
    if (!isValidIsoDateKey(txDateKey)) {
      throw new BadRequestException('Invalid date format');
    }
    if (txDateKey > today) {
      throw new BadRequestException('Transaction date cannot be in the future');
    }

    const amountValue =
      dto.amount !== undefined ? new Prisma.Decimal(dto.amount) : rule.amount;
    if (amountValue.lessThan(new Prisma.Decimal('0.01'))) {
      throw new BadRequestException('Amount must be at least 0.01');
    }

    const ruleType = rule.type as TransactionType;
    let fromWalletId = rule.fromWalletId;
    let toWalletId = rule.toWalletId;

    if (ruleType === 'income') {
      toWalletId = dto.walletId ?? rule.toWalletId;
      if (!toWalletId) {
        throw new BadRequestException('walletId is required for income');
      }
      await this.ensureWalletOwnership(userId, toWalletId);
      fromWalletId = null;
    } else if (ruleType === 'expense') {
      fromWalletId = dto.walletId ?? rule.fromWalletId;
      if (!fromWalletId) {
        throw new BadRequestException('walletId is required for expense');
      }
      await this.ensureWalletOwnership(userId, fromWalletId);
      toWalletId = null;
    } else {
      toWalletId = dto.walletId ?? rule.toWalletId;
      if (!fromWalletId || !toWalletId) {
        throw new BadRequestException(
          'fromWalletId and toWalletId required for transfer',
        );
      }
      await this.ensureTransferWallets(userId, fromWalletId, toWalletId);
    }

    const category = await this.resolveOccurrenceCategory(
      userId,
      rule.category,
      ruleType,
    );
    const note = dto.note !== undefined ? dto.note.trim() || null : rule.note;
    const txDate = parseDateKey(txDateKey);

    try {
      return await this.prisma.$transaction(async (prisma) => {
        const current = await prisma.plannedOccurrence.findUnique({
          where: {
            plannedTransactionId_dueDate: {
              plannedTransactionId: rule.id,
              dueDate: dueDateValue,
            },
          },
          include: {
            transaction: {
              include: {
                fromWallet: {
                  select: { id: true, name: true, currency: true },
                },
                toWallet: { select: { id: true, name: true, currency: true } },
              },
            },
          },
        });

        if (current?.transactionId && current.transaction) {
          return {
            idempotent: true,
            occurrence: {
              id: current.id,
              plannedTransactionId: current.plannedTransactionId,
              dueDate: formatDateKeyUtc(current.dueDate),
              transactionId: current.transactionId,
              skippedAt: null,
            },
            transaction: {
              ...current.transaction,
              amount: current.transaction.amount.toString(),
            },
          };
        }

        const transaction = await prisma.transaction.create({
          data: {
            userId,
            type: rule.type,
            amount: amountValue,
            category,
            excludeFromFlex: false,
            isAdjustment: false,
            date: txDate,
            note,
            fromWalletId,
            toWalletId,
          },
          include: {
            fromWallet: { select: { id: true, name: true, currency: true } },
            toWallet: { select: { id: true, name: true, currency: true } },
          },
        });

        const occurrence = await prisma.plannedOccurrence.upsert({
          where: {
            plannedTransactionId_dueDate: {
              plannedTransactionId: rule.id,
              dueDate: dueDateValue,
            },
          },
          create: {
            plannedTransactionId: rule.id,
            dueDate: dueDateValue,
            transactionId: transaction.id,
            skippedAt: null,
          },
          update: {
            transactionId: transaction.id,
            skippedAt: null,
          },
        });

        return {
          idempotent: false,
          occurrence: {
            id: occurrence.id,
            plannedTransactionId: occurrence.plannedTransactionId,
            dueDate: formatDateKeyUtc(occurrence.dueDate),
            transactionId: transaction.id,
            skippedAt: null,
          },
          transaction: {
            ...transaction,
            amount: transaction.amount.toString(),
          },
        };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const settled = await this.prisma.plannedOccurrence.findUnique({
          where: {
            plannedTransactionId_dueDate: {
              plannedTransactionId: rule.id,
              dueDate: dueDateValue,
            },
          },
          include: {
            transaction: {
              include: {
                fromWallet: {
                  select: { id: true, name: true, currency: true },
                },
                toWallet: { select: { id: true, name: true, currency: true } },
              },
            },
          },
        });
        if (settled?.transactionId && settled.transaction) {
          return {
            idempotent: true,
            occurrence: {
              id: settled.id,
              plannedTransactionId: settled.plannedTransactionId,
              dueDate: formatDateKeyUtc(settled.dueDate),
              transactionId: settled.transactionId,
              skippedAt: null,
            },
            transaction: {
              ...settled.transaction,
              amount: settled.transaction.amount.toString(),
            },
          };
        }
      }
      throw error;
    }
  }

  async skipOccurrence(userId: string, plannedId: string, dueDate: string) {
    const rule = await this.ensureOwnership(userId, plannedId);

    if (!isValidIsoDateKey(dueDate)) {
      throw new BadRequestException(
        'Invalid dueDate format (expected YYYY-MM-DD)',
      );
    }

    const dueDateValue = parseDateKey(dueDate);
    const existing = await this.prisma.plannedOccurrence.findUnique({
      where: {
        plannedTransactionId_dueDate: {
          plannedTransactionId: rule.id,
          dueDate: dueDateValue,
        },
      },
    });

    if (existing?.transactionId) {
      throw new BadRequestException('Occurrence has already been received');
    }

    const matchesSchedule = generateOccurrenceDates(
      { ...this.toRuleInput(rule), active: true },
      dueDate,
      dueDate,
    ).includes(dueDate);

    if (!existing && !matchesSchedule) {
      throw new BadRequestException(
        `Occurrence date "${dueDate}" does not match rule schedule`,
      );
    }

    const skippedAt = existing?.skippedAt ?? new Date();
    const occurrence = await this.prisma.plannedOccurrence.upsert({
      where: {
        plannedTransactionId_dueDate: {
          plannedTransactionId: rule.id,
          dueDate: dueDateValue,
        },
      },
      create: {
        plannedTransactionId: rule.id,
        dueDate: dueDateValue,
        transactionId: null,
        skippedAt,
      },
      update: {
        skippedAt,
      },
    });

    return {
      id: occurrence.id,
      plannedTransactionId: occurrence.plannedTransactionId,
      dueDate: formatDateKeyUtc(occurrence.dueDate),
      transactionId: occurrence.transactionId,
      skippedAt: occurrence.skippedAt,
    };
  }

  /**
   * Centralized ±7-day auto-link for new non-adjustment income transactions.
   * Mirrors `gridlife._auto_link_income` in PostgreSQL.
   */
  async autoLinkExpectedIncome(
    userId: string,
    params: {
      transactionId: string;
      txDateKey: string;
      category: string;
      toWalletId: string;
      isAdjustment?: boolean;
    },
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<AutoLinkMatch | null> {
    if (params.isAdjustment) {
      return null;
    }

    const rules = await db.plannedTransaction.findMany({
      where: {
        userId,
        active: true,
        type: 'income',
        autoPost: false,
        toWalletId: params.toWalletId,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        occurrences: {
          select: {
            id: true,
            dueDate: true,
            transactionId: true,
            skippedAt: true,
          },
        },
      },
    });

    if (rules.length === 0) {
      return null;
    }

    const match = findEarliestAutoLinkOccurrence({
      rules: rules.map((rule) => {
        const input = this.toRuleInput(rule);
        return {
          ...input,
          note: rule.note,
          category: rule.category,
          autoPost: rule.autoPost,
          toWalletId: rule.toWalletId,
          createdAt: rule.createdAt,
          resolvedDates: new Set(
            rule.occurrences
              .filter((o) => o.transactionId !== null || o.skippedAt !== null)
              .map((o) => formatDateKeyUtc(o.dueDate)),
          ),
        };
      }),
      txDateKey: params.txDateKey,
      category: params.category,
      toWalletId: params.toWalletId,
      isAdjustment: params.isAdjustment,
    });

    if (!match) {
      return null;
    }

    const dueDateValue = parseDateKey(match.dueDate);
    const existing = await db.plannedOccurrence.findUnique({
      where: {
        plannedTransactionId_dueDate: {
          plannedTransactionId: match.plannedTransactionId,
          dueDate: dueDateValue,
        },
      },
    });

    if (existing) {
      if (existing.transactionId !== null || existing.skippedAt !== null) {
        return null;
      }
      await db.plannedOccurrence.update({
        where: { id: existing.id },
        data: {
          transactionId: params.transactionId,
          skippedAt: null,
        },
      });
      return match;
    }

    try {
      await db.plannedOccurrence.create({
        data: {
          plannedTransactionId: match.plannedTransactionId,
          dueDate: dueDateValue,
          transactionId: params.transactionId,
          skippedAt: null,
        },
      });
      return match;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return null;
      }
      throw error;
    }
  }

  async computeTrailing90DayEverydaySpend(
    userId: string,
    baseCurrency: string,
    refDateKey: string,
  ): Promise<number> {
    if (!this.prisma.transaction?.findMany) {
      return 0;
    }

    const windowStart = parseDateKey(addDaysToDateKey(refDateKey, -89));
    const windowEnd = parseDateKey(refDateKey);

    const [expenses, categories] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          userId,
          type: 'expense',
          isAdjustment: false,
          excludeFromFlex: false,
          date: { gte: windowStart, lte: windowEnd },
          occurrence: { is: null },
        },
        select: {
          amount: true,
          category: true,
          fromWallet: { select: { currency: true } },
        },
      }),
      this.prisma.category?.findMany?.({
        where: { userId },
        select: { slug: true, countsTowardBudget: true },
      }) ?? Promise.resolve([]),
    ]);

    const countsBySlug = new Map(
      categories.map((c) => [c.slug, c.countsTowardBudget]),
    );

    let sum = 0;
    for (const tx of expenses) {
      const cur = tx.fromWallet?.currency ?? baseCurrency;
      if (cur !== baseCurrency) continue;
      if ((countsBySlug.get(tx.category) ?? true) !== true) continue;
      sum += Number(tx.amount);
    }

    return round2(sum);
  }

  async materializeDue(userId: string) {
    const pending = this.materializeLocks.get(userId);
    const run = (pending ?? Promise.resolve()).then(() =>
      this.runMaterializeDue(userId),
    );
    this.materializeLocks.set(userId, run);

    try {
      await run;
    } finally {
      if (this.materializeLocks.get(userId) === run) {
        this.materializeLocks.delete(userId);
      }
    }
  }

  private async runMaterializeDue(userId: string) {
    const rules = await this.prisma.plannedTransaction.findMany({
      where: { userId, active: true },
      include: {
        occurrences: { select: { dueDate: true } },
      },
    });

    const today = todayDateKey();
    const earliest = '1970-01-01';
    const lastSyncByWallet = await this.latestAdjustmentDateByWallet(userId);

    for (const rule of rules) {
      if (rule.autoPost === false) {
        continue;
      }

      const postedDates = new Set(
        rule.occurrences.map((occurrence) =>
          formatDateKeyUtc(occurrence.dueDate),
        ),
      );

      const input = this.toRuleInput({
        ...rule,
        scheduleDays: rule.scheduleDays,
      });

      const dueDates = generateOccurrenceDates(input, earliest, today).filter(
        (dueDate) => !postedDates.has(dueDate),
      );

      // A balance sync (adjustment) already reflects everything up to its
      // date, so a due date on or before the wallet's latest sync is marked
      // skipped instead of being back-filled. Otherwise editing a rule's
      // schedule (or a late first read) would double-count money that the
      // sync already captured.
      const syncCutoff = [rule.fromWalletId, rule.toWalletId]
        .map((walletId) => (walletId ? lastSyncByWallet.get(walletId) : null))
        .filter((d): d is string => !!d)
        .sort()
        .pop();

      for (const dueDate of dueDates) {
        if (syncCutoff && dueDate <= syncCutoff) {
          await this.skipOccurrenceBeforeSync(rule.id, dueDate);
          continue;
        }
        await this.postOccurrence(userId, rule, dueDate);
      }
    }
  }

  /** Latest adjustment (balance sync) date per wallet, as YYYY-MM-DD keys. */
  private async latestAdjustmentDateByWallet(
    userId: string,
  ): Promise<Map<string, string>> {
    const adjustments = await this.prisma.transaction.findMany({
      where: { userId, isAdjustment: true },
      select: { date: true, fromWalletId: true, toWalletId: true },
    });

    const latest = new Map<string, string>();
    for (const adjustment of adjustments) {
      const dateKey = formatDateKeyUtc(adjustment.date);
      for (const walletId of [adjustment.fromWalletId, adjustment.toWalletId]) {
        if (!walletId) continue;
        const current = latest.get(walletId);
        if (!current || dateKey > current) {
          latest.set(walletId, dateKey);
        }
      }
    }
    return latest;
  }

  private async skipOccurrenceBeforeSync(ruleId: string, dueDate: string) {
    try {
      await this.prisma.plannedOccurrence.create({
        data: {
          plannedTransactionId: ruleId,
          dueDate: parseDateKey(dueDate),
          skippedAt: new Date(),
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
    }
  }

  private async postOccurrence(
    userId: string,
    rule: Prisma.PlannedTransactionGetPayload<{
      include: { occurrences: { select: { dueDate: true } } };
    }>,
    dueDate: string,
  ) {
    const dueDateValue = parseDateKey(dueDate);
    const fallbackCategory =
      rule.type === 'expense'
        ? 'bills'
        : rule.type === 'income'
          ? 'income'
          : 'other';
    const category = rule.category?.trim().toLowerCase() || fallbackCategory;

    try {
      await this.prisma.$transaction(async (prisma) => {
        const existing = await prisma.plannedOccurrence.findUnique({
          where: {
            plannedTransactionId_dueDate: {
              plannedTransactionId: rule.id,
              dueDate: dueDateValue,
            },
          },
        });

        if (existing) {
          return;
        }

        const transaction = await prisma.transaction.create({
          data: {
            userId,
            type: rule.type,
            amount: rule.amount,
            category,
            isAdjustment: false,
            date: dueDateValue,
            note: rule.note,
            fromWalletId: rule.fromWalletId,
            toWalletId: rule.toWalletId,
          },
        });

        await prisma.plannedOccurrence.create({
          data: {
            plannedTransactionId: rule.id,
            dueDate: dueDateValue,
            transactionId: transaction.id,
          },
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return;
      }
      // Not enough in the wallet: leave the occurrence unposted so a later
      // read posts it once the wallet is funded, instead of failing the read.
      if (isWalletNegativeError(error)) {
        return;
      }

      throw error;
    }
  }

  private async validateRuleCategory(
    userId: string,
    rawSlug: string | null | undefined,
    txType: TransactionType,
  ): Promise<string | null> {
    if (rawSlug == null || rawSlug.trim() === '') {
      return null;
    }
    if (this.categoriesService) {
      return this.categoriesService.validateOptionalPlannedCategory(
        userId,
        rawSlug,
        txType,
      );
    }
    return rawSlug.trim().toLowerCase();
  }

  private async resolveOccurrenceCategory(
    userId: string,
    ruleCategory: string | null,
    txType: TransactionType,
  ): Promise<string> {
    const fallback =
      txType === 'income' ? 'income' : txType === 'expense' ? 'bills' : 'other';

    if (ruleCategory && ruleCategory.trim() !== '') {
      const slug = ruleCategory.trim().toLowerCase();
      if (this.prisma.category?.findUnique) {
        const found = await this.prisma.category.findUnique({
          where: { userId_slug: { userId, slug } },
          select: { slug: true },
        });
        if (found) {
          return found.slug;
        }
      } else {
        return slug;
      }
    }

    if (this.categoriesService) {
      const requiredKind =
        txType === 'income'
          ? 'income'
          : txType === 'expense'
            ? 'expense'
            : undefined;
      return this.categoriesService.resolveValidSlug(
        userId,
        undefined,
        fallback,
        requiredKind,
      );
    }

    return fallback;
  }

  private validatePlannedDto(dto: CreatePlannedTransactionDto) {
    if (dto.kind === 'scheduled') {
      if (
        !dto.scheduledDate ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dto.scheduledDate)
      ) {
        throw new BadRequestException('scheduledDate is required');
      }
      const today = todayDateKey();
      if (dto.scheduledDate <= today) {
        throw new BadRequestException(
          'Scheduled transactions must be dated in the future',
        );
      }
      return;
    }

    if (!dto.frequency) {
      throw new BadRequestException(
        'frequency is required for recurring transactions',
      );
    }

    if (
      dto.frequency === 'weekly' &&
      (!dto.weeklyDays || dto.weeklyDays.length === 0)
    ) {
      throw new BadRequestException('Select at least one weekday');
    }

    if (
      dto.frequency === 'monthly' &&
      (!dto.monthlyDays || dto.monthlyDays.length === 0)
    ) {
      throw new BadRequestException('Select at least one day of the month');
    }

    if (
      dto.frequency === 'yearly' &&
      (!dto.yearlyDays || dto.yearlyDays.length === 0)
    ) {
      throw new BadRequestException('Select at least one yearly date');
    }

    if (dto.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(dto.startDate)) {
      throw new BadRequestException('Invalid startDate format');
    }

    if (dto.endDate && !/^\d{4}-\d{2}-\d{2}$/.test(dto.endDate)) {
      throw new BadRequestException('Invalid endDate format');
    }
  }

  private buildScheduleDays(
    dto: CreatePlannedTransactionDto,
  ): ScheduleDays | null {
    if (dto.kind !== 'recurring') return null;

    if (dto.frequency === 'weekly') {
      return {
        weekly: [...new Set(dto.weeklyDays ?? [])].sort((a, b) => a - b),
      };
    }

    if (dto.frequency === 'monthly') {
      return {
        monthly: [...new Set(dto.monthlyDays ?? [])].sort((a, b) => a - b),
      };
    }

    return {
      yearly: (dto.yearlyDays ?? []).map((entry) => ({
        month: entry.month,
        day: entry.day,
      })),
    };
  }

  private buildScheduleDaysFromUpdate(
    frequency: string | null,
    dto: UpdatePlannedTransactionDto,
  ): ScheduleDays | null {
    if (frequency === 'weekly' && dto.weeklyDays) {
      return { weekly: [...new Set(dto.weeklyDays)].sort((a, b) => a - b) };
    }

    if (frequency === 'monthly' && dto.monthlyDays) {
      return {
        monthly: [...new Set(dto.monthlyDays)].sort((a, b) => a - b),
      };
    }

    if (frequency === 'yearly' && dto.yearlyDays) {
      return {
        yearly: dto.yearlyDays.map((entry) => ({
          month: entry.month,
          day: entry.day,
        })),
      };
    }

    return null;
  }

  toRuleInput(rule: {
    id: string;
    kind: string;
    type: string;
    amount: Prisma.Decimal | number;
    scheduledDate: Date | string | null;
    frequency: string | null;
    scheduleDays: Prisma.JsonValue | ScheduleDays | null;
    startDate: Date | string | null;
    endDate: Date | string | null;
    active: boolean;
    createdAt?: Date;
  }) {
    return {
      id: rule.id,
      kind: rule.kind as PlannedKind,
      type: rule.type as TransactionType,
      amount: Number(rule.amount),
      scheduledDate: rule.scheduledDate
        ? typeof rule.scheduledDate === 'string'
          ? rule.scheduledDate
          : formatDateKeyUtc(rule.scheduledDate)
        : null,
      frequency: rule.frequency as PlannedFrequency | null,
      scheduleDays: (rule.scheduleDays as ScheduleDays | null) ?? null,
      startDate: rule.startDate
        ? typeof rule.startDate === 'string'
          ? rule.startDate
          : formatDateKeyUtc(rule.startDate)
        : rule.createdAt
          ? formatDateKeyUtc(rule.createdAt)
          : null,
      endDate: rule.endDate
        ? typeof rule.endDate === 'string'
          ? rule.endDate
          : formatDateKeyUtc(rule.endDate)
        : null,
      active: rule.active,
    };
  }

  private serializeRule(rule: PlannedWithWallets) {
    return {
      id: rule.id,
      type: rule.type,
      category: rule.category,
      autoPost: rule.autoPost,
      amount: rule.amount.toString(),
      note: rule.note,
      fromWalletId: rule.fromWalletId,
      toWalletId: rule.toWalletId,
      kind: rule.kind,
      scheduledDate: rule.scheduledDate
        ? formatDateKeyUtc(rule.scheduledDate)
        : null,
      frequency: rule.frequency,
      scheduleDays: rule.scheduleDays,
      startDate: rule.startDate ? formatDateKeyUtc(rule.startDate) : null,
      endDate: rule.endDate ? formatDateKeyUtc(rule.endDate) : null,
      active: rule.active,
      createdAt: rule.createdAt,
      fromWallet: rule.fromWallet,
      toWallet: rule.toWallet,
    };
  }

  private formatProjectionLabel(
    date: string,
    unit: 'week' | 'month' | 'year',
    count: number,
  ) {
    const parsed = parseDateKey(date);

    if (unit === 'year' || (unit === 'month' && count > 1)) {
      const options: Intl.DateTimeFormatOptions = {
        month: 'short',
        timeZone: 'UTC',
      };
      if (unit === 'year' && count > 1) {
        options.year = '2-digit';
      }
      return parsed.toLocaleDateString(undefined, options);
    }

    if (unit === 'month') {
      return parsed.toLocaleDateString(undefined, {
        day: 'numeric',
        timeZone: 'UTC',
      });
    }

    if (count === 1) {
      return parsed.toLocaleDateString(undefined, {
        weekday: 'short',
        timeZone: 'UTC',
      });
    }

    return parsed.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }

  private async getWalletBalances(userId: string) {
    const [wallets, incomingGroups, outgoingGroups] = await Promise.all([
      this.prisma.wallet.findMany({
        where: { userId },
        select: { id: true, name: true, currency: true },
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
        balance: incoming.minus(outgoing).toString(),
      };
    });
  }

  private readonly include = {
    fromWallet: { select: { id: true, name: true, currency: true } },
    toWallet: { select: { id: true, name: true, currency: true } },
    occurrences: {
      select: { dueDate: true, transactionId: true, skippedAt: true },
    },
  } as const;

  private async ensureOwnership(userId: string, plannedId: string) {
    const rule = await this.prisma.plannedTransaction.findUnique({
      where: { id: plannedId },
    });

    if (!rule) {
      throw new NotFoundException('Planned transaction not found');
    }

    if (rule.userId !== userId) {
      throw new ForbiddenException();
    }

    return rule;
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

  private async ensureTransferWallets(
    userId: string,
    fromWalletId: string,
    toWalletId: string,
  ) {
    if (fromWalletId === toWalletId) {
      throw new BadRequestException('Cannot transfer to the same wallet');
    }

    const fromWallet = await this.ensureWalletOwnership(userId, fromWalletId);
    const toWallet = await this.ensureWalletOwnership(userId, toWalletId);

    if (fromWallet.currency !== toWallet.currency) {
      throw new BadRequestException(
        'Transfers require wallets with the same currency',
      );
    }
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002') ||
    (typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: string }).code === 'P2002')
  );
}
