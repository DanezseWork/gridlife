import {
  computeBudgetPeriodBounds,
  isValidIsoDateKey,
  type BudgetPeriod,
} from '../common/budget-period.utils';
import { parseDateKey } from '../common/date.utils';
import { round2 } from '../finance/finance.utils';
import {
  dateKeyInTimezone,
  normalizeTimezone,
} from '../study/study-timezone.utils';

export const BUDGET_ITEM_PERIODS = [
  'budget_period',
  'monthly',
  'weekly',
  'once',
] as const;

export type BudgetItemPeriod = (typeof BUDGET_ITEM_PERIODS)[number];
export type BudgetStatus = 'ok' | 'warning' | 'over';

const MS_PER_DAY = 86_400_000;

export interface ResolvedBudgetWindow {
  start: string;
  end: string;
  daysLeft: number;
  ended: boolean;
}

export interface BudgetExpenseCandidate {
  id: string;
  type: string;
  amount: number;
  dateKey: string;
  category: string;
  budgetId: string | null;
  isAdjustment: boolean;
  excludeFromFlex: boolean;
  hasOccurrence: boolean;
}

export interface FlexBudgetSummary {
  period: Exclude<BudgetPeriod, 'none'>;
  window: { start: string; end: string };
  target: number | null;
  spent: number;
  left: number | null;
  daysLeft: number;
  perDayLeft: number | null;
}

export function resolveTodayInUserTimezone(
  timezone?: string | null,
  instant: Date = new Date(),
): string {
  return dateKeyInTimezone(instant, normalizeTimezone(timezone));
}

export function daysBetweenInclusive(startKey: string, endKey: string): number {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY) + 1;
}

export function resolveBudgetWindow(params: {
  refDateKey: string;
  period: BudgetItemPeriod;
  startDate?: string | null;
  endDate?: string | null;
  userBudgetPeriod?: BudgetPeriod;
  userPeriodAnchors?: unknown;
}): ResolvedBudgetWindow {
  const { refDateKey, period } = params;
  const rawRefDate: unknown = refDateKey;
  if (!isValidIsoDateKey(rawRefDate)) {
    throw new Error(`Invalid reference date "${refDateKey}"`);
  }

  if (period === 'once') {
    const start = params.startDate ?? null;
    const end = params.endDate ?? null;
    if (!isValidIsoDateKey(start) || !isValidIsoDateKey(end) || start > end) {
      throw new Error(
        'One-off budget requires valid startDate and endDate with startDate <= endDate',
      );
    }
    if (refDateKey > end) {
      return {
        start,
        end,
        daysLeft: 0,
        ended: true,
      };
    }
    const effectiveStart = refDateKey > start ? refDateKey : start;
    return {
      start,
      end,
      daysLeft: daysBetweenInclusive(effectiveStart, end),
      ended: false,
    };
  }

  if (period === 'weekly') {
    const bounds = computeBudgetPeriodBounds(refDateKey, 'weekly', {
      weekStart: 1,
    })!;
    return {
      start: bounds.currStart,
      end: bounds.currEnd,
      daysLeft: daysBetweenInclusive(refDateKey, bounds.currEnd),
      ended: false,
    };
  }

  if (period === 'monthly') {
    const bounds = computeBudgetPeriodBounds(refDateKey, 'monthly', [1])!;
    return {
      start: bounds.currStart,
      end: bounds.currEnd,
      daysLeft: daysBetweenInclusive(refDateKey, bounds.currEnd),
      ended: false,
    };
  }

  if (period === 'budget_period') {
    const userPeriod = params.userBudgetPeriod ?? 'monthly';
    const bounds =
      userPeriod === 'none'
        ? computeBudgetPeriodBounds(refDateKey, 'monthly', [1])!
        : (computeBudgetPeriodBounds(
            refDateKey,
            userPeriod,
            params.userPeriodAnchors,
          ) ?? computeBudgetPeriodBounds(refDateKey, 'monthly', [1])!);
    return {
      start: bounds.currStart,
      end: bounds.currEnd,
      daysLeft: daysBetweenInclusive(refDateKey, bounds.currEnd),
      ended: false,
    };
  }

  const unknownPeriod: unknown = period;
  throw new Error(`Unsupported budget period "${String(unknownPeriod)}"`);
}

export function computeBudgetStatus(
  spent: number,
  amount: number,
): BudgetStatus {
  const spentCents = Math.round(round2(spent) * 100);
  const amountCents = Math.round(round2(amount) * 100);
  if (spentCents > amountCents) {
    return 'over';
  }
  if (amountCents > 0 && spentCents * 100 >= amountCents * 80) {
    return 'warning';
  }
  return 'ok';
}

export function computeBudgetMetrics(params: {
  amount: number;
  spent: number;
  daysLeft: number;
}): {
  amount: number;
  spent: number;
  left: number;
  pct: number;
  perDayLeft: number;
  status: BudgetStatus;
} {
  const amount = round2(params.amount);
  const spent = round2(params.spent);
  const left = round2(amount - spent);
  const pct = amount > 0 ? round2((spent / amount) * 100) : 0;
  const perDayLeft =
    params.daysLeft > 0 ? round2(Math.max(left, 0) / params.daysLeft) : 0;
  const status = computeBudgetStatus(spent, amount);

  return {
    amount,
    spent,
    left,
    pct,
    perDayLeft,
    status,
  };
}

export function doesExpenseMatchBudget(
  tx: Pick<
    BudgetExpenseCandidate,
    'type' | 'isAdjustment' | 'dateKey' | 'category' | 'budgetId'
  >,
  budget: {
    id: string;
    categories: readonly string[];
    archivedAt?: Date | string | null;
  },
  window: { start: string; end: string },
): boolean {
  if (budget.archivedAt != null) return false;
  if (tx.type !== 'expense' || tx.isAdjustment) return false;
  if (tx.dateKey < window.start || tx.dateKey > window.end) return false;
  if (tx.budgetId !== null) {
    return tx.budgetId === budget.id;
  }
  return budget.categories.includes(tx.category);
}

export function computeFlexBudgetSummary(params: {
  refDateKey: string;
  budgetPeriod: BudgetPeriod;
  periodAnchors: unknown;
  budgetTarget: number | null;
  expenses: readonly BudgetExpenseCandidate[];
  countsTowardBudgetBySlug: ReadonlyMap<string, boolean>;
}): FlexBudgetSummary | null {
  if (params.budgetPeriod === 'none') {
    return null;
  }

  const bounds = computeBudgetPeriodBounds(
    params.refDateKey,
    params.budgetPeriod,
    params.periodAnchors,
  );
  if (!bounds) {
    return null;
  }

  let spentRaw = 0;
  for (const tx of params.expenses) {
    if (tx.type !== 'expense') continue;
    if (tx.isAdjustment) continue;
    if (tx.excludeFromFlex) continue;
    if (tx.hasOccurrence) continue;
    if (tx.dateKey < bounds.currStart || tx.dateKey > bounds.currEnd) continue;
    const counts = params.countsTowardBudgetBySlug.get(tx.category) ?? true;
    if (!counts) continue;
    spentRaw += tx.amount;
  }

  const spent = round2(spentRaw);
  const daysLeft = daysBetweenInclusive(params.refDateKey, bounds.currEnd);

  if (params.budgetTarget === null) {
    return {
      period: bounds.period,
      window: { start: bounds.currStart, end: bounds.currEnd },
      target: null,
      spent,
      left: null,
      daysLeft,
      perDayLeft: null,
    };
  }

  const target = round2(params.budgetTarget);
  const left = round2(target - spent);
  const perDayLeft = round2(Math.max(left, 0) / Math.max(daysLeft, 1));

  return {
    period: bounds.period,
    window: { start: bounds.currStart, end: bounds.currEnd },
    target,
    spent,
    left,
    daysLeft,
    perDayLeft,
  };
}
