import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Budget } from '@prisma/client';
import {
  BUDGET_PERIODS,
  isValidIsoDateKey,
  type BudgetPeriod,
} from '../common/budget-period.utils';
import { formatDateKeyUtc, parseDateKey } from '../common/date.utils';
import { PlannedTransactionsService } from '../planned-transactions/planned-transactions.service';
import { PrismaService } from '../prisma.service';
import {
  computeBudgetMetrics,
  computeFlexBudgetSummary,
  doesExpenseMatchBudget,
  resolveBudgetWindow,
  resolveTodayInUserTimezone,
  type BudgetExpenseCandidate,
  type BudgetItemPeriod,
  type BudgetStatus,
  type FlexBudgetSummary,
} from './budgets.utils';
import {
  CreateBudgetDto,
  ReorderBudgetsDto,
  UpdateBudgetDto,
} from './dto/budget.dto';

export interface SerializedBudgetTransaction {
  id: string;
  userId: string;
  fromWalletId: string | null;
  toWalletId: string | null;
  budgetId: string | null;
  amount: string;
  type: string;
  category: string;
  excludeFromFlex: boolean;
  isAdjustment: boolean;
  note: string | null;
  date: string;
  createdAt: string;
  fromWallet: { id: string; name: string; currency: string } | null;
  toWallet: { id: string; name: string; currency: string } | null;
  budget: { id: string; name: string; color: string; icon: string } | null;
}

export interface BudgetSummaryItem {
  id: string;
  userId: string;
  name: string;
  amount: number;
  period: BudgetItemPeriod;
  startDate: string | null;
  endDate: string | null;
  categories: string[];
  color: string;
  icon: string;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
  spent: number;
  left: number;
  pct: number;
  window: { start: string; end: string };
  daysLeft: number;
  perDayLeft: number;
  status: BudgetStatus;
  ended: boolean;
  recentTransactions: SerializedBudgetTransaction[];
}

export interface BudgetsOverviewResponse {
  currency: string;
  today: string;
  flex: FlexBudgetSummary | null;
  budgets: BudgetSummaryItem[];
}

export interface BudgetImpactItem {
  budgetId: string;
  name: string;
  spentAfter: number;
  amount: number;
  status: BudgetStatus;
}

function normalizeUserBudgetPeriod(raw?: string | null): BudgetPeriod {
  const trimmed = raw?.trim() || 'monthly';
  return (BUDGET_PERIODS as readonly string[]).includes(trimmed)
    ? (trimmed as BudgetPeriod)
    : 'monthly';
}

@Injectable()
export class BudgetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plannedTransactionsService: PlannedTransactionsService,
  ) {}

  async findAll(
    userId: string,
    options?: { includeArchived?: boolean; date?: string },
  ): Promise<BudgetsOverviewResponse> {
    await this.plannedTransactionsService.materializeDue(userId);

    const [settings, categories, budgets] = await Promise.all([
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: {
          currency: true,
          timezone: true,
          budgetPeriod: true,
          periodAnchors: true,
          budgetTarget: true,
        },
      }),
      this.prisma.category.findMany({
        where: { userId },
        select: {
          slug: true,
          countsTowardBudget: true,
        },
      }),
      this.prisma.budget.findMany({
        where: {
          userId,
          ...(options?.includeArchived ? {} : { archivedAt: null }),
        },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const refDateKey = this.resolveRefDateKey(
      settings?.timezone,
      options?.date,
    );
    const currency = settings?.currency?.trim() || 'USD';
    const userBudgetPeriod = normalizeUserBudgetPeriod(settings?.budgetPeriod);
    const userPeriodAnchors = settings?.periodAnchors ?? [1];
    const budgetTarget =
      settings?.budgetTarget != null ? Number(settings.budgetTarget) : null;

    const windowsByBudgetId = new Map(
      budgets.map((b) => [
        b.id,
        resolveBudgetWindow({
          refDateKey,
          period: b.period as BudgetItemPeriod,
          startDate: b.startDate ? formatDateKeyUtc(b.startDate) : null,
          endDate: b.endDate ? formatDateKeyUtc(b.endDate) : null,
          userBudgetPeriod,
          userPeriodAnchors,
        }),
      ]),
    );

    const prelimFlex = computeFlexBudgetSummary({
      refDateKey,
      budgetPeriod: userBudgetPeriod,
      periodAnchors: userPeriodAnchors,
      budgetTarget,
      expenses: [],
      countsTowardBudgetBySlug: new Map(),
    });

    const allStarts: string[] = [];
    const allEnds: string[] = [];
    if (prelimFlex) {
      allStarts.push(prelimFlex.window.start);
      allEnds.push(prelimFlex.window.end);
    }
    for (const win of windowsByBudgetId.values()) {
      allStarts.push(win.start);
      allEnds.push(win.end);
    }

    let minStart: string | null = null;
    let maxEnd: string | null = null;
    for (const s of allStarts) {
      if (minStart === null || s < minStart) minStart = s;
    }
    for (const e of allEnds) {
      if (maxEnd === null || e > maxEnd) maxEnd = e;
    }

    const rawTransactions =
      minStart !== null && maxEnd !== null
        ? await this.prisma.transaction.findMany({
            where: {
              userId,
              type: 'expense',
              isAdjustment: false,
              date: {
                gte: parseDateKey(minStart),
                lte: parseDateKey(maxEnd),
              },
            },
            orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
            include: {
              fromWallet: { select: { id: true, name: true, currency: true } },
              toWallet: { select: { id: true, name: true, currency: true } },
              budget: {
                select: { id: true, name: true, color: true, icon: true },
              },
              occurrence: { select: { id: true } },
            },
          })
        : [];

    const candidates: Array<{
      candidate: BudgetExpenseCandidate;
      serialized: SerializedBudgetTransaction;
    }> = rawTransactions.map((tx) => {
      const dateKey = formatDateKeyUtc(tx.date);
      return {
        candidate: {
          id: tx.id,
          type: tx.type,
          amount: Number(tx.amount),
          dateKey,
          category: tx.category,
          budgetId: tx.budgetId,
          isAdjustment: tx.isAdjustment,
          excludeFromFlex: tx.excludeFromFlex,
          hasOccurrence: tx.occurrence !== null,
        },
        serialized: {
          id: tx.id,
          userId: tx.userId,
          fromWalletId: tx.fromWalletId,
          toWalletId: tx.toWalletId,
          budgetId: tx.budgetId,
          amount: tx.amount.toString(),
          type: tx.type,
          category: tx.category,
          excludeFromFlex: tx.excludeFromFlex,
          isAdjustment: tx.isAdjustment,
          note: tx.note,
          date: tx.date.toISOString(),
          createdAt: tx.createdAt.toISOString(),
          fromWallet: tx.fromWallet,
          toWallet: tx.toWallet,
          budget: tx.budget,
        },
      };
    });

    const countsTowardBudgetBySlug = new Map(
      categories.map((c) => [c.slug, c.countsTowardBudget]),
    );

    const flex = computeFlexBudgetSummary({
      refDateKey,
      budgetPeriod: userBudgetPeriod,
      periodAnchors: userPeriodAnchors,
      budgetTarget,
      expenses: candidates.map((c) => c.candidate),
      countsTowardBudgetBySlug,
    });

    const summaries = budgets.map((budget) => {
      const win = windowsByBudgetId.get(budget.id)!;
      let spentRaw = 0;
      const recentTransactions: SerializedBudgetTransaction[] = [];

      // Note: archived budgets still compute their window metrics when includeArchived=true
      const matchTarget = {
        id: budget.id,
        categories: budget.categories,
        archivedAt: null,
      };

      for (const entry of candidates) {
        if (doesExpenseMatchBudget(entry.candidate, matchTarget, win)) {
          spentRaw += entry.candidate.amount;
          if (recentTransactions.length < 3) {
            recentTransactions.push(entry.serialized);
          }
        }
      }

      const metrics = computeBudgetMetrics({
        amount: Number(budget.amount),
        spent: spentRaw,
        daysLeft: win.daysLeft,
      });

      return this.serializeBudgetSummary(
        budget,
        win,
        metrics,
        recentTransactions,
      );
    });

    return {
      currency,
      today: refDateKey,
      flex,
      budgets: summaries,
    };
  }

  async findTransactions(
    userId: string,
    budgetId: string,
    options?: { cursor?: string; limit?: number },
  ): Promise<{
    window: { start: string; end: string };
    items: SerializedBudgetTransaction[];
    nextCursor: string | null;
  }> {
    await this.plannedTransactionsService.materializeDue(userId);
    const budget = await this.ensureOwnership(userId, budgetId);

    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: {
        timezone: true,
        budgetPeriod: true,
        periodAnchors: true,
      },
    });

    const refDateKey = resolveTodayInUserTimezone(settings?.timezone);
    const win = resolveBudgetWindow({
      refDateKey,
      period: budget.period as BudgetItemPeriod,
      startDate: budget.startDate ? formatDateKeyUtc(budget.startDate) : null,
      endDate: budget.endDate ? formatDateKeyUtc(budget.endDate) : null,
      userBudgetPeriod: normalizeUserBudgetPeriod(settings?.budgetPeriod),
      userPeriodAnchors: settings?.periodAnchors ?? [1],
    });

    const limit = Math.max(1, Math.min(50, options?.limit ?? 20));
    const cursor = options?.cursor?.trim() || undefined;

    if (cursor) {
      const cursorRow = await this.prisma.transaction.findUnique({
        where: { id: cursor },
        select: { id: true, userId: true },
      });
      if (!cursorRow || cursorRow.userId !== userId) {
        throw new BadRequestException('Invalid transaction cursor');
      }
    }

    const matchClauses: Prisma.TransactionWhereInput[] = [
      { budgetId: budget.id },
    ];
    if (budget.categories.length > 0) {
      matchClauses.push({
        budgetId: null,
        category: { in: budget.categories },
      });
    }

    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        type: 'expense',
        isAdjustment: false,
        date: {
          gte: parseDateKey(win.start),
          lte: parseDateKey(win.end),
        },
        OR: matchClauses,
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        fromWallet: { select: { id: true, name: true, currency: true } },
        toWallet: { select: { id: true, name: true, currency: true } },
        budget: { select: { id: true, name: true, color: true, icon: true } },
      },
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore
      ? (pageRows[pageRows.length - 1]?.id ?? null)
      : null;

    return {
      window: { start: win.start, end: win.end },
      items: pageRows.map((tx) => ({
        id: tx.id,
        userId: tx.userId,
        fromWalletId: tx.fromWalletId,
        toWalletId: tx.toWalletId,
        budgetId: tx.budgetId,
        amount: tx.amount.toString(),
        type: tx.type,
        category: tx.category,
        excludeFromFlex: tx.excludeFromFlex,
        isAdjustment: tx.isAdjustment,
        note: tx.note,
        date: tx.date.toISOString(),
        createdAt: tx.createdAt.toISOString(),
        fromWallet: tx.fromWallet,
        toWallet: tx.toWallet,
        budget: tx.budget,
      })),
      nextCursor,
    };
  }

  async create(
    userId: string,
    dto: CreateBudgetDto,
  ): Promise<BudgetSummaryItem> {
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Budget name is required');
    }

    await this.assertUniqueActiveName(userId, name);

    const { startDate, endDate } = this.validateDatesForPeriod(
      dto.period,
      dto.startDate,
      dto.endDate,
    );

    const categories = await this.validateExpenseCategorySlugs(
      userId,
      dto.categories ?? [],
    );

    const agg = await this.prisma.budget.aggregate({
      where: { userId },
      _max: { sortOrder: true },
    });
    const sortOrder = (agg._max.sortOrder ?? -1) + 1;

    const created = await this.prisma.budget.create({
      data: {
        userId,
        name,
        amount: new Prisma.Decimal(dto.amount),
        period: dto.period,
        startDate,
        endDate,
        categories,
        color: dto.color ?? '#00ffff',
        icon: dto.icon ?? 'target',
        sortOrder,
      },
    });

    return this.computeSingleBudgetSummary(userId, created);
  }

  async update(
    userId: string,
    budgetId: string,
    dto: UpdateBudgetDto,
  ): Promise<BudgetSummaryItem> {
    const existing = await this.ensureOwnership(userId, budgetId);

    const nextName = dto.name !== undefined ? dto.name.trim() : existing.name;
    if (!nextName) {
      throw new BadRequestException('Budget name is required');
    }

    const nextArchivedAt =
      dto.archived !== undefined
        ? dto.archived
          ? (existing.archivedAt ?? new Date())
          : null
        : existing.archivedAt;

    if (nextArchivedAt === null) {
      await this.assertUniqueActiveName(userId, nextName, existing.id);
    }

    const nextPeriod = (dto.period ?? existing.period) as BudgetItemPeriod;
    const rawStart =
      dto.startDate !== undefined
        ? dto.startDate
        : existing.startDate
          ? formatDateKeyUtc(existing.startDate)
          : null;
    const rawEnd =
      dto.endDate !== undefined
        ? dto.endDate
        : existing.endDate
          ? formatDateKeyUtc(existing.endDate)
          : null;

    const { startDate, endDate } = this.validateDatesForPeriod(
      nextPeriod,
      rawStart,
      rawEnd,
    );

    let nextCategories = existing.categories;
    if (dto.categories !== undefined) {
      nextCategories = await this.validateExpenseCategorySlugs(
        userId,
        dto.categories,
        existing.categories,
      );
    }

    const updated = await this.prisma.budget.update({
      where: { id: existing.id },
      data: {
        name: nextName,
        ...(dto.amount !== undefined && {
          amount: new Prisma.Decimal(dto.amount),
        }),
        period: nextPeriod,
        startDate,
        endDate,
        categories: nextCategories,
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.icon !== undefined && { icon: dto.icon }),
        ...(dto.sortOrder !== undefined && { sortOrder: dto.sortOrder }),
        archivedAt: nextArchivedAt,
      },
    });

    return this.computeSingleBudgetSummary(userId, updated);
  }

  async reorder(userId: string, dto: ReorderBudgetsDto) {
    const budgets = await this.prisma.budget.findMany({
      where: { userId },
      select: { id: true },
    });
    const ownedIds = new Set(budgets.map((b) => b.id));
    for (const id of dto.budgetIds) {
      if (!ownedIds.has(id)) {
        throw new BadRequestException(`Unknown budget id "${id}"`);
      }
    }

    await this.prisma.$transaction(
      dto.budgetIds.map((id, index) =>
        this.prisma.budget.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );

    return this.findAll(userId, { includeArchived: true });
  }

  async archive(userId: string, budgetId: string): Promise<BudgetSummaryItem> {
    return this.update(userId, budgetId, { archived: true });
  }

  async restore(userId: string, budgetId: string): Promise<BudgetSummaryItem> {
    return this.update(userId, budgetId, { archived: false });
  }

  async validateActiveBudgetId(
    userId: string,
    budgetId: string,
  ): Promise<void> {
    const budget = await this.prisma.budget.findUnique({
      where: { id: budgetId },
      select: { id: true, userId: true, archivedAt: true },
    });
    if (!budget || budget.userId !== userId) {
      throw new BadRequestException('Budget not found');
    }
    if (budget.archivedAt !== null) {
      throw new BadRequestException('Budget is archived');
    }
  }

  async computeBudgetImpactForExpense(
    userId: string,
    tx: {
      dateKey: string;
      category: string;
      budgetId: string | null;
      isAdjustment: boolean;
    },
  ): Promise<BudgetImpactItem[]> {
    if (tx.isAdjustment) {
      return [];
    }

    const [settings, activeBudgets] = await Promise.all([
      this.prisma.userSettings.findUnique({
        where: { userId },
        select: {
          timezone: true,
          budgetPeriod: true,
          periodAnchors: true,
        },
      }),
      this.prisma.budget.findMany({
        where: { userId, archivedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    if (activeBudgets.length === 0) {
      return [];
    }

    const refDateKey = resolveTodayInUserTimezone(settings?.timezone);
    const userBudgetPeriod = normalizeUserBudgetPeriod(settings?.budgetPeriod);
    const userPeriodAnchors = settings?.periodAnchors ?? [1];

    const matched: Array<{
      budget: Budget;
      win: ReturnType<typeof resolveBudgetWindow>;
    }> = [];

    for (const budget of activeBudgets) {
      const win = resolveBudgetWindow({
        refDateKey,
        period: budget.period as BudgetItemPeriod,
        startDate: budget.startDate ? formatDateKeyUtc(budget.startDate) : null,
        endDate: budget.endDate ? formatDateKeyUtc(budget.endDate) : null,
        userBudgetPeriod,
        userPeriodAnchors,
      });

      if (
        doesExpenseMatchBudget(
          {
            type: 'expense',
            isAdjustment: false,
            dateKey: tx.dateKey,
            category: tx.category,
            budgetId: tx.budgetId,
          },
          budget,
          win,
        )
      ) {
        matched.push({ budget, win });
      }
    }

    if (matched.length === 0) {
      return [];
    }

    let minStart = matched[0].win.start;
    let maxEnd = matched[0].win.end;
    for (const m of matched) {
      if (m.win.start < minStart) minStart = m.win.start;
      if (m.win.end > maxEnd) maxEnd = m.win.end;
    }

    const windowTxs = await this.prisma.transaction.findMany({
      where: {
        userId,
        type: 'expense',
        isAdjustment: false,
        date: {
          gte: parseDateKey(minStart),
          lte: parseDateKey(maxEnd),
        },
      },
      select: {
        amount: true,
        date: true,
        category: true,
        budgetId: true,
      },
    });

    const mappedTxs = windowTxs.map((row) => ({
      type: 'expense' as const,
      isAdjustment: false,
      amount: Number(row.amount),
      dateKey: formatDateKeyUtc(row.date),
      category: row.category,
      budgetId: row.budgetId,
    }));

    return matched.map(({ budget, win }) => {
      let spentRaw = 0;
      for (const row of mappedTxs) {
        if (doesExpenseMatchBudget(row, budget, win)) {
          spentRaw += row.amount;
        }
      }
      const metrics = computeBudgetMetrics({
        amount: Number(budget.amount),
        spent: spentRaw,
        daysLeft: win.daysLeft,
      });

      return {
        budgetId: budget.id,
        name: budget.name,
        spentAfter: metrics.spent,
        amount: metrics.amount,
        status: metrics.status,
      };
    });
  }

  private async computeSingleBudgetSummary(
    userId: string,
    budget: Budget,
  ): Promise<BudgetSummaryItem> {
    const overview = await this.findAll(userId, { includeArchived: true });
    const found = overview.budgets.find((b) => b.id === budget.id);
    if (found) {
      return found;
    }

    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { timezone: true, budgetPeriod: true, periodAnchors: true },
    });
    const refDateKey = resolveTodayInUserTimezone(settings?.timezone);
    const win = resolveBudgetWindow({
      refDateKey,
      period: budget.period as BudgetItemPeriod,
      startDate: budget.startDate ? formatDateKeyUtc(budget.startDate) : null,
      endDate: budget.endDate ? formatDateKeyUtc(budget.endDate) : null,
      userBudgetPeriod: normalizeUserBudgetPeriod(settings?.budgetPeriod),
      userPeriodAnchors: settings?.periodAnchors ?? [1],
    });
    const metrics = computeBudgetMetrics({
      amount: Number(budget.amount),
      spent: 0,
      daysLeft: win.daysLeft,
    });
    return this.serializeBudgetSummary(budget, win, metrics, []);
  }

  private serializeBudgetSummary(
    budget: Budget,
    win: ReturnType<typeof resolveBudgetWindow>,
    metrics: ReturnType<typeof computeBudgetMetrics>,
    recentTransactions: SerializedBudgetTransaction[],
  ): BudgetSummaryItem {
    return {
      id: budget.id,
      userId: budget.userId,
      name: budget.name,
      amount: metrics.amount,
      period: budget.period as BudgetItemPeriod,
      startDate: budget.startDate ? formatDateKeyUtc(budget.startDate) : null,
      endDate: budget.endDate ? formatDateKeyUtc(budget.endDate) : null,
      categories: budget.categories,
      color: budget.color,
      icon: budget.icon,
      sortOrder: budget.sortOrder,
      archivedAt: budget.archivedAt ? budget.archivedAt.toISOString() : null,
      createdAt: budget.createdAt.toISOString(),
      spent: metrics.spent,
      left: metrics.left,
      pct: metrics.pct,
      window: { start: win.start, end: win.end },
      daysLeft: win.daysLeft,
      perDayLeft: metrics.perDayLeft,
      status: metrics.status,
      ended: win.ended,
      recentTransactions,
    };
  }

  private resolveRefDateKey(
    timezone?: string | null,
    explicitDate?: string,
  ): string {
    if (explicitDate !== undefined && explicitDate.trim() !== '') {
      const candidate = explicitDate.trim();
      if (!isValidIsoDateKey(candidate)) {
        throw new BadRequestException(
          'Invalid date format (expected YYYY-MM-DD)',
        );
      }
      return candidate;
    }
    return resolveTodayInUserTimezone(timezone);
  }

  private validateDatesForPeriod(
    period: BudgetItemPeriod,
    rawStart?: string | null,
    rawEnd?: string | null,
  ): { startDate: Date | null; endDate: Date | null } {
    if (period !== 'once') {
      return { startDate: null, endDate: null };
    }

    const start = rawStart?.trim() || '';
    const end = rawEnd?.trim() || '';
    if (!isValidIsoDateKey(start) || !isValidIsoDateKey(end)) {
      throw new BadRequestException(
        'startDate and endDate (YYYY-MM-DD) are both required for one-off budgets',
      );
    }
    if (start > end) {
      throw new BadRequestException(
        'startDate cannot be after endDate for one-off budgets',
      );
    }

    return {
      startDate: parseDateKey(start),
      endDate: parseDateKey(end),
    };
  }

  private async validateExpenseCategorySlugs(
    userId: string,
    rawSlugs: string[],
    allowedExistingSlugs: string[] = [],
  ): Promise<string[]> {
    const normalized = Array.from(
      new Set(
        rawSlugs.map((s) => s.trim().toLowerCase()).filter((s) => s.length > 0),
      ),
    );
    if (normalized.length === 0) {
      return [];
    }

    const activeExpenseCategories = await this.prisma.category.findMany({
      where: {
        userId,
        archivedAt: null,
        kind: { in: ['expense', 'both'] },
      },
      select: { slug: true },
    });

    const allowed = new Set<string>([
      ...activeExpenseCategories.map((c) => c.slug),
      ...allowedExistingSlugs,
    ]);

    for (const slug of normalized) {
      if (!allowed.has(slug)) {
        throw new BadRequestException(
          `Unknown or non-expense category "${slug}"`,
        );
      }
    }

    return normalized;
  }

  private async assertUniqueActiveName(
    userId: string,
    name: string,
    excludeBudgetId?: string,
  ): Promise<void> {
    const clash = await this.prisma.budget.findFirst({
      where: {
        userId,
        archivedAt: null,
        name: { equals: name, mode: 'insensitive' },
        ...(excludeBudgetId ? { id: { not: excludeBudgetId } } : {}),
      },
      select: { id: true, name: true },
    });

    if (clash) {
      throw new BadRequestException(`Budget "${name}" already exists`);
    }
  }

  private async ensureOwnership(
    userId: string,
    budgetId: string,
  ): Promise<Budget> {
    const budget = await this.prisma.budget.findUnique({
      where: { id: budgetId },
    });
    if (!budget) {
      throw new NotFoundException('Budget not found');
    }
    if (budget.userId !== userId) {
      throw new ForbiddenException();
    }
    return budget;
  }
}
