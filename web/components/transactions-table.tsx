"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Search,
  X,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { Input } from "@/components/ui/input";
import { SelectPicker } from "@/components/select-picker";
import {
  TablePagination,
  useTablePagination,
} from "@/components/table-pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  apiPaths,
  peekCached,
  type Category,
  type Transaction,
  type Wallet,
} from "@/lib/api";
import {
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { parseDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const typeConfig = {
  income: { icon: ArrowDownLeft, color: "var(--color-income)", label: "Income" },
  expense: { icon: ArrowUpRight, color: "var(--color-expense)", label: "Expense" },
  transfer: { icon: ArrowRightLeft, color: "var(--color-inverse)", label: "Transfer" },
} as const;

type TypeFilter = "all" | Transaction["type"];

function transactionCurrency(tx: Transaction): CurrencyCode {
  const wallet =
    tx.type === "income"
      ? tx.toWallet
      : tx.type === "expense"
        ? tx.fromWallet
        : tx.toWallet ?? tx.fromWallet;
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

interface TransactionsTableProps {
  transactions: Transaction[];
  wallets: Wallet[];
  categories?: Category[];
  onSelectTransaction?: (tx: Transaction) => void;
}

export function TransactionsTable({
  transactions,
  wallets,
  categories,
  onSelectTransaction,
}: TransactionsTableProps) {
  const categoryNameBySlug = useMemo(() => {
    const pool =
      categories ??
      peekCached<Category[]>(apiPaths.allCategories) ??
      peekCached<Category[]>(apiPaths.categories) ??
      [];
    return new Map(pool.map((c) => [c.slug, c.name]));
  }, [categories]);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [walletFilter, setWalletFilter] = useState("");
  const [search, setSearch] = useState("");

  const filteredTransactions = useMemo(() => {
    const query = search.trim().toLowerCase();

    return transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (walletFilter && !matchesWallet(tx, walletFilter)) return false;
      if (!query) return true;

      const haystack = [
        tx.note,
        tx.category,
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
  }, [transactions, typeFilter, walletFilter, search]);

  const hasActiveFilters =
    typeFilter !== "all" || walletFilter !== "" || search.trim() !== "";

  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    paginatedItems,
  } = useTablePagination(filteredTransactions, [
    typeFilter,
    walletFilter,
    search,
    transactions.length,
  ]);

  function clearFilters() {
    setTypeFilter("all");
    setWalletFilter("");
    setSearch("");
  }

  if (transactions.length === 0) {
    return (
      <HoloCard>
        <p className="text-center text-sm opacity-60 sm:text-base">
          No transactions yet.
        </p>
      </HoloCard>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 opacity-40" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes, wallets…"
            className="min-h-10 border-[var(--color-border)] bg-transparent pl-9"
          />
        </div>

        <SelectPicker
          value={walletFilter}
          onChange={setWalletFilter}
          aria-label="Filter by wallet"
          className="min-h-10 sm:min-h-10"
          options={[
            { value: "", label: "All wallets" },
            ...wallets.map((wallet) => ({
              value: wallet.id,
              label: wallet.name,
            })),
          ]}
        />

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm opacity-70 transition-colors hover:bg-[var(--color-surface-subtle)] hover:opacity-100"
            style={{ borderColor: "var(--color-border)" }}
          >
            <X className="h-4 w-4" />
            Clear
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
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
            onClick={() => setTypeFilter(value)}
            className={cn(
              "min-h-9 rounded-lg border px-3 py-1.5 text-xs transition-colors sm:text-sm",
              typeFilter === value
                ? "chip-active"
                : "border-[var(--color-border)] opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <HoloCard className="overflow-hidden p-0">
        {filteredTransactions.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm opacity-60 sm:text-base">
            No transactions match your filters.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-[var(--color-border)] hover:bg-transparent">
                <TableHead className="pl-4 text-xs opacity-60 sm:text-sm">
                  Date
                </TableHead>
                <TableHead className="text-xs opacity-60 sm:text-sm">
                  Type
                </TableHead>
                <TableHead className="text-xs opacity-60 sm:text-sm">
                  Description
                </TableHead>
                <TableHead className="hidden text-xs opacity-60 sm:table-cell sm:text-sm">
                  Wallet
                </TableHead>
                <TableHead className="pr-4 text-right text-xs opacity-60 sm:text-sm">
                  Amount
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedItems.map((tx) => {
                const config = typeConfig[tx.type];
                const Icon = config.icon;
                const currency = transactionCurrency(tx);

                const showCategoryChip =
                  Boolean(tx.category) &&
                  tx.category !== "other" &&
                  !(tx.type === "income" && tx.category === "income");

                return (
                  <TableRow
                    key={tx.id}
                    tabIndex={onSelectTransaction ? 0 : undefined}
                    role={onSelectTransaction ? "button" : undefined}
                    onClick={
                      onSelectTransaction
                        ? () => onSelectTransaction(tx)
                        : undefined
                    }
                    onKeyDown={
                      onSelectTransaction
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectTransaction(tx);
                            }
                          }
                        : undefined
                    }
                    className={cn(
                      "border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]",
                      onSelectTransaction && "cursor-pointer",
                    )}
                  >
                    <TableCell className="pl-4 font-data text-xs tabular-nums sm:text-sm">
                      {parseDateKey(tx.date.slice(0, 10)).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      <span
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium sm:text-sm"
                        style={{
                          color: config.color,
                          background: `color-mix(in srgb, ${config.color} 12%, transparent)`,
                        }}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        {config.label}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[10rem] sm:max-w-none">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate">
                          {tx.note || config.label}
                        </span>
                        {tx.isAdjustment && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium opacity-80"
                            style={{
                              background: "var(--color-surface-subtle)",
                              border: "1px solid var(--color-border)",
                            }}
                          >
                            Adjustment
                          </span>
                        )}
                        {showCategoryChip && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] opacity-70"
                            style={{
                              background: "var(--color-surface-subtle)",
                              border: "1px solid var(--color-border)",
                            }}
                          >
                            {categoryNameBySlug.get(tx.category) ??
                              tx.category.replace(/_/g, " ")}
                          </span>
                        )}
                        {tx.excludeFromFlex && !tx.isAdjustment && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] opacity-65"
                            style={{
                              background: "var(--color-surface-subtle)",
                              border: "1px solid var(--color-border)",
                            }}
                          >
                            no-budget
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[12rem] truncate opacity-70 sm:table-cell">
                      {walletLabel(tx)}
                    </TableCell>
                    <TableCell
                      className="pr-4 text-right font-data text-xs font-medium tabular-nums sm:text-sm"
                      style={{ color: config.color }}
                    >
                      {tx.type === "expense"
                        ? "-"
                        : tx.type === "income"
                          ? "+"
                          : ""}
                      {formatMoney(tx.amount, currency)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <TablePagination
          totalItems={filteredTransactions.length}
          page={page}
          pageSize={pageSize}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </HoloCard>

      {hasActiveFilters && filteredTransactions.length > 0 && (
        <p className="text-xs opacity-50 sm:text-sm">
          {filteredTransactions.length} of {transactions.length} transactions
          match your filters
        </p>
      )}
    </div>
  );
}
