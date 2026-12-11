"use client";

import { createElement, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  api,
  ApiError,
  type BudgetItem,
  type BudgetStatus,
  type Category,
  type Transaction,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { parseDateKey } from "@/lib/dates";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { useThemeStore } from "@/store/theme";

export function formatBudgetWindowLabel(start: string, end: string): string {
  const startDate = parseDateKey(start);
  const endDate = parseDateKey(end);
  const sameYear = startDate.getFullYear() === endDate.getFullYear();
  const startFmt = startDate.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const endFmt = endDate.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return `${startFmt} – ${endFmt}`;
}

export function budgetBarColor(status: BudgetStatus): string {
  if (status === "over") return "var(--color-expense)";
  if (status === "warning") return "var(--color-warning)";
  return "var(--color-accent)";
}

function formatPeriodBadge(period: BudgetItem["period"]): string {
  switch (period) {
    case "budget_period":
      return "This spending period";
    case "monthly":
      return "Monthly";
    case "weekly":
      return "Weekly";
    case "once":
      return "One-off";
  }
}

function formatTxShortDate(isoOrDate: string): string {
  const key = isoOrDate.slice(0, 10);
  return parseDateKey(key).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

interface BudgetDetailSheetProps {
  budget: BudgetItem | null;
  currency: string;
  categories: Category[];
  onClose: () => void;
  onEdit: (budget: BudgetItem) => void;
  onArchive: (budgetId: string) => Promise<void>;
  onRestore: (budgetId: string) => Promise<void>;
  onSelectTransaction?: (tx: Transaction) => void;
}

function BudgetDetailBody({
  budget,
  currency,
  categories,
  onClose,
  onEdit,
  onArchive,
  onRestore,
  onSelectTransaction,
}: {
  budget: BudgetItem;
  currency: string;
  categories: Category[];
  onClose: () => void;
  onEdit: (budget: BudgetItem) => void;
  onArchive: (budgetId: string) => Promise<void>;
  onRestore: (budgetId: string) => Promise<void>;
  onSelectTransaction?: (tx: Transaction) => void;
}) {
  const mode = useThemeStore((state) => state.mode);
  const resolvedCurrency = resolveCurrency(currency);
  const readableColor = getReadableItemColor(budget.color, mode);

  const [items, setItems] = useState<Transaction[]>(
    () => budget.recentTransactions,
  );
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [fetchedFullPage, setFetchedFullPage] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.slug, c])),
    [categories],
  );

  async function handleLoadTransactions(cursor?: string | null) {
    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.getBudgetTransactions(budget.id, cursor, 15);
      if (cursor) {
        setItems((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          const extra = page.items.filter((t) => !seen.has(t.id));
          return [...prev, ...extra];
        });
      } else {
        setItems(page.items);
        setFetchedFullPage(true);
      }
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load budget transactions",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleArchiveOrRestore() {
    setArchiving(true);
    setError(null);
    try {
      if (budget.archivedAt) {
        await onRestore(budget.id);
      } else {
        await onArchive(budget.id);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update budget",
      );
    } finally {
      setArchiving(false);
    }
  }

  const barWidth = Math.min(100, Math.max(0, budget.pct));
  const barColor = budgetBarColor(budget.status);
  const canFetchMore =
    nextCursor !== null ||
    (!fetchedFullPage && budget.recentTransactions.length >= 3);

  return (
    <div className="space-y-4 pt-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              background: `color-mix(in srgb, ${readableColor} 16%, transparent)`,
            }}
          >
            {createElement(getHabitIconComponent(budget.icon), {
              className: "h-5 w-5",
              style: { color: readableColor },
            })}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-base font-semibold">{budget.name}</p>
              {budget.ended && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide opacity-75"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  Ended
                </span>
              )}
              {budget.archivedAt && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide opacity-75"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  Archived
                </span>
              )}
            </div>
            <p className="text-xs opacity-60">
              {formatPeriodBadge(budget.period)} ·{" "}
              {formatBudgetWindowLabel(budget.window.start, budget.window.end)}
            </p>
          </div>
        </div>
      </div>

      <div
        className="space-y-2.5 rounded-xl p-3.5"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-data text-base font-semibold tabular-nums">
            {formatMoney(budget.spent, resolvedCurrency)}{" "}
            <span className="text-xs font-normal opacity-60">
              of {formatMoney(budget.amount, resolvedCurrency)}
            </span>
          </span>
          <span
            className="font-data text-xs font-medium tabular-nums"
            style={{
              color:
                budget.status === "over"
                  ? "var(--color-expense)"
                  : budget.status === "warning"
                    ? "var(--color-warning)"
                    : undefined,
            }}
          >
            {budget.pct}%
          </span>
        </div>

        <div
          className="h-2 w-full overflow-hidden rounded-full"
          style={{ background: "var(--color-border)" }}
        >
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${barWidth}%`, background: barColor }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-75">
          <span
            className="font-data tabular-nums"
            style={{
              color: budget.left < 0 ? "var(--color-expense)" : undefined,
            }}
          >
            {budget.left >= 0
              ? `${formatMoney(budget.left, resolvedCurrency)} left`
              : `${formatMoney(Math.abs(budget.left), resolvedCurrency)} over`}
          </span>
          <span className="font-data tabular-nums">
            {budget.ended
              ? "Ended"
              : `${formatMoney(budget.perDayLeft, resolvedCurrency)}/day · ${budget.daysLeft} ${budget.daysLeft === 1 ? "day" : "days"}`}
          </span>
        </div>
      </div>

      {budget.categories.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {budget.categories.map((slug) => {
            const cat = categoryMap.get(slug);
            const label = cat?.name ?? slug.replace(/_/g, " ");
            const dotColor = getReadableItemColor(
              cat?.color ?? "#94a3b8",
              mode,
            );
            return (
              <span
                key={slug}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs"
                style={{
                  background: "var(--color-surface-subtle)",
                  border: "1px solid var(--color-border)",
                }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: dotColor }}
                />
                {label}
              </span>
            );
          })}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">
            Recent expenses in window
          </p>
          {items.length > 0 && (
            <span className="font-data text-xs opacity-50">{items.length}</span>
          )}
        </div>

        {items.length === 0 ? (
          <p
            className="rounded-xl p-3.5 text-center text-xs opacity-60"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            No expenses counted in this window yet.
          </p>
        ) : (
          <ul
            className="divide-y divide-[var(--color-border)] rounded-xl"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            {items.map((tx) => {
              const cat = categoryMap.get(tx.category);
              const catLabel = cat?.name ?? tx.category.replace(/_/g, " ");
              const txCur = resolveCurrency(
                tx.fromWallet?.currency ?? currency,
              );
              const content = (
                <div className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium sm:text-sm">
                      {tx.note || catLabel}
                    </p>
                    <p className="truncate text-[11px] opacity-55">
                      {formatTxShortDate(tx.date)} · {catLabel}
                      {tx.fromWallet ? ` · ${tx.fromWallet.name}` : ""}
                      {tx.budgetId === budget.id ? " · Picked" : ""}
                    </p>
                  </div>
                  <span className="font-data shrink-0 text-xs font-medium tabular-nums sm:text-sm">
                    {formatMoney(tx.amount, txCur)}
                  </span>
                </div>
              );

              return (
                <li key={tx.id}>
                  {onSelectTransaction ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectTransaction(tx);
                      }}
                      className="w-full transition-colors hover:bg-[var(--color-accent-surface)]"
                    >
                      {content}
                    </button>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canFetchMore && (
          <Button
            type="button"
            variant="outline"
            disabled={loadingMore}
            onClick={() => void handleLoadTransactions(nextCursor)}
            className="min-h-9 w-full text-xs"
          >
            {loadingMore
              ? "Loading…"
              : fetchedFullPage
                ? "Load more"
                : "View all in window"}
          </Button>
        )}
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex gap-2 border-t border-[var(--color-border)] pt-3">
        {!budget.archivedAt && (
          <Button
            type="button"
            variant="outline"
            disabled={archiving}
            onClick={() => {
              onClose();
              onEdit(budget);
            }}
            className="min-h-11 flex-1 gap-1.5"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={archiving}
          onClick={() => void handleArchiveOrRestore()}
          className="min-h-11 flex-1 gap-1.5"
        >
          {budget.archivedAt ? (
            <>
              <ArchiveRestore className="h-3.5 w-3.5" />
              {archiving ? "Restoring…" : "Restore"}
            </>
          ) : (
            <>
              <Archive className="h-3.5 w-3.5" />
              {archiving ? "Archiving…" : "Archive"}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

export function BudgetDetailSheet({
  budget,
  currency,
  categories,
  onClose,
  onEdit,
  onArchive,
  onRestore,
  onSelectTransaction,
}: BudgetDetailSheetProps) {
  return (
    <Sheet
      open={budget !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-[var(--color-border)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>Budget details</SheetTitle>
        </SheetHeader>
        {budget && (
          <BudgetDetailBody
            key={`${budget.id}:${budget.spent}:${budget.amount}:${budget.archivedAt ?? ""}:${budget.recentTransactions.map((t) => t.id).join(",")}`}
            budget={budget}
            currency={currency}
            categories={categories}
            onClose={onClose}
            onEdit={onEdit}
            onArchive={onArchive}
            onRestore={onRestore}
            onSelectTransaction={onSelectTransaction}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
