"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Plus } from "lucide-react";
import { BudgetDetailSheet } from "@/components/budget-detail-sheet";
import {
  BudgetFormSheet,
  type BudgetFormPayload,
} from "@/components/budget-form-sheet";
import { BudgetsSection } from "@/components/budgets-section";
import { CashFlowCard } from "@/components/cash-flow-card";
import { EditTransactionSheet } from "@/components/edit-transaction-sheet";
import {
  computeExpenseBudgetWarnings,
  ExpenseBudgetPicker,
} from "@/components/expense-budget-picker";
import { HoloCard } from "@/components/holo-card";
import { IncomeSourceChips } from "@/components/income-source-chips";
import { NetworkChart } from "@/components/network-chart";
import { NetworkPredictionChart } from "@/components/network-prediction-chart";
import { NetworkTotals } from "@/components/network-totals";
import { PageContainer } from "@/components/page-container";
import { PlannedQueueTable } from "@/components/planned-queue-table";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { ScheduleFields } from "@/components/schedule-fields";
import { SelectPicker } from "@/components/select-picker";
import { ToggleSwitch } from "@/components/toggle-switch";
import { TransactionsTable } from "@/components/transactions-table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WalletDialog } from "@/components/wallet-dialog";
import {
  api,
  ApiError,
  apiPaths,
  peekCached,
  type BudgetItem,
  type BudgetsOverview,
  type Category,
  type FinanceSummary,
  type PlannedQueueItem,
  type Transaction,
  type Wallet,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { getTodayKey, getTomorrowKey, parseDateKey } from "@/lib/dates";
import { nextHabitColor } from "@/lib/habit-colors";
import { cn } from "@/lib/utils";
import { getWalletIconComponent } from "@/lib/wallet-icons";
import { useThemeStore } from "@/store/theme";

function formatTodayLabel(): string {
  const date = parseDateKey(getTodayKey());
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function WalletGrid({
  wallets,
  onAddWallet,
  onEditWallet,
}: {
  wallets: Wallet[];
  onAddWallet: () => void;
  onEditWallet: (wallet: Wallet) => void;
}) {
  const mode = useThemeStore((state) => state.mode);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-1 xl:grid-cols-2">
      {wallets.map((wallet) => {
        const Icon = getWalletIconComponent(wallet.icon);
        const walletCurrency = resolveCurrency(wallet.currency);
        const displayColor = getReadableItemColor(wallet.color, mode);
        const isNegative = Number(wallet.balance) < 0;

        return (
          <button
            key={wallet.id}
            type="button"
            onClick={() => onEditWallet(wallet)}
            className="group text-left transition-transform active:scale-[0.99]"
          >
            <HoloCard className="min-h-[120px] min-w-0 transition-colors group-hover:border-[color-mix(in_srgb,var(--color-inverse)_24%,transparent)]">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      background: `color-mix(in srgb, ${displayColor} 15%, transparent)`,
                    }}
                  >
                    <Icon className="h-4 w-4" style={{ color: displayColor }} />
                  </div>
                  <span className="min-w-0 break-words text-sm font-medium leading-snug opacity-80 sm:text-base">
                    {wallet.name}
                  </span>
                </div>
                <p
                  className="font-data text-xl font-bold tabular-nums sm:text-2xl"
                  style={{
                    color: isNegative
                      ? "var(--color-expense)"
                      : "var(--color-inverse)",
                  }}
                >
                  {formatMoney(wallet.balance, walletCurrency)}
                </p>
                <p className="text-xs opacity-50 sm:text-sm">{walletCurrency}</p>
              </div>
            </HoloCard>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onAddWallet}
        className="btn-accent-ghost group flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-2xl transition-colors sm:min-h-[140px]"
      >
        <span
          className="flex h-10 w-10 items-center justify-center rounded-full transition-transform group-hover:scale-105"
          style={{ background: "var(--color-accent-surface)" }}
        >
          <Plus className="h-5 w-5" strokeWidth={2.5} />
        </span>
        <span className="text-sm font-medium sm:text-base">Add Wallet</span>
      </button>
    </div>
  );
}

function hasCachedFinanceData(month: string): boolean {
  return (
    peekCached(apiPaths.wallets) !== undefined &&
    peekCached(apiPaths.transactions) !== undefined &&
    peekCached(apiPaths.plannedQueue) !== undefined &&
    peekCached(apiPaths.financeSummary(month)) !== undefined
  );
}

export default function FinancePage() {
  const currentMonth = getTodayKey().slice(0, 7);

  const [wallets, setWallets] = useState<Wallet[]>(
    () => peekCached<Wallet[]>(apiPaths.wallets) ?? [],
  );
  const [transactions, setTransactions] = useState<Transaction[]>(
    () => peekCached<Transaction[]>(apiPaths.transactions) ?? [],
  );
  const [plannedQueue, setPlannedQueue] = useState<PlannedQueueItem[]>(
    () => peekCached<PlannedQueueItem[]>(apiPaths.plannedQueue) ?? [],
  );
  const [financeSummary, setFinanceSummary] = useState<FinanceSummary | null>(
    () =>
      peekCached<FinanceSummary>(apiPaths.financeSummary(currentMonth)) ?? null,
  );
  const [categories, setCategories] = useState<Category[]>(
    () => peekCached<Category[]>(apiPaths.categories) ?? [],
  );
  const [budgetsOverview, setBudgetsOverview] =
    useState<BudgetsOverview | null>(
      () =>
        peekCached<BudgetsOverview>(apiPaths.allBudgets) ??
        peekCached<BudgetsOverview>(apiPaths.budgets) ??
        null,
    );
  const [loading, setLoading] = useState(
    () => !hasCachedFinanceData(currentMonth),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [walletDialogOpen, setWalletDialogOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [editingTransaction, setEditingTransaction] =
    useState<Transaction | null>(null);
  const [budgetFormOpen, setBudgetFormOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetItem | null>(null);
  const [viewingBudgetId, setViewingBudgetId] = useState<string | null>(null);

  const [txTiming, setTxTiming] = useState<"now" | "scheduled" | "recurring">(
    "now",
  );
  const [txType, setTxType] = useState<"income" | "expense" | "transfer">(
    "expense",
  );
  const [category, setCategory] = useState<string>("other");
  const [selectedBudgetId, setSelectedBudgetId] = useState<string | null>(null);
  const [autoPost, setAutoPost] = useState<boolean>(true);
  const [excludeFromFlex, setExcludeFromFlex] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(getTodayKey());
  const [scheduledDate, setScheduledDate] = useState(getTomorrowKey());
  const [frequency, setFrequency] = useState<"weekly" | "monthly" | "yearly">(
    "monthly",
  );
  const [weeklyDays, setWeeklyDays] = useState<number[]>([1]);
  const [monthlyDays, setMonthlyDays] = useState<number[]>([1]);
  const [yearlyDays, setYearlyDays] = useState<
    Array<{ month: number; day: number }>
  >([{ month: 1, day: 1 }]);
  const [recurringStartDate, setRecurringStartDate] = useState(getTodayKey());
  const [recurringEndDate, setRecurringEndDate] = useState("");
  const [fromWalletId, setFromWalletId] = useState("");
  const [toWalletId, setToWalletId] = useState("");
  const [overdraftConfirmOpen, setOverdraftConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(
    async (options?: { silent?: boolean }) => {
      const month = getTodayKey().slice(0, 7);
      const hasCached = hasCachedFinanceData(month);
      const showSkeleton = !options?.silent && !hasCached;
      if (showSkeleton) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const [w, t, queue, summary, cats, bOverview] = await Promise.all([
          api.getWallets(),
          api.getTransactions(),
          api.getPlannedQueue(),
          api.getFinanceSummary(month).catch(() => null),
          api.getCategories().catch(() => [] as Category[]),
          api.getBudgets(true).catch(() => null),
        ]);
        // Also keep apiPaths.budgets cache warm for Tasks check-in card
        if (bOverview) {
          void api.getBudgets(false).catch(() => undefined);
          setBudgetsOverview(bOverview);
        }
        setWallets(w);
        setTransactions(t);
        setPlannedQueue(queue);
        if (summary) {
          setFinanceSummary(summary);
        }
        if (cats.length > 0) {
          setCategories(cats);
        }
        setEditingWallet((current) =>
          current ? (w.find((wallet) => wallet.id === current.id) ?? null) : null,
        );
        if (w.length > 0) {
          setFromWalletId((current) => current || w[0].id);
          setToWalletId((current) => current || (w[1]?.id ?? w[0].id));
        }
      } catch (error) {
        if (!options?.silent && !hasCached) {
          setLoadError(
            error instanceof ApiError
              ? error.message
              : "Failed to load finance data",
          );
        }
      } finally {
        if (showSkeleton) {
          setLoading(false);
        }
      }
    },
    [],
  );

  const fromWallet = useMemo(
    () => wallets.find((wallet) => wallet.id === fromWalletId),
    [wallets, fromWalletId],
  );
  const toWallet = useMemo(
    () => wallets.find((wallet) => wallet.id === toWalletId),
    [wallets, toWalletId],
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
        (wallet) =>
          wallet.id !== fromWalletId &&
          resolveCurrency(wallet.currency) === fromCurrency,
      ),
    [wallets, fromWalletId, fromCurrency],
  );
  const effectiveToWalletId = useMemo(() => {
    if (txType !== "transfer") return toWalletId;
    if (transferTargets.length === 0) return "";
    return transferTargets.some((wallet) => wallet.id === toWalletId)
      ? toWalletId
      : transferTargets[0].id;
  }, [txType, toWalletId, transferTargets]);

  const categoryOptions = useMemo(() => {
    const filtered = categories.filter((c) => {
      if (c.archivedAt) return false;
      if (txType === "income") return c.kind === "income" || c.kind === "both";
      if (txType === "expense") return c.kind === "expense" || c.kind === "both";
      return true;
    });
    const source =
      filtered.length > 0 ? filtered : categories.filter((c) => !c.archivedAt);
    if (source.length === 0) {
      return [
        {
          value: txType === "income" ? "income" : "other",
          label: txType === "income" ? "Income" : "Other",
        },
      ];
    }
    return source.map((c) => ({ value: c.slug, label: c.name }));
  }, [categories, txType]);

  const effectiveCategory = useMemo(() => {
    if (categoryOptions.some((opt) => opt.value === category)) {
      return category;
    }
    const preferred =
      txType === "income"
        ? "income"
        : txTiming !== "now" && txType === "expense"
          ? "bills"
          : "other";
    const match = categoryOptions.find((opt) => opt.value === preferred);
    return match ? match.value : (categoryOptions[0]?.value ?? preferred);
  }, [category, categoryOptions, txType, txTiming]);

  useEffect(() => {
    let cancelled = false;
    const month = getTodayKey().slice(0, 7);
    const hadCached = hasCachedFinanceData(month);
    Promise.all([
      api.getWallets(),
      api.getTransactions(),
      api.getPlannedQueue(),
      api.getFinanceSummary(month).catch(() => null),
      api.getCategories().catch(() => [] as Category[]),
      api.getBudgets(true).catch(() => null),
    ])
      .then(([w, t, queue, summary, cats, bOverview]) => {
        if (cancelled) return;
        setWallets(w);
        setTransactions(t);
        setPlannedQueue(queue);
        if (summary) {
          setFinanceSummary(summary);
        }
        if (cats.length > 0) {
          setCategories(cats);
        }
        if (bOverview) {
          setBudgetsOverview(bOverview);
          void api.getBudgets(false).catch(() => undefined);
        }
        setEditingWallet((current) =>
          current ? (w.find((wallet) => wallet.id === current.id) ?? null) : null,
        );
        if (w.length > 0) {
          setFromWalletId((current) => current || w[0].id);
          setToWalletId((current) => current || (w[1]?.id ?? w[0].id));
        }
      })
      .catch((error) => {
        if (!cancelled && !hadCached) {
          setLoadError(
            error instanceof ApiError
              ? error.message
              : "Failed to load finance data",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function handleCategoryCreated(created: Category) {
    setCategories((prev) => {
      const withoutDup = prev.filter((c) => c.id !== created.id);
      return [...withoutDup, created];
    });
  }

  async function handleCreateTransaction() {
    setSubmitting(true);
    try {
      if (txTiming === "now") {
        await api.createTransaction({
          type: txType,
          amount: parseFloat(amount),
          date,
          category: effectiveCategory,
          budgetId: txType === "expense" ? selectedBudgetId : undefined,
          excludeFromFlex: txType === "expense" ? excludeFromFlex : false,
          note: note || undefined,
          fromWalletId:
            txType === "expense" || txType === "transfer"
              ? fromWalletId
              : undefined,
          toWalletId:
            txType === "income"
              ? toWalletId
              : txType === "transfer"
                ? effectiveToWalletId
                : undefined,
        });
        void api.getCheckin(date).catch(() => undefined);
      } else {
        await api.createPlannedTransaction({
          type: txType,
          category: txType === "transfer" ? undefined : effectiveCategory,
          autoPost: txType === "income" ? autoPost : true,
          amount: parseFloat(amount),
          note: note || undefined,
          fromWalletId:
            txType === "expense" || txType === "transfer"
              ? fromWalletId
              : undefined,
          toWalletId:
            txType === "income"
              ? toWalletId
              : txType === "transfer"
                ? effectiveToWalletId
                : undefined,
          kind: txTiming === "scheduled" ? "scheduled" : "recurring",
          scheduledDate: txTiming === "scheduled" ? scheduledDate : undefined,
          frequency: txTiming === "recurring" ? frequency : undefined,
          weeklyDays:
            txTiming === "recurring" && frequency === "weekly"
              ? weeklyDays
              : undefined,
          monthlyDays:
            txTiming === "recurring" && frequency === "monthly"
              ? monthlyDays
              : undefined,
          yearlyDays:
            txTiming === "recurring" && frequency === "yearly"
              ? yearlyDays
              : undefined,
          startDate: txTiming === "recurring" ? recurringStartDate : undefined,
          endDate:
            txTiming === "recurring" && recurringEndDate
              ? recurringEndDate
              : undefined,
        });
      }
      setAmount("");
      setNote("");
      setSelectedBudgetId(null);
      setExcludeFromFlex(false);
      setOverdraftConfirmOpen(false);
      setTxDialogOpen(false);
      await loadData({ silent: true });
    } finally {
      setSubmitting(false);
    }
  }

  function handleCreateClick() {
    if (txTiming === "now" && expenseExceedsBalance) {
      setOverdraftConfirmOpen(true);
      return;
    }
    void handleCreateTransaction();
  }

  async function handleDeactivatePlanned(plannedTransactionId: string) {
    await api.updatePlannedTransaction(plannedTransactionId, { active: false });
    await loadData({ silent: true });
  }

  async function handleReceiveOccurrence(
    plannedTransactionId: string,
    dueDate: string,
    data: { amount: number; date: string; walletId: string },
  ) {
    await api.receivePlannedOccurrence(plannedTransactionId, dueDate, data);
    void api.getCheckin(data.date).catch(() => undefined);
    await loadData({ silent: true });
  }

  async function handleSkipOccurrence(
    plannedTransactionId: string,
    dueDate: string,
  ) {
    await api.skipPlannedOccurrence(plannedTransactionId, dueDate);
    await loadData({ silent: true });
  }

  async function handleUpdateTransaction(
    txId: string,
    data: {
      type: "income" | "expense" | "transfer";
      amount: number;
      date: string;
      category: string;
      budgetId: string | null;
      excludeFromFlex: boolean;
      isAdjustment: boolean;
      note: string | null;
      fromWalletId: string | null;
      toWalletId: string | null;
    },
  ) {
    await api.updateTransaction(txId, data);
    void api.getCheckin(data.date).catch(() => undefined);
    await loadData({ silent: true });
  }

  async function handleSaveBudget(
    payload: BudgetFormPayload,
    budgetId?: string,
  ) {
    if (budgetId) {
      await api.updateBudget(budgetId, payload);
    } else {
      await api.createBudget(payload);
    }
    await loadData({ silent: true });
  }

  async function handleArchiveBudget(budgetId: string) {
    await api.archiveBudget(budgetId);
    await loadData({ silent: true });
  }

  async function handleRestoreBudget(budgetId: string) {
    await api.restoreBudget(budgetId);
    await loadData({ silent: true });
  }

  async function handleDeleteTransaction(txId: string) {
    await api.deleteTransaction(txId);
    await loadData({ silent: true });
  }

  async function handleCreateWallet(data: {
    name: string;
    color: string;
    icon: string;
    currency: string;
    initialAmount?: number;
  }) {
    await api.createWallet(data);
    await loadData({ silent: true });
  }

  async function handleUpdateWallet(
    walletId: string,
    data: {
      name: string;
      color: string;
      icon: string;
      currency: string;
    },
  ) {
    await api.updateWallet(walletId, data);
    await loadData({ silent: true });
  }

  async function handleAdjustWalletBalance(
    walletId: string,
    data: { targetBalance: number; note?: string },
  ) {
    await api.adjustWalletBalance(walletId, data);
    await loadData({ silent: true });
  }

  async function handleDeleteWallet(walletId: string) {
    await api.deleteWallet(walletId);
    setEditingWallet(null);
    await loadData({ silent: true });
  }

  const today = getTodayKey();
  const tomorrow = getTomorrowKey();
  const parsedAmount = parseFloat(amount);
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
  const canCreateTransaction =
    amount.trim() !== "" &&
    !Number.isNaN(parsedAmount) &&
    parsedAmount >= minAmount &&
    !isFutureDate &&
    !invalidScheduledDate &&
    !invalidRecurringSchedule &&
    !submitting &&
    !(txType === "income" && !toWalletId) &&
    !(txType === "expense" && !fromWalletId) &&
    !(
      txType === "transfer" &&
      (transferTargets.length === 0 || !effectiveToWalletId)
    );

  const activeBudgets = useMemo(
    () => (budgetsOverview?.budgets ?? []).filter((b) => !b.archivedAt),
    [budgetsOverview],
  );
  const archivedBudgets = useMemo(
    () => (budgetsOverview?.budgets ?? []).filter((b) => Boolean(b.archivedAt)),
    [budgetsOverview],
  );
  const viewingBudget = useMemo(
    () =>
      viewingBudgetId
        ? ((budgetsOverview?.budgets ?? []).find(
            (b) => b.id === viewingBudgetId,
          ) ?? null)
        : null,
    [budgetsOverview, viewingBudgetId],
  );
  const budgetCurrency = resolveCurrency(
    budgetsOverview?.currency ?? financeSummary?.currency ?? wallets[0]?.currency,
  );
  const effectiveSelectedBudgetId = useMemo(
    () =>
      selectedBudgetId &&
      activeBudgets.some((b) => b.id === selectedBudgetId)
        ? selectedBudgetId
        : null,
    [activeBudgets, selectedBudgetId],
  );
  const newExpenseBudgetWarnings = useMemo(() => {
    if (txTiming !== "now" || txType !== "expense") return [];
    return computeExpenseBudgetWarnings({
      budgets: activeBudgets,
      amount: parsedAmount,
      txDate: date,
      category: effectiveCategory,
      selectedBudgetId: effectiveSelectedBudgetId,
    });
  }, [
    txTiming,
    txType,
    activeBudgets,
    parsedAmount,
    date,
    effectiveCategory,
    effectiveSelectedBudgetId,
  ]);

  const predictionRefreshKey = `${plannedQueue.length}:${transactions.length}:${financeSummary?.balance ?? 0}:${financeSummary?.perMonth.net ?? 0}`;

  return (
    <PageContainer>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-6 flex items-center justify-between gap-3 sm:mb-8">
          <div className="w-10" aria-hidden />

          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Finance
            </h1>
            <p className="mt-0.5 text-xs opacity-50 sm:text-sm">
              {formatTodayLabel()}
            </p>
          </div>

          <button
            type="button"
            aria-label="Add transaction"
            onClick={() => setTxDialogOpen(true)}
            className="btn-accent flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-95"
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} />
          </button>
        </header>

        {loadError ? (
          <div className="app-card rounded-2xl p-8 text-center">
            <p
              className="text-sm sm:text-base"
              style={{ color: "var(--color-expense)" }}
            >
              {loadError}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => loadData()}
            >
              Retry
            </Button>
          </div>
        ) : loading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ScanlineSkeleton className="h-28" />
              <ScanlineSkeleton className="h-28" />
            </div>
            <ScanlineSkeleton className="h-16" />
            <ScanlineSkeleton className="h-16" />
          </div>
        ) : (
          <>
            <div className="mb-8 space-y-8">
              <NetworkTotals wallets={wallets} />
              <CashFlowCard summary={financeSummary} />
              <BudgetsSection
                currency={budgetCurrency}
                flex={budgetsOverview?.flex ?? null}
                budgets={activeBudgets}
                archivedBudgets={archivedBudgets}
                onNewBudget={() => {
                  setEditingBudget(null);
                  setBudgetFormOpen(true);
                }}
                onSelectBudget={(b) => setViewingBudgetId(b.id)}
                onRestoreBudget={handleRestoreBudget}
              />
              <NetworkChart wallets={wallets} transactions={transactions} />
              <NetworkPredictionChart
                wallets={wallets}
                refreshKey={predictionRefreshKey}
              />
            </div>
            <div className="space-y-8">
              <section>
                <h2 className="mb-3 text-sm font-medium opacity-60 sm:text-base">
                  Wallets
                </h2>
                <WalletGrid
                  wallets={wallets}
                  onAddWallet={() => {
                    setEditingWallet(null);
                    setWalletDialogOpen(true);
                  }}
                  onEditWallet={setEditingWallet}
                />
              </section>

              <PlannedQueueTable
                queue={plannedQueue}
                wallets={wallets}
                categories={categories}
                onDeactivate={handleDeactivatePlanned}
                onReceive={handleReceiveOccurrence}
                onSkip={handleSkipOccurrence}
              />

              <section className="space-y-3">
                <h2 className="text-sm font-medium opacity-60 sm:text-base">
                  Transactions
                </h2>
                <TransactionsTable
                  transactions={transactions}
                  wallets={wallets}
                  categories={categories}
                  onSelectTransaction={setEditingTransaction}
                />
              </section>
            </div>
          </>
        )}

        <Dialog
          open={txDialogOpen}
          onOpenChange={(open) => {
            setTxDialogOpen(open);
            if (!open) setOverdraftConfirmOpen(false);
          }}
        >
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md lg:max-w-lg">
            <DialogHeader>
              <DialogTitle>New transaction</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { value: "now", label: "Now" },
                    { value: "scheduled", label: "Scheduled" },
                    { value: "recurring", label: "Recurring" },
                  ] as const
                ).map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setTxTiming(value);
                      if (value !== "now" && txType === "expense" && category === "other") {
                        setCategory("bills");
                      }
                    }}
                    className={cn(
                      "min-h-11 flex-1 rounded-lg border px-2 py-2 text-xs transition-colors sm:min-w-24 sm:text-sm",
                      txTiming === value
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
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
                          setCategory(txTiming === "now" ? "other" : "bills");
                        }
                      }
                    }}
                    className={cn(
                      "min-h-11 flex-1 rounded-lg border px-2 py-2 text-xs capitalize transition-colors sm:text-sm",
                      txType === t
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <Label>Amount ({txCurrency})</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={minAmount === 0 ? "0" : "0.01"}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="font-data min-h-11 sm:min-h-12"
                />
                {newExpenseBudgetWarnings.map((w) => (
                  <p
                    key={w.budgetId}
                    className="font-data text-xs tabular-nums"
                    style={{
                      color:
                        w.status === "over"
                          ? "var(--color-expense)"
                          : "var(--color-warning)",
                    }}
                  >
                    {w.name}: {formatMoney(w.spentAfter, budgetCurrency)} of{" "}
                    {formatMoney(w.amount, budgetCurrency)} after this
                  </p>
                ))}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {(txType === "expense" || txType === "transfer") && (
                  <div className="space-y-2 sm:col-span-1">
                    <Label>From wallet</Label>
                    <SelectPicker
                      value={fromWalletId}
                      onChange={setFromWalletId}
                      options={wallets.map((w) => ({
                        value: w.id,
                        label: `${w.name} (${resolveCurrency(w.currency)})`,
                      }))}
                    />
                  </div>
                )}

                {(txType === "income" || txType === "transfer") && (
                  <div className="space-y-2 sm:col-span-1">
                    <Label>To wallet</Label>
                    <SelectPicker
                      value={
                        txType === "transfer" ? effectiveToWalletId : toWalletId
                      }
                      onChange={setToWalletId}
                      disabled={
                        txType === "transfer" && transferTargets.length === 0
                      }
                      options={(
                        txType === "transfer" ? transferTargets : wallets
                      ).map((w) => ({
                        value: w.id,
                        label: `${w.name} (${resolveCurrency(w.currency)})`,
                      }))}
                    />
                  </div>
                )}
              </div>

              {txType === "transfer" && transferTargets.length === 0 && (
                <p className="text-xs text-[var(--color-expense)]">
                  No other wallets share {fromCurrency}. Add another{" "}
                  {fromCurrency} wallet to transfer.
                </p>
              )}

              {txType === "expense" &&
                txTiming === "now" &&
                expenseExceedsBalance && (
                  <p className="text-xs text-[var(--color-expense)]">
                    This expense exceeds the wallet balance. You&apos;ll be asked
                    to confirm before creating it.
                  </p>
                )}

              {txType === "income" && (
                <IncomeSourceChips
                  categories={categories}
                  value={effectiveCategory}
                  onChange={setCategory}
                  onCategoryCreated={handleCategoryCreated}
                />
              )}

              {txTiming === "now" ? (
                <div className="space-y-4">
                  <div
                    className={cn(
                      "grid gap-4",
                      txType === "expense" && "sm:grid-cols-2",
                    )}
                  >
                    <div className="space-y-2">
                      <Label>Date</Label>
                      <Input
                        type="date"
                        value={date}
                        max={today}
                        onChange={(e) => setDate(e.target.value)}
                        className="min-h-11 sm:min-h-12"
                      />
                    </div>
                    {txType === "expense" && (
                      <div className="space-y-2">
                        <Label>Category</Label>
                        <SelectPicker
                          value={effectiveCategory}
                          onChange={(val) => setCategory(val)}
                          options={categoryOptions}
                        />
                      </div>
                    )}
                  </div>
                  {txType === "expense" && (
                    <ExpenseBudgetPicker
                      budgets={activeBudgets}
                      today={budgetsOverview?.today ?? today}
                      txDate={date}
                      category={effectiveCategory}
                      selectedBudgetId={effectiveSelectedBudgetId}
                      onChange={setSelectedBudgetId}
                    />
                  )}
                  <div className="space-y-2">
                    <Label>Note (optional)</Label>
                    <Input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={
                        txType === "expense" && parsedAmount === 0
                          ? "What was covered?"
                          : undefined
                      }
                      className="min-h-11 sm:min-h-12"
                    />
                  </div>
                  {txType === "expense" && (
                    <div
                      className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium sm:text-sm">
                          Exclude from spending budget
                        </p>
                        <p className="text-[11px] opacity-55">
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
              ) : (
                <>
                  {txType === "expense" && (
                    <div className="space-y-2">
                      <Label>Category</Label>
                      <SelectPicker
                        value={effectiveCategory}
                        onChange={(val) => setCategory(val)}
                        options={categoryOptions}
                      />
                    </div>
                  )}

                  <ScheduleFields
                    timing={txTiming}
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
                      className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium sm:text-sm">
                          Post automatically on the date?
                        </p>
                        <p className="text-[11px] opacity-55">
                          Off: it shows as Expected until you mark it received
                        </p>
                      </div>
                      <ToggleSwitch
                        checked={autoPost}
                        onCheckedChange={setAutoPost}
                        aria-label="Post automatically on the date?"
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label>Note (optional)</Label>
                    <Input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="min-h-11 sm:min-h-12"
                    />
                  </div>
                </>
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
                onClick={handleCreateClick}
                disabled={!canCreateTransaction}
                variant="accent"
                className="min-h-11 w-full sm:min-h-12"
              >
                {submitting
                  ? "Creating…"
                  : txTiming === "now"
                    ? "Create"
                    : txTiming === "scheduled"
                      ? "Schedule"
                      : "Set recurring"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog
          open={overdraftConfirmOpen}
          onOpenChange={setOverdraftConfirmOpen}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Confirm overdraft expense</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <p className="text-sm opacity-70">
                This expense will put{" "}
                <span className="font-medium text-[var(--color-inverse)]">
                  {fromWallet?.name}
                </span>{" "}
                into a negative balance.
              </p>
              <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="opacity-60">Current balance</span>
                  <span className="font-data tabular-nums">
                    {formatMoney(fromWallet?.balance ?? "0", fromCurrency)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="opacity-60">Expense</span>
                  <span className="font-data tabular-nums text-[var(--color-expense)]">
                    −{formatMoney(parsedAmount, fromCurrency)}
                  </span>
                </div>
                <div className="flex justify-between gap-4 border-t border-[var(--color-border)] pt-2">
                  <span className="opacity-60">New balance</span>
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
                  onClick={() => void handleCreateTransaction()}
                  className="min-h-11 flex-1"
                >
                  {submitting ? "Creating…" : "Confirm expense"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <EditTransactionSheet
          transaction={editingTransaction}
          wallets={wallets}
          categories={categories}
          budgets={activeBudgets}
          budgetCurrency={budgetCurrency}
          todayKey={budgetsOverview?.today ?? today}
          onClose={() => setEditingTransaction(null)}
          onCategoryCreated={handleCategoryCreated}
          onSave={handleUpdateTransaction}
          onDelete={handleDeleteTransaction}
        />

        <BudgetFormSheet
          open={budgetFormOpen || editingBudget !== null}
          budget={editingBudget}
          currency={budgetCurrency}
          categories={categories}
          defaultColor={nextHabitColor(activeBudgets.length)}
          onClose={() => {
            setBudgetFormOpen(false);
            setEditingBudget(null);
          }}
          onSave={handleSaveBudget}
        />

        <BudgetDetailSheet
          budget={viewingBudget}
          currency={budgetCurrency}
          categories={categories}
          onClose={() => setViewingBudgetId(null)}
          onEdit={(b) => setEditingBudget(b)}
          onArchive={handleArchiveBudget}
          onRestore={handleRestoreBudget}
          onSelectTransaction={setEditingTransaction}
        />

        <WalletDialog
          open={walletDialogOpen || editingWallet !== null}
          onOpenChange={(open) => {
            if (!open) {
              setWalletDialogOpen(false);
              setEditingWallet(null);
            }
          }}
          wallet={editingWallet}
          onCreate={handleCreateWallet}
          onUpdate={handleUpdateWallet}
          onAdjustBalance={handleAdjustWalletBalance}
          onDelete={handleDeleteWallet}
          defaultColor={nextHabitColor(wallets.length)}
        />
      </motion.div>
    </PageContainer>
  );
}
