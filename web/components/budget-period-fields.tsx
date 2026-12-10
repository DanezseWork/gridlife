"use client";

import { SelectPicker } from "@/components/select-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BudgetPeriod, DayOfMonthMarker, PeriodAnchors } from "@/lib/api";
import { getTodayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const BUDGET_PERIOD_OPTIONS: Array<{
  value: BudgetPeriod;
  label: string;
  shortLabel: string;
}> = [
  { value: "monthly", label: "Monthly", shortLabel: "Monthly" },
  { value: "semi_monthly", label: "Twice a month", shortLabel: "Twice/mo" },
  { value: "biweekly", label: "Every 2 weeks", shortLabel: "Biweekly" },
  { value: "weekly", label: "Weekly", shortLabel: "Weekly" },
  { value: "none", label: "No spending budget", shortLabel: "No budget" },
];

const WEEKDAY_OPTIONS = [
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
  { value: "0", label: "Sunday" },
];

export interface BudgetDraftState {
  period: BudgetPeriod;
  monthlyDay: string;
  semiDay1: string;
  semiDay2: string;
  biweeklyAnchor: string;
  weekStart: string;
  target: string;
}

export function initBudgetDraft(input?: {
  budgetPeriod?: BudgetPeriod;
  periodAnchors?: PeriodAnchors;
  budgetTarget?: string | null;
}): BudgetDraftState {
  const period = input?.budgetPeriod ?? "monthly";
  const anchors = input?.periodAnchors;

  let monthlyDay = "1";
  let semiDay1 = "1";
  let semiDay2 = "15";
  let biweeklyAnchor = getTodayKey();
  let weekStart = "1";

  if (Array.isArray(anchors)) {
    if (anchors.length === 1) {
      monthlyDay = String(anchors[0]);
    } else if (anchors.length >= 2) {
      semiDay1 = String(anchors[0]);
      semiDay2 = String(anchors[1]);
    }
  } else if (anchors && typeof anchors === "object") {
    if ("anchor" in anchors && typeof anchors.anchor === "string") {
      biweeklyAnchor = anchors.anchor;
    }
    if ("weekStart" in anchors && typeof anchors.weekStart === "number") {
      weekStart = String(anchors.weekStart);
    }
  }

  return {
    period,
    monthlyDay,
    semiDay1,
    semiDay2,
    biweeklyAnchor,
    weekStart,
    target: input?.budgetTarget ?? "",
  };
}

function parseDayMarker(raw: string): DayOfMonthMarker | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "last") return "last";
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 1 || num > 31) return null;
  return num;
}

export function resolveBudgetDraft(draft: BudgetDraftState): {
  budgetPeriod: BudgetPeriod;
  periodAnchors: PeriodAnchors;
  budgetTarget: number | null;
  error?: string;
} {
  let budgetTarget: number | null = null;
  if (draft.period !== "none" && draft.target.trim() !== "") {
    const val = Number(draft.target.trim());
    if (Number.isNaN(val) || val < 0) {
      return {
        budgetPeriod: draft.period,
        periodAnchors: [],
        budgetTarget: null,
        error: "Spending budget target must be 0 or greater.",
      };
    }
    budgetTarget = val;
  }

  if (draft.period === "none") {
    return {
      budgetPeriod: "none",
      periodAnchors: [],
      budgetTarget: null,
    };
  }

  if (draft.period === "monthly") {
    const m = parseDayMarker(draft.monthlyDay);
    if (m === null) {
      return {
        budgetPeriod: "monthly",
        periodAnchors: [1],
        budgetTarget,
        error: 'Monthly start day must be 1–31 or "last".',
      };
    }
    return {
      budgetPeriod: "monthly",
      periodAnchors: [m],
      budgetTarget,
    };
  }

  if (draft.period === "semi_monthly") {
    const d1 = parseDayMarker(draft.semiDay1);
    const d2 = parseDayMarker(draft.semiDay2);
    if (d1 === null || d2 === null || String(d1) === String(d2)) {
      return {
        budgetPeriod: "semi_monthly",
        periodAnchors: [1, 15],
        budgetTarget,
        error:
          'Twice-a-month dates must be two distinct days (1–31 or "last", e.g. 1 and 15, or 15 and last).',
      };
    }
    return {
      budgetPeriod: "semi_monthly",
      periodAnchors: [d1, d2],
      budgetTarget,
    };
  }

  if (draft.period === "biweekly") {
    const anchor = draft.biweeklyAnchor.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
      return {
        budgetPeriod: "biweekly",
        periodAnchors: { anchor: getTodayKey() },
        budgetTarget,
        error: "Choose a valid start date for your 2-week budget cycle.",
      };
    }
    return {
      budgetPeriod: "biweekly",
      periodAnchors: { anchor },
      budgetTarget,
    };
  }

  const ws = Number(draft.weekStart);
  if (!Number.isInteger(ws) || ws < 0 || ws > 6) {
    return {
      budgetPeriod: "weekly",
      periodAnchors: { weekStart: 1 },
      budgetTarget,
      error: "Choose a valid week start day.",
    };
  }

  return {
    budgetPeriod: "weekly",
    periodAnchors: { weekStart: ws },
    budgetTarget,
  };
}

export function BudgetPeriodFields({
  draft,
  onChange,
  currencyCode,
}: {
  draft: BudgetDraftState;
  onChange: (next: BudgetDraftState) => void;
  currencyCode?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Budget period</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {BUDGET_PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange({ ...draft, period: opt.value })}
              className={cn(
                "min-h-10 rounded-xl border px-3 py-2 text-xs font-medium transition-colors sm:text-sm",
                draft.period === opt.value
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-75 hover:opacity-100",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {draft.period === "monthly" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="budget-monthly-day">
              Period starts on day of month
            </Label>
            <div className="flex gap-1.5 text-[11px]">
              {(["1", "15", "last"] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChange({ ...draft, monthlyDay: preset })}
                  className="rounded-md border border-[var(--color-border)] px-2 py-0.5 opacity-70 hover:opacity-100"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <Input
            id="budget-monthly-day"
            value={draft.monthlyDay}
            onChange={(e) => onChange({ ...draft, monthlyDay: e.target.value })}
            placeholder='1–31 or "last"'
            className="font-data min-h-11"
          />
          <p className="text-[11px] opacity-55">
            Days like 31 clamp automatically to 28/29/30 in shorter months.
          </p>
        </div>
      )}

      {draft.period === "semi_monthly" && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="budget-semi-1">First period day</Label>
            <Input
              id="budget-semi-1"
              value={draft.semiDay1}
              onChange={(e) => onChange({ ...draft, semiDay1: e.target.value })}
              placeholder="1 or 15"
              className="font-data min-h-11"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="budget-semi-2">Second period day</Label>
            <Input
              id="budget-semi-2"
              value={draft.semiDay2}
              onChange={(e) => onChange({ ...draft, semiDay2: e.target.value })}
              placeholder='15 or "last"'
              className="font-data min-h-11"
            />
          </div>
        </div>
      )}

      {draft.period === "biweekly" && (
        <div className="space-y-2">
          <Label htmlFor="budget-biweekly-anchor">
            Cycle anchor date (every 14 days from this date)
          </Label>
          <Input
            id="budget-biweekly-anchor"
            type="date"
            value={draft.biweeklyAnchor}
            onChange={(e) =>
              onChange({ ...draft, biweeklyAnchor: e.target.value })
            }
            className="font-data min-h-11"
          />
        </div>
      )}

      {draft.period === "weekly" && (
        <div className="space-y-2">
          <Label htmlFor="budget-week-start">Week starts on</Label>
          <SelectPicker
            id="budget-week-start"
            value={draft.weekStart}
            onChange={(val) => onChange({ ...draft, weekStart: val })}
            options={WEEKDAY_OPTIONS}
          />
        </div>
      )}

      {draft.period !== "none" && (
        <div className="space-y-2">
          <Label htmlFor="budget-period-target">
            Spending budget target this period
            {currencyCode ? ` (${currencyCode})` : ""}
          </Label>
          <Input
            id="budget-period-target"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={draft.target}
            onChange={(e) => onChange({ ...draft, target: e.target.value })}
            placeholder="Optional (e.g. 1200)"
            className="font-data min-h-11"
          />
          <p className="text-[11px] opacity-55">
            Counts discretionary expenses in budget-eligible categories
            (recurring planned bills are excluded automatically).
          </p>
        </div>
      )}
    </div>
  );
}
