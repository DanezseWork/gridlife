"use client";

import { createElement, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Repeat,
} from "lucide-react";
import {
  computeExpenseBudgetWarnings,
  ExpenseBudgetPicker,
} from "@/components/expense-budget-picker";
import { IncomeSourceChips } from "@/components/income-source-chips";
import { ScheduleFields } from "@/components/schedule-fields";
import { ToggleSwitch } from "@/components/toggle-switch";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  BudgetItem,
  Category,
  PlannedFrequency,
  Transaction,
  Wallet,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { getTodayKey, getTomorrowKey, getYesterdayKey } from "@/lib/dates";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { getWalletIconComponent } from "@/lib/wallet-icons";
import { useThemeStore } from "@/store/theme";

const TOP_EXPENSE_CHIPS = 6;

interface NewTransactionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  budgets: BudgetItem[];
  budgetCurrency: string;
  todayKey: string;
  defaultSpendWalletName?: string | null;
  defaultRepeatOpen?: boolean;
  onCategoryCreated: (created: Category) => void;
  onCreated: () => Promise<void>;
  onCreateTransaction: (payload: {
    kind: "now" | "scheduled" | "recurring";
    type: "income" | "expense" | "transfer";
    amount: number;
    date: string;
    category: string;
    budgetId: string | null;
    excludeFromFlex: boolean;
    autoPost: boolean;
    note: string;
    fromWalletId: string;
    toWalletId: string;
    scheduledDate: string;
    frequency: PlannedFrequency;
    weeklyDays: number[];
    monthlyDays: number[];
    yearlyDays: Array<{ month: number; day: number }>;
    startDate: string;
    endDate: string;
  }) => Promise<void>;
}

function resolveDefaultWalletId(
  wallets: Wallet[],
  defaultSpendWalletName?: string | null,
): string {
  if (wallets.length === 0) return "";
  const target = defaultSpendWalletName?.trim().toLowerCase();
  if (target) {
    const match = wallets.find((w) => w.name.trim().toLowerCase() === target);
    if (match) return match.id;
  }
  return wallets[0].id;
}

function NewTransactionFormBody({
  wallets,
  categories,
  transactions,
  budgets,
  budgetCurrency,
  todayKey,
  defaultSpendWalletName,
  defaultRepeatOpen,
  onCategoryCreated,
  onClose,
  onCreateTransaction,
}: Omit<NewTransactionSheetProps, "open" | "onOpenChange" | "onCreated"> & {
  onClose: () => void;
}) {
  const mode = useThemeStore((state) => state.mode);
  const today = getTodayKey();
  const yesterday = getYesterdayKey();
  const tomorrow = getTomorrowKey();

  const defaultFromWalletId = resolveDefaultWalletId(
    wallets,
    defaultSpendWalletName,
  );
  const defaultToWalletId =
    wallets.find((w) => w.id !== defaultFromWalletId)?.id ??
    defaultFromWalletId;

  const [amount, setAmount] = useState("");
  const [txType, setTxType] = useState<"expense" | "income" | "transfer">(
    "expense",
  );
  const [category, setCategory] = useState<string>("other");
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [fromWalletId, setFromWalletId] = useState(defaultFromWalletId);
  const [toWalletId, setToWalletId] = useState(defaultToWalletId);
  const [selectedBudgetId, setSelectedBudgetId] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [dateMode, setDateMode] = useState<"today" | "yesterday" | "pick">(
    "today",
  );
  const [note, setNote] = useState("");
  const [repeatOpen, setRepeatOpen] = useState(Boolean(defaultRepeatOpen));
  const [repeatKind, setRepeatKind] = useState<"recurring" | "scheduled">(
    "recurring",
  );
  const [scheduledDate, setScheduledDate] = useState(tomorrow);
  const [frequency, setFrequency] = useState<PlannedFrequency>("monthly");
  const [weeklyDays, setWeeklyDays] = useState<number[]>([1]);
  const [monthlyDays, setMonthlyDays] = useState<number[]>([1]);
  const [yearlyDays, setYearlyDays] = useState<
    Array<{ month: number; day: number }>
  >([{ month: 1, day: 1 }]);
  const [recurringStartDate, setRecurringStartDate] = useState(today);
  const [recurringEndDate, setRecurringEndDate] = useState("");
  const [autoPost, setAutoPost] = useState(true);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [excludeFromFlex, setExcludeFromFlex] = useState(false);
  const [overdraftConfirmOpen, setOverdraftConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const txTiming: "now" | "scheduled" | "recurring" = repeatOpen
    ? repeatKind
    : "now";

  const activeFromWalletId = wallets.some((w) => w.id === fromWalletId)
    ? fromWalletId
    : defaultFromWalletId;
  const activeToWalletId = wallets.some((w) => w.id === toWalletId)
    ? toWalletId
    : defaultToWalletId;

  const fromWallet = useMemo(
    () => wallets.find((w) => w.id === activeFromWalletId),
    [wallets, activeFromWalletId],
  );
  const toWallet = useMemo(
    () => wallets.find((w) => w.id === activeToWalletId),
    [wallets, activeToWalletId],
  );

  const fromCurrency = resolveCurrency(fromWallet?.currency);
  const toCurrency = resolveCurrency(toWallet?.currency);
  const txCurrency =
    txType === "expense"
      ? fromCurrency
      : txType === "income"
        ? toCurrency
        : fromCurrency;

  const transferTargets = useMemo(
    () =>
      wallets.filter(
        (w) =>
          w.id !== activeFromWalletId &&
          resolveCurrency(w.currency) === fromCurrency,
      ),
    [wallets, activeFromWalletId, fromCurrency],
  );
  const effectiveToWalletId = useMemo(() => {
    if (txType !== "transfer") return activeToWalletId;
    if (transferTargets.length === 0) return "";
    return transferTargets.some((w) => w.id === activeToWalletId)
      ? activeToWalletId
      : transferTargets[0].id;
  }, [txType, activeToWalletId, transferTargets]);

  const categoryUsageCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.isAdjustment || tx.type !== txType) continue;
      counts.set(tx.category, (counts.get(tx.category) ?? 0) + 1);
    }
    return counts;
  }, [transactions, txType]);

  const expenseCategories = useMemo(() => {
    const filtered = categories.filter(
      (c) => !c.archivedAt && (c.kind === "expense" || c.kind === "both"),
    );
    return filtered.slice().sort((a, b) => {
      const diff =
        (categoryUsageCount.get(b.slug) ?? 0) -
        (categoryUsageCount.get(a.slug) ?? 0);
      if (diff !== 0) return diff;
      return a.sortOrder - b.sortOrder;
    });
  }, [categories, categoryUsageCount]);

  const effectiveCategory = useMemo(() => {
    if (txType === "transfer") return "other";
    if (txType === "income") {
      const incomeActive = categories.filter(
        (c) => !c.archivedAt && (c.kind === "income" || c.kind === "both"),
      );
      if (incomeActive.some((c) => c.slug === category)) return category;
      return (
        incomeActive.find((c) => c.slug === "income")?.slug ??
        incomeActive[0]?.slug ??
        "income"
      );
    }
    if (expenseCategories.some((c) => c.slug === category)) return category;
    const preferred = repeatOpen ? "bills" : "other";
    return (
      expenseCategories.find((c) => c.slug === preferred)?.slug ??
      expenseCategories[0]?.slug ??
      preferred
    );
  }, [txType, categories, category, expenseCategories, repeatOpen]);

  const visibleExpenseCategories = useMemo(() => {
    if (showAllCategories || expenseCategories.length <= TOP_EXPENSE_CHIPS) {
      return expenseCategories;
    }
    const top = expenseCategories.slice(0, TOP_EXPENSE_CHIPS);
    if (!top.some((c) => c.slug === effectiveCategory)) {
      const chosen = expenseCategories.find((c) => c.slug === effectiveCategory);
      if (chosen) {
        return [...top.slice(0, TOP_EXPENSE_CHIPS - 1), chosen];
      }
    }
    return top;
  }, [expenseCategories, showAllCategories, effectiveCategory]);

  const parsedAmount = parseFloat(amount);
  const resolvedBudgetCurrency = resolveCurrency(budgetCurrency);
  const budgetWarnings = useMemo(() => {
    if (txTiming !== "now" || txType !== "expense") return [];
    return computeExpenseBudgetWarnings({
      budgets,
      amount: parsedAmount,
      txDate: date,
      category: effectiveCategory,
      selectedBudgetId,
    });
  }, [
    txTiming,
    txType,
    budgets,
    parsedAmount,
    date,
    effectiveCategory,
    selectedBudgetId,
  ]);

  const isFutureDate = txTiming === "now" && date > today;
  const invalidScheduledDate =
    txTiming === "scheduled" && scheduledDate <= today;
  const invalidRecurringSchedule =
    txTiming === "recurring" &&
    ((frequency === "weekly" && weeklyDays.length === 0) ||
      (frequency === "monthly" && monthlyDays.length === 0) ||
      (frequency === "yearly" && yearlyDays.length === 0));
  const expenseExceedsBalance =
    txTiming === "now" &&
    txType === "expense" &&
    fromWallet != null &&
    !Number.isNaN(parsedAmount) &&
    parsedAmount > Number(fromWallet.balance);
  const projectedBalance =
    fromWallet != null && !Number.isNaN(parsedAmount)
      ? Number(fromWallet.balance) - parsedAmount
      : 0;

  const minAmount = txTiming === "now" && txType === "expense" ? 0 : 0.01;
  const canCreate =
    amount.trim() !== "" &&
    !Number.isNaN(parsedAmount) &&
    parsedAmount >= minAmount &&
    !isFutureDate &&
    !invalidScheduledDate &&
    !invalidRecurringSchedule &&
    !submitting &&
    !(txType === "income" && !activeToWalletId) &&
    !(txType === "expense" && !activeFromWalletId) &&
    !(
      txType === "transfer" &&
      (transferTargets.length === 0 || !effectiveToWalletId)
    );

  async function submitConfirmed() {
    if (!canCreate) return;
    setSubmitting(true);
    try {
      await onCreateTransaction({
        kind: txTiming,
        type: txType,
        amount: parsedAmount,
        date,
        category: effectiveCategory,
        budgetId: txType === "expense" ? selectedBudgetId : null,
        excludeFromFlex: txType === "expense" ? excludeFromFlex : false,
        autoPost: txType === "income" ? autoPost : true,
        note: note.trim(),
        fromWalletId: activeFromWalletId,
        toWalletId:
          txType === "transfer" ? effectiveToWalletId : activeToWalletId,
        scheduledDate,
        frequency,
        weeklyDays,
        monthlyDays,
        yearlyDays,
        startDate: recurringStartDate,
        endDate: recurringEndDate,
      });
      setOverdraftConfirmOpen(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    if (txTiming === "now" && expenseExceedsBalance) {
      setOverdraftConfirmOpen(true);
      return;
    }
    void submitConfirmed();
  }

  const multiCurrency =
    new Set(wallets.map((w) => resolveCurrency(w.currency))).size > 1;

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* 1. Amount first — large, numeric keypad, wallet currency */}
        <div className="space-y-1.5">
          <Label htmlFor="new-tx-amount">Amount</Label>
          <div
            className="flex items-center gap-2 rounded-2xl border px-3.5 py-2"
            style={{
              background: "var(--color-surface-subtle)",
              borderColor: "var(--color-border)",
            }}
          >
            <span className="font-data text-sm font-semibold opacity-65">
              {txCurrency}
            </span>
            <input
              id="new-tx-amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min={minAmount === 0 ? "0" : "0.01"}
              autoFocus
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-data min-h-11 min-w-0 flex-1 bg-transparent text-3xl font-bold tabular-nums outline-none"
            />
          </div>
          {budgetWarnings.map((w) => (
            <p
              key={w.budgetId}
              className="font-data flex items-center gap-1.5 text-xs tabular-nums"
              style={{
                color:
                  w.status === "over"
                    ? "var(--color-expense)"
                    : "var(--color-warning)",
              }}
            >
              <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
              <span>
                {w.name}: {formatMoney(w.spentAfter, resolvedBudgetCurrency)} of{" "}
                {formatMoney(w.amount, resolvedBudgetCurrency)} after this
              </span>
            </p>
          ))}
        </div>

        {/* 2. Type as a 3-chip row (Expense default) */}
        <div className="grid grid-cols-3 gap-2">
          {(["expense", "income", "transfer"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTxType(t);
                if (t === "income") {
                  setCategory("income");
                  setAutoPost(false);
                } else {
                  setAutoPost(true);
                  if (t === "expense") {
                    setCategory(repeatOpen ? "bills" : "other");
                  }
                }
              }}
              className={cn(
                "min-h-11 rounded-xl border px-2 text-xs font-medium capitalize transition-colors sm:text-sm",
                txType === t
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {/* 3. Category as chips (most used first, "More" for the rest) */}
        {txType === "expense" && (
          <div className="space-y-2">
            <Label>Category</Label>
            <div className="flex flex-wrap gap-1.5">
              {visibleExpenseCategories.map((cat) => {
                const selected = effectiveCategory === cat.slug;
                const catColor = getReadableItemColor(cat.color, mode);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCategory(cat.slug)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm",
                      selected
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                    )}
                  >
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center"
                      style={{ color: catColor }}
                    >
                      {createElement(getHabitIconComponent(cat.icon), {
                        className: "h-3.5 w-3.5",
                      })}
                    </span>
                    <span>{cat.name}</span>
                  </button>
                );
              })}

              {expenseCategories.length > TOP_EXPENSE_CHIPS && (
                <button
                  type="button"
                  onClick={() => setShowAllCategories((v) => !v)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-dashed border-[var(--color-border)] px-3 text-xs font-medium opacity-75 hover:opacity-100"
                >
                  {showAllCategories
                    ? "Less"
                    : `More (${expenseCategories.length - TOP_EXPENSE_CHIPS})`}
                </button>
              )}
            </div>
          </div>
        )}

        {txType === "income" && (
          <IncomeSourceChips
            categories={categories}
            value={effectiveCategory}
            onChange={setCategory}
            onCategoryCreated={onCategoryCreated}
          />
        )}

        {/* 4. Wallet chips (default spend wallet preselected) */}
        {(txType === "expense" || txType === "transfer") && (
          <div className="space-y-2">
            <Label>{txType === "transfer" ? "From wallet" : "Wallet"}</Label>
            <div className="flex flex-wrap gap-1.5">
              {wallets.map((w) => {
                const selected = activeFromWalletId === w.id;
                const wColor = getReadableItemColor(w.color, mode);
                const WIcon = getWalletIconComponent(w.icon);
                return (
                  <button
                    key={w.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFromWalletId(w.id)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm",
                      selected
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                    )}
                  >
                    <WIcon className="h-3.5 w-3.5" style={{ color: wColor }} />
                    <span>{w.name}</span>
                    {multiCurrency && (
                      <span className="font-data text-[10px] opacity-65">
                        {resolveCurrency(w.currency)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(txType === "income" || txType === "transfer") && (
          <div className="space-y-2">
            <Label>{txType === "transfer" ? "To wallet" : "Wallet"}</Label>
            {txType === "transfer" && transferTargets.length === 0 ? (
              <p className="text-xs text-[var(--color-expense)]">
                No other wallets share {fromCurrency}. Add another{" "}
                {fromCurrency} wallet to transfer.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {(txType === "transfer" ? transferTargets : wallets).map((w) => {
                  const selected =
                    (txType === "transfer"
                      ? effectiveToWalletId
                      : activeToWalletId) === w.id;
                  const wColor = getReadableItemColor(w.color, mode);
                  const WIcon = getWalletIconComponent(w.icon);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setToWalletId(w.id)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm",
                        selected
                          ? "chip-active"
                          : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                      )}
                    >
                      <WIcon
                        className="h-3.5 w-3.5"
                        style={{ color: wColor }}
                      />
                      <span>{w.name}</span>
                      {multiCurrency && (
                        <span className="font-data text-[10px] opacity-65">
                          {resolveCurrency(w.currency)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {txType === "expense" &&
          txTiming === "now" &&
          expenseExceedsBalance && (
            <p className="text-xs text-[var(--color-expense)]">
              This expense exceeds the wallet balance. You&apos;ll be asked to
              confirm before creating it.
            </p>
          )}

        {/* 5. Budget chips (when logging an immediate expense) */}
        {txType === "expense" && !repeatOpen && (
          <ExpenseBudgetPicker
            budgets={budgets}
            today={todayKey}
            txDate={date}
            category={effectiveCategory}
            selectedBudgetId={selectedBudgetId}
            onChange={setSelectedBudgetId}
          />
        )}

        {/* 6. Date as chips (Today / Yesterday / Pick) */}
        {!repeatOpen && (
          <div className="space-y-2">
            <Label>Date</Label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "today", label: "Today", val: today },
                  { id: "yesterday", label: "Yesterday", val: yesterday },
                  { id: "pick", label: "Pick", val: null },
                ] as const
              ).map(({ id, label, val }) => {
                const active = dateMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setDateMode(id);
                      if (val) setDate(val);
                    }}
                    className={cn(
                      "min-h-11 rounded-xl border px-2 text-xs font-medium transition-colors sm:text-sm",
                      active
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {dateMode === "pick" && (
              <Input
                type="date"
                aria-label="Transaction date"
                value={date}
                max={today}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-11"
              />
            )}
          </div>
        )}

        {/* 7. Note */}
        <div className="space-y-2">
          <Label htmlFor="new-tx-note">Note (optional)</Label>
          <Input
            id="new-tx-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              txType === "expense" && parsedAmount === 0
                ? "What was covered?"
                : "Add a note"
            }
            className="min-h-11"
          />
        </div>

        {/* 8. Repeat as a single row that expands into schedule fields */}
        <div
          className="rounded-2xl border"
          style={{
            background: "var(--color-surface-subtle)",
            borderColor: "var(--color-border)",
          }}
        >
          <button
            type="button"
            aria-expanded={repeatOpen}
            onClick={() => {
              const next = !repeatOpen;
              setRepeatOpen(next);
              if (next && txType === "expense" && category === "other") {
                setCategory("bills");
              }
            }}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2 text-left"
          >
            <span className="flex items-center gap-2 text-xs font-medium sm:text-sm">
              <Repeat className="h-4 w-4 opacity-70" />
              <span>Repeat / schedule</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs opacity-65">
              <span>{repeatOpen ? "On" : "Off"}</span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 transition-transform",
                  repeatOpen && "rotate-180",
                )}
              />
            </span>
          </button>

          {repeatOpen && (
            <div
              className="space-y-4 border-t p-3.5"
              style={{ borderColor: "var(--color-border)" }}
            >
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "recurring", label: "Recurring" },
                    { value: "scheduled", label: "One-time date" },
                  ] as const
                ).map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setRepeatKind(value)}
                    className={cn(
                      "min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors",
                      repeatKind === value
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <ScheduleFields
                timing={repeatKind}
                scheduledDate={scheduledDate}
                onScheduledDateChange={setScheduledDate}
                minScheduledDate={tomorrow}
                frequency={frequency}
                onFrequencyChange={setFrequency}
                weeklyDays={weeklyDays}
                onWeeklyDaysChange={setWeeklyDays}
                monthlyDays={monthlyDays}
                onMonthlyDaysChange={setMonthlyDays}
                yearlyDays={yearlyDays}
                onYearlyDaysChange={setYearlyDays}
                startDate={recurringStartDate}
                onStartDateChange={setRecurringStartDate}
                endDate={recurringEndDate}
                onEndDateChange={setRecurringEndDate}
              />

              {txType === "income" && (
                <div
                  className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5"
                  style={{
                    background: "var(--color-surface)",
                    borderColor: "var(--color-border)",
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium sm:text-sm">
                      Post automatically on the date?
                    </p>
                    <p className="text-[11px] opacity-60">
                      Off: shows as Expected until you mark it received
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={autoPost}
                    onCheckedChange={setAutoPost}
                    aria-label="Post automatically on the date?"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* 9. More options disclosure (exclude from spending budget) */}
        {txType === "expense" && !repeatOpen && (
          <div
            className="rounded-2xl border"
            style={{ borderColor: "var(--color-border)" }}
          >
            <button
              type="button"
              aria-expanded={moreOptionsOpen}
              onClick={() => setMoreOptionsOpen((v) => !v)}
              className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-medium opacity-75 hover:opacity-100 sm:text-sm"
            >
              <span>More options</span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 transition-transform",
                  moreOptionsOpen && "rotate-180",
                )}
              />
            </button>

            {moreOptionsOpen && (
              <div
                className="flex items-center justify-between gap-3 border-t px-3.5 py-3"
                style={{ borderColor: "var(--color-border)" }}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium sm:text-sm">
                    Exclude from spending budget
                  </p>
                  <p className="text-[11px] opacity-60">
                    One-off cost not counted this period
                  </p>
                </div>
                <ToggleSwitch
                  checked={excludeFromFlex}
                  onCheckedChange={setExcludeFromFlex}
                  aria-label="Exclude from spending budget"
                />
              </div>
            )}
          </div>
        )}

        {isFutureDate && (
          <p className="text-xs text-[var(--color-expense)]">
            Immediate transactions cannot be dated in the future.
          </p>
        )}

        {invalidScheduledDate && (
          <p className="text-xs text-[var(--color-expense)]">
            Scheduled transactions must use a future date.
          </p>
        )}

        {invalidRecurringSchedule && (
          <p className="text-xs text-[var(--color-expense)]">
            Select at least one day or date for this recurring plan.
          </p>
        )}

        <Button
          type="submit"
          disabled={!canCreate}
          variant="accent"
          className="min-h-11 w-full rounded-xl text-sm font-semibold"
        >
          {submitting
            ? "Saving…"
            : txTiming === "now"
              ? "Save transaction"
              : txTiming === "scheduled"
                ? "Schedule"
                : "Set recurring"}
        </Button>
      </form>

      <Dialog
        open={overdraftConfirmOpen}
        onOpenChange={setOverdraftConfirmOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm overdraft expense</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm opacity-75">
              This expense will put{" "}
              <span className="font-medium text-[var(--color-inverse)]">
                {fromWallet?.name}
              </span>{" "}
              into a negative balance.
            </p>
            <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3 text-sm">
              <div className="flex justify-between gap-4">
                <span className="opacity-65">Current balance</span>
                <span className="font-data tabular-nums">
                  {formatMoney(fromWallet?.balance ?? "0", fromCurrency)}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="opacity-65">Expense</span>
                <span className="font-data tabular-nums text-[var(--color-expense)]">
                  −{formatMoney(parsedAmount, fromCurrency)}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-t border-[var(--color-border)] pt-2">
                <span className="opacity-65">New balance</span>
                <span className="font-data tabular-nums text-[var(--color-expense)]">
                  {formatMoney(projectedBalance, fromCurrency)}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setOverdraftConfirmOpen(false)}
                className="min-h-11 flex-1"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="accent"
                disabled={submitting}
                onClick={() => void submitConfirmed()}
                className="min-h-11 flex-1"
              >
                {submitting ? "Creating…" : "Confirm expense"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NewTransactionSheet({
  open,
  onOpenChange,
  wallets,
  categories,
  transactions,
  budgets,
  budgetCurrency,
  todayKey,
  defaultSpendWalletName,
  defaultRepeatOpen = false,
  onCategoryCreated,
  onCreateTransaction,
}: NewTransactionSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="responsive" size="md">
        <SheetHeader>
          <SheetTitle>New transaction</SheetTitle>
        </SheetHeader>
        {open && (
          <NewTransactionFormBody
            key={`new-tx:${defaultRepeatOpen ? "repeat" : "now"}:${defaultSpendWalletName ?? ""}`}
            wallets={wallets}
            categories={categories}
            transactions={transactions}
            budgets={budgets}
            budgetCurrency={budgetCurrency}
            todayKey={todayKey}
            defaultSpendWalletName={defaultSpendWalletName}
            defaultRepeatOpen={defaultRepeatOpen}
            onCategoryCreated={onCategoryCreated}
            onClose={() => onOpenChange(false)}
            onCreateTransaction={onCreateTransaction}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
