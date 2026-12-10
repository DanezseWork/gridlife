import { addDaysToDateKey } from '../common/date.utils';
import type {
  PlannedFrequency,
  PlannedKind,
  ScheduleDays,
  TransactionType,
} from '../planned-transactions/schedule.types';
import {
  generateOccurrenceDates,
  type PlannedRuleInput,
} from '../planned-transactions/schedule.utils';

export function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export interface MonthlyNormalizableRule {
  kind: string;
  amount: number;
  frequency: string | null;
  scheduleDays: ScheduleDays | null;
  active?: boolean;
  endDate?: string | null;
}

/**
 * Normalizes an active recurring PlannedTransaction rule into a monthly amount.
 * Parity with PostgreSQL `gridlife._normalize_rule_monthly`.
 */
export function normalizeRuleToMonthly(
  rule: MonthlyNormalizableRule,
  refDateKey?: string,
): number {
  if (rule.active === false) {
    return 0;
  }
  if (refDateKey && rule.endDate && rule.endDate < refDateKey) {
    return 0;
  }
  if (rule.kind !== 'recurring' || !rule.frequency || !rule.scheduleDays) {
    return 0;
  }

  if (rule.frequency === 'weekly' && 'weekly' in rule.scheduleDays) {
    const distinctDays = new Set(rule.scheduleDays.weekly).size;
    return distinctDays * rule.amount * (52 / 12);
  }

  if (rule.frequency === 'monthly' && 'monthly' in rule.scheduleDays) {
    const distinctDays = new Set(rule.scheduleDays.monthly).size;
    return distinctDays * rule.amount;
  }

  if (rule.frequency === 'yearly' && 'yearly' in rule.scheduleDays) {
    return (rule.scheduleDays.yearly.length * rule.amount) / 12;
  }

  return 0;
}

export function budgetPeriodsPerMonth(budgetPeriod: string): number {
  switch (budgetPeriod) {
    case 'monthly':
      return 1;
    case 'semi_monthly':
      return 2;
    case 'biweekly':
      return 26 / 12;
    case 'weekly':
      return 52 / 12;
    default:
      return 0;
  }
}

/**
 * Computes monthly discretionary spending from `UserSettings.budgetTarget` × periods/month,
 * falling back to the trailing 90-day average (`sum / 3`, 0 if no history) when
 * `budgetPeriod === 'none'` or `budgetTarget === null`.
 */
export function computeMonthlyDiscretionary(params: {
  budgetPeriod: string;
  budgetTarget: number | null;
  trailing90DayBudgetableSpend: number;
}): number {
  if (params.budgetPeriod !== 'none' && params.budgetTarget !== null) {
    return round2(
      params.budgetTarget * budgetPeriodsPerMonth(params.budgetPeriod),
    );
  }

  if (params.trailing90DayBudgetableSpend <= 0) {
    return 0;
  }

  return round2(params.trailing90DayBudgetableSpend / 3);
}

export interface AutoLinkRuleCandidate {
  id: string;
  kind: PlannedKind;
  type: TransactionType;
  amount: number;
  note: string | null;
  category: string | null;
  autoPost: boolean;
  toWalletId: string | null;
  scheduledDate: string | null;
  frequency: PlannedFrequency | null;
  scheduleDays: ScheduleDays | null;
  startDate: string | null;
  endDate: string | null;
  active: boolean;
  createdAt: Date;
  /** Due dates (`YYYY-MM-DD`) already received (`transactionId != null`) or skipped (`skippedAt != null`). */
  resolvedDates: ReadonlySet<string>;
}

export interface AutoLinkMatch {
  plannedTransactionId: string;
  dueDate: string;
  note: string | null;
}

/**
 * Finds the earliest unreceived, unskipped occurrence of an active `autoPost=false`
 * income rule matching `(rule.category ?? 'income') === category` and `toWalletId`
 * whose `dueDate` falls within ±7 calendar days of `txDateKey`.
 *
 * Parity with PostgreSQL `gridlife._auto_link_income`.
 */
export function findEarliestAutoLinkOccurrence(params: {
  rules: readonly AutoLinkRuleCandidate[];
  txDateKey: string;
  category: string;
  toWalletId: string;
  isAdjustment?: boolean;
}): AutoLinkMatch | null {
  if (params.isAdjustment) {
    return null;
  }

  const normalizedCategory = params.category.trim().toLowerCase() || 'income';
  const windowStart = addDaysToDateKey(params.txDateKey, -7);
  const windowEnd = addDaysToDateKey(params.txDateKey, 7);

  const candidates: Array<{
    plannedTransactionId: string;
    dueDate: string;
    note: string | null;
    createdAtMs: number;
  }> = [];

  for (const rule of params.rules) {
    if (!rule.active || rule.type !== 'income' || rule.autoPost !== false) {
      continue;
    }
    if (rule.toWalletId !== params.toWalletId) {
      continue;
    }
    const ruleCategory = rule.category?.trim().toLowerCase() || 'income';
    if (ruleCategory !== normalizedCategory) {
      continue;
    }

    const input: PlannedRuleInput = {
      id: rule.id,
      kind: rule.kind,
      type: rule.type,
      amount: rule.amount,
      scheduledDate: rule.scheduledDate,
      frequency: rule.frequency,
      scheduleDays: rule.scheduleDays,
      startDate: rule.startDate,
      endDate: rule.endDate,
      active: rule.active,
    };

    const dueDates = generateOccurrenceDates(input, windowStart, windowEnd);
    for (const dueDate of dueDates) {
      if (rule.resolvedDates.has(dueDate)) {
        continue;
      }
      candidates.push({
        plannedTransactionId: rule.id,
        dueDate,
        note: rule.note,
        createdAtMs: rule.createdAt.getTime(),
      });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((left, right) => {
    if (left.dueDate !== right.dueDate) {
      return left.dueDate.localeCompare(right.dueDate);
    }
    if (left.createdAtMs !== right.createdAtMs) {
      return left.createdAtMs - right.createdAtMs;
    }
    return left.plannedTransactionId.localeCompare(right.plannedTransactionId);
  });

  const best = candidates[0];
  return {
    plannedTransactionId: best.plannedTransactionId,
    dueDate: best.dueDate,
    note: best.note,
  };
}
