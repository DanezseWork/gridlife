"use client";

import { createElement, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Receipt,
  Search,
  X,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { SelectPicker } from "@/components/select-picker";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  apiPaths,
  peekCached,
  type BudgetItem,
  type Category,
  type Transaction,
  type Wallet,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import {
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { getTodayKey, getYesterdayKey, parseDateKey } from "@/lib/dates";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

const PAGE_BATCH = 30;

const typeConfig = {
  income: { icon: ArrowDownLeft, color: "var(--color-income)", label: "Income" },
  expense: {
    icon: ArrowUpRight,
    color: "var(--color-expense)",
    label: "Expense",
  },
  transfer: {
    icon: ArrowRightLeft,
    color: "var(--color-inverse)",
    label: "Transfer",
  },
} as const;

type TypeFilter = "all" | Transaction["type"];

function transactionCurrency(tx: Transaction): CurrencyCode {
  const wallet =
    tx.type === "income"
      ? tx.toWallet
      : tx.type === "expense"
        ? tx.fromWallet
        : (tx.toWallet ?? tx.fromWallet);
  return resolveCurrency(wallet?.currency);
}

function walletLabel(tx: Transaction): string {
  if (tx.type === "transfer") {
    return `${tx.fromWallet?.name ?? "?"} → ${tx.toWallet?.name ?? "?"}`;
  }
  if (tx.type === "income") return tx.toWallet?.name ?? "—";
  return tx.fromWallet?.name ?? "—";
}

function matchesWallet(tx: Transaction, walletId: string): boolean {
  return tx.fromWalletId === walletId || tx.toWalletId === walletId;
}

function matchesBudget(tx: Transaction, budget: BudgetItem): boolean {
  if (tx.type !== "expense" || tx.isAdjustment) return false;
  const dateKey = tx.date.slice(0, 10);
  if (dateKey < budget.window.start || dateKey > budget.window.end) {
    return false;
  }
  if (tx.budgetId) return tx.budgetId === budget.id;
  return budget.categories.includes(tx.category);
}

function formatDayHeader(dateKey: string): string {
  const todayKey = getTodayKey();
  const yesterdayKey = getYesterdayKey();
  if (dateKey === todayKey) return "Today";
  if (dateKey === yesterdayKey) return "Yesterday";
  return parseDateKey(dateKey).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

interface TransactionsListProps {
  transactions: Transaction[];
  wallets: Wallet[];
  categories?: Category[];
  budgets?: BudgetItem[];
  onSelectTransaction?: (tx: Transaction) => void;
  onAddTransaction?: () => void;
}

export function TransactionsList({
  transactions,
  wallets,
  categories,
  budgets = [],
  onSelectTransaction,
  onAddTransaction,
}: TransactionsListProps) {
  const mode = useThemeStore((state) => state.mode);
  const categoryPool = useMemo(
    () =>
      categories ??
      peekCached<Category[]>(apiPaths.allCategories) ??
      peekCached<Category[]>(apiPaths.categories) ??
      [],
    [categories],
  );
  const categoryBySlug = useMemo(
    () => new Map(categoryPool.map((c) => [c.slug, c])),
    [categoryPool],
  );

  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [walletFilter, setWalletFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [budgetFilter, setBudgetFilter] = useState("");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);

  const selectedBudget = useMemo(
    () => budgets.find((b) => b.id === budgetFilter) ?? null,
    [budgets, budgetFilter],
  );

  const filteredTransactions = useMemo(() => {
    const query = search.trim().toLowerCase();

    return transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (walletFilter && !matchesWallet(tx, walletFilter)) return false;
      if (categoryFilter && tx.category !== categoryFilter) return false;
      if (selectedBudget && !matchesBudget(tx, selectedBudget)) return false;
      if (!query) return true;

      const catName = categoryBySlug.get(tx.category)?.name ?? tx.category;
      const haystack = [
        tx.note,
        tx.category,
        catName,
        tx.isAdjustment ? "adjustment" : "",
        typeConfig[tx.type].label,
        walletLabel(tx),
        tx.fromWallet?.name,
        tx.toWallet?.name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [
    transactions,
    typeFilter,
    walletFilter,
    categoryFilter,
    selectedBudget,
    search,
    categoryBySlug,
  ]);

  const visibleTransactions = useMemo(
    () => filteredTransactions.slice(0, visibleCount),
    [filteredTransactions, visibleCount],
  );
  const remainingCount = Math.max(
    0,
    filteredTransactions.length - visibleTransactions.length,
  );

  const dayGroups = useMemo(() => {
    const groups: Array<{
      dateKey: string;
      items: Transaction[];
      netByCurrency: Array<{ currency: CurrencyCode; net: number }>;
    }> = [];
    const byDate = new Map<string, Transaction[]>();

    for (const tx of visibleTransactions) {
      const key = tx.date.slice(0, 10);
      const list = byDate.get(key) ?? [];
      list.push(tx);
      byDate.set(key, list);
    }

    for (const [dateKey, items] of byDate) {
      const totals = new Map<CurrencyCode, number>();
      for (const tx of items) {
        if (tx.isAdjustment || tx.type === "transfer") continue;
        const cur = transactionCurrency(tx);
        const delta =
          tx.type === "income" ? Number(tx.amount) : -Number(tx.amount);
        totals.set(cur, Math.round(((totals.get(cur) ?? 0) + delta) * 100) / 100);
      }
      groups.push({
        dateKey,
        items,
        netByCurrency: Array.from(totals.entries()).map(([currency, net]) => ({
          currency,
          net,
        })),
      });
    }

    return groups;
  }, [visibleTransactions]);

  const hasActiveFilters =
    typeFilter !== "all" ||
    walletFilter !== "" ||
    categoryFilter !== "" ||
    budgetFilter !== "" ||
    search.trim() !== "";

  function clearFilters() {
    setTypeFilter("all");
    setWalletFilter("");
    setCategoryFilter("");
    setBudgetFilter("");
    setSearch("");
    setVisibleCount(PAGE_BATCH);
  }

  const filterCategoryOptions = useMemo(() => {
    const active = categoryPool.filter((c) => !c.archivedAt);
    return [
      { value: "", label: "All categories" },
      ...active.map((c) => ({ value: c.slug, label: c.name })),
    ];
  }, [categoryPool]);

  if (transactions.length === 0) {
    return (
      <EmptyState
        icon={Receipt}
        title="No transactions yet"
        description="Log an expense, income, or transfer to see your activity."
        actionLabel={onAddTransaction ? "Add transaction" : undefined}
        onAction={onAddTransaction}
      />
    );
  }

  return (
    <div className="space-y-3">
      {/* Search + clear */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 opacity-45" />
        <Input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setVisibleCount(PAGE_BATCH);
          }}
          placeholder="Search notes, categories, wallets…"
          aria-label="Search transactions"
          className="min-h-11 border-[var(--color-border)] bg-[var(--color-surface)] pr-11 pl-9"
        />
        {search && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearch("")}
            className="absolute top-1/2 right-0 flex h-11 w-11 -translate-y-1/2 items-center justify-center opacity-60 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Type filter chips */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { value: "all", label: "All" },
            { value: "expense", label: "Expense" },
            { value: "income", label: "Income" },
            { value: "transfer", label: "Transfer" },
          ] as const
        ).map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setTypeFilter(value);
              setVisibleCount(PAGE_BATCH);
            }}
            className={cn(
              "min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm",
              typeFilter === value
                ? "chip-active"
                : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Wallet, Category, Budget filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[8.5rem] flex-1 sm:flex-initial">
          <SelectPicker
            value={walletFilter}
            onChange={(val) => {
              setWalletFilter(val);
              setVisibleCount(PAGE_BATCH);
            }}
            aria-label="Filter by wallet"
            className="min-h-11"
            options={[
              { value: "", label: "All wallets" },
              ...wallets.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />
        </div>

        <div className="min-w-[8.5rem] flex-1 sm:flex-initial">
          <SelectPicker
            value={categoryFilter}
            onChange={(val) => {
              setCategoryFilter(val);
              setVisibleCount(PAGE_BATCH);
            }}
            aria-label="Filter by category"
            className="min-h-11"
            options={filterCategoryOptions}
          />
        </div>

        {budgets.length > 0 && (
          <div className="min-w-[8.5rem] flex-1 sm:flex-initial">
            <SelectPicker
              value={budgetFilter}
              onChange={(val) => {
                setBudgetFilter(val);
                setVisibleCount(PAGE_BATCH);
              }}
              aria-label="Filter by budget"
              className="min-h-11"
              options={[
                { value: "", label: "All budgets" },
                ...budgets.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border px-3 text-xs font-medium opacity-75 transition-colors hover:bg-[var(--color-surface-subtle)] hover:opacity-100"
            style={{ borderColor: "var(--color-border)" }}
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      {filteredTransactions.length === 0 ? (
        <EmptyState
          title="No matching transactions"
          description="Try clearing or adjusting your search and filter chips."
          actionLabel="Clear filters"
          onAction={clearFilters}
        />
      ) : (
        <div className="space-y-4">
          {dayGroups.map(({ dateKey, items, netByCurrency }) => (
            <section key={dateKey} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <h3 className="text-xs font-semibold tracking-wide uppercase opacity-65">
                  {formatDayHeader(dateKey)}
                </h3>
                {netByCurrency.length > 0 && (
                  <div className="font-data flex flex-wrap items-center gap-2 text-xs font-medium tabular-nums">
                    {netByCurrency.map(({ currency, net }) => (
                      <span
                        key={currency}
                        style={{
                          color:
                            net > 0
                              ? "var(--color-income)"
                              : net < 0
                                ? "var(--color-expense)"
                                : "var(--color-muted-foreground)",
                        }}
                      >
                        {net > 0 ? "+" : net < 0 ? "−" : ""}
                        {formatMoney(Math.abs(net), currency)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <HoloCard className="divide-y divide-[var(--color-border)] overflow-hidden p-0">
                {items.map((tx) => {
                  const config = typeConfig[tx.type];
                  const currency = transactionCurrency(tx);
                  const cat = categoryBySlug.get(tx.category);
                  const catLabel =
                    cat?.name ?? tx.category.replace(/_/g, " ");
                  const title =
                    tx.note?.trim() ||
                    (tx.type === "transfer" ? "Transfer" : catLabel);
                  const secondaryParts = [
                    walletLabel(tx),
                    tx.note?.trim() && tx.type !== "transfer" ? catLabel : null,
                    tx.isAdjustment ? "Adjustment" : null,
                    tx.excludeFromFlex && !tx.isAdjustment ? "No-budget" : null,
                  ].filter(Boolean);

                  const catColor =
                    tx.type !== "transfer" && cat
                      ? getReadableItemColor(cat.color, mode)
                      : config.color;
                  const LeadingIcon =
                    tx.type !== "transfer" && cat
                      ? getHabitIconComponent(cat.icon)
                      : config.icon;

                  const amountPrefix =
                    tx.type === "expense"
                      ? "−"
                      : tx.type === "income"
                        ? "+"
                        : "";

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => onSelectTransaction?.(tx)}
                      className="flex min-h-11 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-subtle)] active:bg-[var(--color-accent-surface)] sm:px-4"
                    >
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          background: `color-mix(in srgb, ${catColor} 14%, transparent)`,
                          color: catColor,
                        }}
                      >
                        {createElement(LeadingIcon, {
                          className: "h-4 w-4",
                        })}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium leading-snug break-words">
                          {title}
                        </p>
                        <p className="mt-0.5 text-xs opacity-65">
                          {secondaryParts.join(" · ")}
                        </p>
                      </div>

                      <span
                        className="font-data shrink-0 text-sm font-semibold tabular-nums"
                        style={{ color: config.color }}
                      >
                        {amountPrefix}
                        {formatMoney(tx.amount, currency)}
                      </span>
                    </button>
                  );
                })}
              </HoloCard>
            </section>
          ))}

          {remainingCount > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setVisibleCount((n) => n + PAGE_BATCH)}
              className="min-h-11 w-full rounded-xl text-xs font-medium sm:text-sm"
            >
              Load more ({remainingCount} remaining)
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
