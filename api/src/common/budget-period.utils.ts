import { addDaysToDateKey, formatDateKeyUtc, parseDateKey } from './date.utils';

export const BUDGET_PERIODS = [
  'monthly',
  'semi_monthly',
  'biweekly',
  'weekly',
  'none',
] as const;

export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export type DayOfMonthMarker = number | 'last';

export type PeriodAnchors =
  | DayOfMonthMarker[]
  | { anchor: string }
  | { weekStart: number };

export interface BudgetPeriodBounds {
  period: Exclude<BudgetPeriod, 'none'>;
  currStart: string;
  currEnd: string;
  prevStart: string;
  prevEnd: string;
}

const MS_PER_DAY = 86_400_000;

export function isValidIsoDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = parseDateKey(value);
  return !Number.isNaN(parsed.getTime()) && formatDateKeyUtc(parsed) === value;
}

export function isDayOfMonthMarker(value: unknown): value is DayOfMonthMarker {
  if (value === 'last') return true;
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 31
  );
}

export function defaultAnchorsForPeriod(
  period: BudgetPeriod,
  refDateKey = '2026-01-01',
): PeriodAnchors {
  switch (period) {
    case 'monthly':
      return [1];
    case 'semi_monthly':
      return [1, 15];
    case 'biweekly':
      return { anchor: refDateKey };
    case 'weekly':
      return { weekStart: 1 };
    case 'none':
      return [];
  }
}

export function validatePeriodAnchors(
  period: BudgetPeriod,
  anchors: unknown,
): { valid: boolean; message?: string } {
  if (period === 'none') {
    return { valid: true };
  }

  if (period === 'monthly') {
    if (
      !Array.isArray(anchors) ||
      anchors.length !== 1 ||
      !isDayOfMonthMarker(anchors[0])
    ) {
      return {
        valid: false,
        message:
          'monthly periodAnchors must be a 1-element array containing 1–31 or "last"',
      };
    }
    return { valid: true };
  }

  if (period === 'semi_monthly') {
    if (
      !Array.isArray(anchors) ||
      anchors.length < 2 ||
      anchors.length > 4 ||
      !anchors.every(isDayOfMonthMarker)
    ) {
      return {
        valid: false,
        message:
          'semi_monthly periodAnchors must be an array of 2–4 day numbers (1–31) or "last"',
      };
    }
    const unique = new Set(anchors.map(String));
    if (unique.size < 2) {
      return {
        valid: false,
        message:
          'semi_monthly periodAnchors must contain at least 2 distinct day markers',
      };
    }
    return { valid: true };
  }

  if (period === 'biweekly') {
    if (
      typeof anchors !== 'object' ||
      anchors === null ||
      Array.isArray(anchors) ||
      !isValidIsoDateKey((anchors as { anchor?: unknown }).anchor)
    ) {
      return {
        valid: false,
        message:
          'biweekly periodAnchors must be {"anchor": "YYYY-MM-DD"} with a valid calendar date',
      };
    }
    return { valid: true };
  }

  if (period === 'weekly') {
    const ws =
      typeof anchors === 'object' && anchors !== null && !Array.isArray(anchors)
        ? (anchors as { weekStart?: unknown }).weekStart
        : undefined;
    if (typeof ws !== 'number' || !Number.isInteger(ws) || ws < 0 || ws > 6) {
      return {
        valid: false,
        message:
          'weekly periodAnchors must be {"weekStart": 0..6} (0 = Sunday .. 6 = Saturday)',
      };
    }
    return { valid: true };
  }

  const unknownPeriod: unknown = period;
  return {
    valid: false,
    message: `Unsupported budgetPeriod "${String(unknownPeriod)}"`,
  };
}

function lastDayOfMonthUtc(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function resolveMonthBoundaries(
  refYear: number,
  refMonthIndex0: number,
  monthOffsets: number[],
  markers: DayOfMonthMarker[],
): string[] {
  const set = new Set<string>();

  for (const offset of monthOffsets) {
    const monthStart = new Date(Date.UTC(refYear, refMonthIndex0 + offset, 1));
    const y = monthStart.getUTCFullYear();
    const m0 = monthStart.getUTCMonth();
    const lastDay = lastDayOfMonthUtc(y, m0);

    for (const marker of markers) {
      let day: number;
      if (marker === 'last') {
        day = lastDay;
      } else {
        day = Math.max(1, Math.min(marker, lastDay));
      }
      set.add(formatDateKeyUtc(new Date(Date.UTC(y, m0, day))));
    }
  }

  return Array.from(set).sort();
}

export function computeBudgetPeriodBounds(
  dateKey: string,
  period: BudgetPeriod,
  anchors?: unknown,
): BudgetPeriodBounds | null {
  const rawDate: unknown = dateKey;
  if (!isValidIsoDateKey(rawDate)) {
    throw new Error(`Invalid date "${dateKey}" (expected YYYY-MM-DD)`);
  }

  if (period === 'none') {
    return null;
  }

  const refDate = parseDateKey(dateKey);

  if (period === 'weekly') {
    let weekStart = 1;
    if (
      typeof anchors === 'object' &&
      anchors !== null &&
      !Array.isArray(anchors) &&
      typeof (anchors as { weekStart?: unknown }).weekStart === 'number'
    ) {
      weekStart = (anchors as { weekStart: number }).weekStart;
    }
    if (!Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) {
      throw new Error(
        `Invalid weekly weekStart anchor: ${String(weekStart)} (expected 0..6)`,
      );
    }

    const dow = refDate.getUTCDay();
    const offset = (((dow - weekStart) % 7) + 7) % 7;
    const currStart = addDaysToDateKey(dateKey, -offset);
    const currEnd = addDaysToDateKey(currStart, 6);
    const prevStart = addDaysToDateKey(currStart, -7);
    const prevEnd = addDaysToDateKey(currStart, -1);

    return {
      period: 'weekly',
      currStart,
      currEnd,
      prevStart,
      prevEnd,
    };
  }

  if (period === 'biweekly') {
    const rawAnchor =
      typeof anchors === 'object' && anchors !== null && !Array.isArray(anchors)
        ? (anchors as { anchor?: unknown }).anchor
        : undefined;
    if (!isValidIsoDateKey(rawAnchor)) {
      throw new Error(
        `Invalid biweekly periodAnchors (expected {"anchor":"YYYY-MM-DD"})`,
      );
    }

    const anchorDate = parseDateKey(rawAnchor);
    const diffDays = Math.round(
      (refDate.getTime() - anchorDate.getTime()) / MS_PER_DAY,
    );
    const k = Math.floor(diffDays / 14);
    const currStart = addDaysToDateKey(rawAnchor, k * 14);
    const currEnd = addDaysToDateKey(currStart, 13);
    const prevStart = addDaysToDateKey(currStart, -14);
    const prevEnd = addDaysToDateKey(currStart, -1);

    return {
      period: 'biweekly',
      currStart,
      currEnd,
      prevStart,
      prevEnd,
    };
  }

  if (period !== 'monthly' && period !== 'semi_monthly') {
    throw new Error(`Invalid budgetPeriod "${String(period)}"`);
  }

  let markers: DayOfMonthMarker[];
  if (Array.isArray(anchors) && anchors.length > 0) {
    const normalized: DayOfMonthMarker[] = [];
    for (const elem of anchors) {
      if (typeof elem === 'string' && elem.trim().toLowerCase() === 'last') {
        normalized.push('last');
      } else if (
        typeof elem === 'string' &&
        /^\d+$/.test(elem.trim()) &&
        Number(elem.trim()) >= 1 &&
        Number(elem.trim()) <= 31
      ) {
        normalized.push(Number(elem.trim()));
      } else if (isDayOfMonthMarker(elem)) {
        normalized.push(elem);
      }
    }
    if (normalized.length === 0) {
      throw new Error(
        `Invalid periodAnchors configuration for ${period}: ${JSON.stringify(anchors)}`,
      );
    }
    markers = normalized;
  } else {
    markers = period === 'monthly' ? [1] : [1, 15];
  }

  const refYear = refDate.getUTCFullYear();
  const refMonth0 = refDate.getUTCMonth();

  const candidates = resolveMonthBoundaries(
    refYear,
    refMonth0,
    [-4, -3, -2, -1, 0, 1, 2],
    markers,
  );

  const onOrBefore = candidates.filter((d) => d <= dateKey);
  const after = candidates.filter((d) => d > dateKey);

  const currStart = onOrBefore[onOrBefore.length - 1];
  const nextStart = after[0];

  if (!currStart || !nextStart) {
    throw new Error(
      `Invalid periodAnchors configuration for ${period}: ${JSON.stringify(anchors)}`,
    );
  }

  const beforeCurr = candidates.filter((d) => d < currStart);
  const prevStart = beforeCurr[beforeCurr.length - 1];
  if (!prevStart) {
    throw new Error(
      `Unable to resolve previous period boundary for ${period}: ${JSON.stringify(anchors)}`,
    );
  }

  return {
    period,
    currStart,
    currEnd: addDaysToDateKey(nextStart, -1),
    prevStart,
    prevEnd: addDaysToDateKey(currStart, -1),
  };
}
