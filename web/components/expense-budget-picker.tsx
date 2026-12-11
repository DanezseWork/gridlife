"use client";

import { createElement, useMemo } from "react";
import { Check } from "lucide-react";
import { Label } from "@/components/ui/label";
import type {
  BudgetItem,
  BudgetStatus,
  Transaction,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

export interface ExpenseBudgetWarning {
  budgetId: string;
  name: string;
  spentAfter: number;
  amount: number;
  status: Exclude<BudgetStatus, "ok">;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeExpenseBudgetWarnings(params: {
  budgets: readonly BudgetItem[];
  amount: number;
  txDate: string;
  category: string;
  selectedBudgetId: string | null;
  isAdjustment?: boolean;
  existingTx?: Transaction | null;
}): ExpenseBudgetWarning[] {
  const {
    budgets,
    amount,
    txDate,
    category,
    selectedBudgetId,
    isAdjustment = false,
    existingTx = null,
  } = params;

  if (isAdjustment || Number.isNaN(amount) || amount <= 0 || !txDate) {
    return [];
  }

  const warnings: ExpenseBudgetWarning[] = [];
  const origDate = existingTx ? existingTx.date.slice(0, 10) : "";

  for (const budget of budgets) {
    if (budget.archivedAt) continue;

    const inNewWindow =
      txDate >= budget.window.start && txDate <= budget.window.end;
    const matchesNew =
      inNewWindow &&
      (selectedBudgetId !== null
        ? budget.id === selectedBudgetId
        : budget.categories.includes(category));

    if (!matchesNew) continue;

    const wasCounted =
      existingTx !== null &&
      existingTx.type === "expense" &&
      !existingTx.isAdjustment &&
      origDate >= budget.window.start &&
      origDate <= budget.window.end &&
      (existingTx.budgetId
        ? existingTx.budgetId === budget.id
        : budget.categories.includes(existingTx.category));

    const baseSpent = wasCounted
      ? Math.max(0, round2(budget.spent - Number(existingTx.amount)))
      : budget.spent;

    const spentAfter = round2(baseSpent + amount);
    const spentCents = Math.round(spentAfter * 100);
    const limitCents = Math.round(budget.amount * 100);

    if (spentCents > limitCents) {
      warnings.push({
        budgetId: budget.id,
        name: budget.name,
        spentAfter,
        amount: budget.amount,
        status: "over",
      });
    } else if (limitCents > 0 && spentCents * 100 >= limitCents * 80) {
      warnings.push({
        budgetId: budget.id,
        name: budget.name,
        spentAfter,
        amount: budget.amount,
        status: "warning",
      });
    }
  }

  return warnings;
}

interface ExpenseBudgetPickerProps {
  budgets: readonly BudgetItem[];
  today: string;
  txDate: string;
  category: string;
  selectedBudgetId: string | null;
  onChange: (budgetId: string | null) => void;
}

export function ExpenseBudgetPicker({
  budgets,
  today,
  txDate,
  category,
  selectedBudgetId,
  onChange,
}: ExpenseBudgetPickerProps) {
  const mode = useThemeStore((state) => state.mode);

  const applicableBudgets = useMemo(() => {
    const active = budgets.filter((b) => !b.archivedAt);
    const autoMatches: BudgetItem[] = [];
    const optionalOnce: BudgetItem[] = [];
    let explicitExtra: BudgetItem | null = null;

    for (const b of active) {
      const matchesCat =
        b.categories.includes(category) &&
        (b.period !== "once" ||
          (txDate >= b.window.start && txDate <= b.window.end));

      if (matchesCat) {
        autoMatches.push(b);
        continue;
      }

      const onceActive =
        b.period === "once" &&
        ((today >= b.window.start && today <= b.window.end) ||
          (txDate >= b.window.start && txDate <= b.window.end));

      if (onceActive) {
        optionalOnce.push(b);
        continue;
      }

      if (selectedBudgetId && b.id === selectedBudgetId) {
        explicitExtra = b;
      }
    }

    return {
      autoMatches,
      optionalOnce,
      explicitExtra,
    };
  }, [budgets, category, txDate, today, selectedBudgetId]);

  const { autoMatches, optionalOnce, explicitExtra } = applicableBudgets;
  const totalChips =
    autoMatches.length + optionalOnce.length + (explicitExtra ? 1 : 0);

  if (totalChips === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>Budget</Label>
        {selectedBudgetId !== null && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-xs opacity-60 hover:opacity-100"
          >
            Use automatic
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {autoMatches.map((b) => {
          const isAutoActive = selectedBudgetId === null;
          const isExplicitlyPicked = selectedBudgetId === b.id;
          const active = isAutoActive || isExplicitlyPicked;
          const readableColor = getReadableItemColor(b.color, mode);

          return (
            <button
              key={b.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                // Clicking an auto-matched budget returns to automatic mode
                onChange(null);
              }}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                active
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-65 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {createElement(getHabitIconComponent(b.icon), {
                className: "h-3.5 w-3.5 shrink-0",
                style: { color: readableColor },
              })}
              <span>{b.name}</span>
              <span className="rounded px-1 py-0.2 text-[10px] opacity-65">
                auto
              </span>
              {active && <Check className="h-3 w-3 shrink-0" />}
            </button>
          );
        })}

        {optionalOnce.map((b) => {
          const active = selectedBudgetId === b.id;
          const readableColor = getReadableItemColor(b.color, mode);

          return (
            <button
              key={b.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(active ? null : b.id)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                active
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {createElement(getHabitIconComponent(b.icon), {
                className: "h-3.5 w-3.5 shrink-0",
                style: { color: readableColor },
              })}
              <span>{b.name}</span>
              {active && <Check className="h-3 w-3 shrink-0" />}
            </button>
          );
        })}

        {explicitExtra && (
          <button
            key={explicitExtra.id}
            type="button"
            aria-pressed={true}
            onClick={() => onChange(null)}
            className="chip-active inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors"
          >
            {createElement(getHabitIconComponent(explicitExtra.icon), {
              className: "h-3.5 w-3.5 shrink-0",
              style: {
                color: getReadableItemColor(explicitExtra.color, mode),
              },
            })}
            <span>{explicitExtra.name}</span>
            <Check className="h-3 w-3 shrink-0" />
          </button>
        )}
      </div>
    </div>
  );
}
