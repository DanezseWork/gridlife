"use client";

import { createElement, useState } from "react";
import Link from "next/link";
import { ArchiveRestore, AlertTriangle, ChevronDown, Plus, Settings } from "lucide-react";
import {
  budgetBarColor,
  formatBudgetWindowLabel,
} from "@/components/budget-detail-sheet";
import { HoloCard } from "@/components/holo-card";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  BudgetItem,
  BudgetStatus,
  FlexBudgetSummary,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

interface BudgetsSectionProps {
  currency: string;
  flex: FlexBudgetSummary | null;
  budgets: BudgetItem[];
  archivedBudgets: BudgetItem[];
  onNewBudget: () => void;
  onSelectBudget: (budget: BudgetItem) => void;
  onRestoreBudget: (budgetId: string) => Promise<void>;
}

function computeFlexStatus(spent: number, target: number): BudgetStatus {
  if (spent > target) return "over";
  if (target > 0 && spent * 100 >= target * 80) return "warning";
  return "ok";
}

export function BudgetsSection({
  currency,
  flex,
  budgets,
  archivedBudgets,
  onNewBudget,
  onSelectBudget,
  onRestoreBudget,
}: BudgetsSectionProps) {
  const mode = useThemeStore((state) => state.mode);
  const resolvedCurrency = resolveCurrency(currency);
  const [flexOpen, setFlexOpen] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const hasFlexTarget =
    flex !== null &&
    flex.target !== null &&
    flex.left !== null &&
    flex.perDayLeft !== null;

  const flexStatus: BudgetStatus =
    hasFlexTarget && flex.target !== null
      ? computeFlexStatus(flex.spent, flex.target)
      : "ok";
  const flexPct =
    hasFlexTarget && flex.target && flex.target > 0
      ? Math.min(100, Math.max(0, (flex.spent / flex.target) * 100))
      : 0;

  async function handleQuickRestore(budgetId: string) {
    setRestoringId(budgetId);
    try {
      await onRestoreBudget(budgetId);
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-60 sm:text-base">Budgets</h2>
        <div className="flex items-center gap-2">
          {archivedBudgets.length > 0 && (
            <button
              type="button"
              onClick={() => setArchivedOpen((open) => !open)}
              className="min-h-11 rounded-xl px-2.5 text-xs opacity-65 transition-opacity hover:opacity-100"
            >
              {archivedOpen
                ? "Hide archived"
                : `Archived (${archivedBudgets.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={onNewBudget}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border px-3 text-xs font-medium transition-colors hover:bg-[var(--color-surface-subtle)]"
            style={{ borderColor: "var(--color-border)" }}
          >
            <Plus className="h-3.5 w-3.5" />
            New budget
          </button>
        </div>
      </div>

      {/* First card: Overall discretionary spending budget (flex) */}
      <HoloCard className="p-3.5 sm:p-4">
        <button
          type="button"
          onClick={() => setFlexOpen((open) => !open)}
          aria-expanded={flexOpen}
          className="w-full space-y-2 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium opacity-70 sm:text-sm">
              <span>Spending this period</span>
              {flexStatus === "over" && (
                <span
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                  style={{
                    color: "var(--color-expense)",
                    background:
                      "color-mix(in srgb, var(--color-expense) 14%, transparent)",
                  }}
                >
                  <AlertTriangle aria-hidden className="h-3 w-3" />
                  Over
                </span>
              )}
              {flexStatus === "warning" && (
                <span
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                  style={{
                    color: "var(--color-warning)",
                    background:
                      "color-mix(in srgb, var(--color-warning) 14%, transparent)",
                  }}
                >
                  <AlertTriangle aria-hidden className="h-3 w-3" />
                  Near limit
                </span>
              )}
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 opacity-55 transition-transform",
                flexOpen && "rotate-180",
              )}
            />
          </div>

          {hasFlexTarget &&
          flex.target !== null &&
          flex.left !== null &&
          flex.perDayLeft !== null ? (
            <>
              <p className="font-data text-sm font-semibold tabular-nums sm:text-base">
                <span
                  style={{
                    color:
                      flex.left < 0
                        ? "var(--color-expense)"
                        : flexStatus === "warning"
                          ? "var(--color-warning)"
                          : undefined,
                  }}
                >
                  {flex.left >= 0
                    ? formatMoney(flex.left, resolvedCurrency)
                    : `${formatMoney(Math.abs(flex.left), resolvedCurrency)} over`}
                </span>{" "}
                <span className="font-normal opacity-65">
                  of {formatMoney(flex.target, resolvedCurrency)}
                </span>
                <span className="opacity-40"> · </span>
                <span className="font-normal opacity-80">
                  {formatMoney(flex.perDayLeft, resolvedCurrency)}/day for{" "}
                  {flex.daysLeft} {flex.daysLeft === 1 ? "day" : "days"}
                </span>
              </p>

              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{ background: "var(--color-border)" }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${flexPct}%`,
                    background: budgetBarColor(flexStatus),
                  }}
                />
              </div>
            </>
          ) : (
            <p className="text-xs opacity-65 sm:text-sm">
              {flex
                ? `${formatMoney(flex.spent, resolvedCurrency)} spent this period · Set a spending target in Settings`
                : "Set an overall spending period and target in Settings"}
            </p>
          )}
        </button>

        {flexOpen && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5 text-xs">
            <span className="opacity-65">
              {flex
                ? `${formatBudgetWindowLabel(flex.window.start, flex.window.end)} · ${formatMoney(flex.spent, resolvedCurrency)} spent`
                : "Spending period disabled"}
            </span>
            <Link
              href="/settings?section=money"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1 font-medium transition-colors hover:bg-[var(--color-surface-subtle)]"
              style={{ borderColor: "var(--color-border)" }}
            >
              <Settings className="h-3.5 w-3.5" />
              Edit target in Settings
            </Link>
          </div>
        )}
      </HoloCard>

      {/* Layered category & one-off budgets */}
      {budgets.length === 0 ? (
        <EmptyState
          compact
          title="No budgets yet"
          description="Track category limits or one-off budgets for trips and events."
          actionLabel="Create a budget"
          onAction={onNewBudget}
        />
      ) : (
        <div
          className="divide-y divide-[var(--color-border)] overflow-hidden rounded-2xl"
          style={{
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
          }}
        >
          {budgets.map((budget) => {
            const readableColor = getReadableItemColor(budget.color, mode);
            const barWidth = Math.min(100, Math.max(0, budget.pct));
            const barColor = budgetBarColor(budget.status);

            return (
              <button
                key={budget.id}
                type="button"
                onClick={() => onSelectBudget(budget)}
                className="block w-full space-y-2 px-3.5 py-3 text-left transition-colors hover:bg-[var(--color-surface-subtle)] active:bg-[var(--color-accent-surface)] sm:px-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                      style={{
                        background: `color-mix(in srgb, ${readableColor} 16%, transparent)`,
                      }}
                    >
                      {createElement(getHabitIconComponent(budget.icon), {
                        className: "h-3.5 w-3.5",
                        style: { color: readableColor },
                      })}
                    </span>
                    <span className="font-medium break-words">
                      {budget.name}
                    </span>
                    {budget.status === "over" && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          color: "var(--color-expense)",
                          background:
                            "color-mix(in srgb, var(--color-expense) 14%, transparent)",
                        }}
                      >
                        <AlertTriangle aria-hidden className="h-3 w-3" />
                        Over
                      </span>
                    )}
                    {budget.status === "warning" && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          color: "var(--color-warning)",
                          background:
                            "color-mix(in srgb, var(--color-warning) 14%, transparent)",
                        }}
                      >
                        <AlertTriangle aria-hidden className="h-3 w-3" />
                        Near
                      </span>
                    )}
                    {budget.ended && (
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide opacity-70"
                        style={{
                          background: "var(--color-surface-subtle)",
                          border: "1px solid var(--color-border)",
                        }}
                      >
                        Ended
                      </span>
                    )}
                  </span>

                  <span className="font-data shrink-0 text-xs tabular-nums sm:text-sm">
                    <span className="font-semibold">
                      {formatMoney(budget.spent, resolvedCurrency)}
                    </span>{" "}
                    <span className="opacity-60">
                      of {formatMoney(budget.amount, resolvedCurrency)}
                    </span>
                  </span>
                </div>

                <div
                  className="h-1.5 w-full overflow-hidden rounded-full"
                  style={{ background: "var(--color-border)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${barWidth}%`, background: barColor }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-xs opacity-65">
                  <span
                    className="font-data tabular-nums"
                    style={{
                      color:
                        budget.left < 0
                          ? "var(--color-expense)"
                          : budget.status === "warning"
                            ? "var(--color-warning)"
                            : undefined,
                    }}
                  >
                    {budget.left >= 0
                      ? `${formatMoney(budget.left, resolvedCurrency)} left`
                      : `${formatMoney(Math.abs(budget.left), resolvedCurrency)} over`}
                  </span>
                  <span className="font-data tabular-nums">
                    {budget.ended
                      ? "Ended"
                      : `${budget.daysLeft} ${budget.daysLeft === 1 ? "day" : "days"}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {archivedOpen && archivedBudgets.length > 0 && (
        <div
          className="space-y-2 rounded-2xl p-3"
          style={{
            background: "var(--color-surface-subtle)",
            border: "1px solid var(--color-border)",
          }}
        >
          <p className="text-xs font-medium opacity-60">Archived budgets</p>
          <ul className="space-y-1.5">
            {archivedBudgets.map((b) => (
              <li
                key={b.id}
                className="flex items-center justify-between gap-2 text-xs sm:text-sm"
              >
                <button
                  type="button"
                  onClick={() => onSelectBudget(b)}
                  className="min-w-0 truncate text-left opacity-80 hover:opacity-100"
                >
                  {b.name}{" "}
                  <span className="font-data opacity-55">
                    ({formatMoney(b.amount, resolvedCurrency)})
                  </span>
                </button>
                <button
                  type="button"
                  disabled={restoringId === b.id}
                  onClick={() => void handleQuickRestore(b.id)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border px-3 py-1 text-xs transition-colors hover:bg-[var(--color-surface)] disabled:opacity-50"
                  style={{ borderColor: "var(--color-border)" }}
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  {restoringId === b.id ? "Restoring…" : "Restore"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
