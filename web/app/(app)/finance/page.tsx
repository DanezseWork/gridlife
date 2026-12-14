"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Wallet as WalletIcon } from "lucide-react";
import { BalanceTimelineChart } from "@/components/balance-timeline-chart";
import { BudgetDetailSheet } from "@/components/budget-detail-sheet";
import {
  BudgetFormSheet,
  type BudgetFormPayload,
} from "@/components/budget-form-sheet";
import { BudgetsSection } from "@/components/budgets-section";
import { CashFlowCard } from "@/components/cash-flow-card";
import { EditTransactionSheet } from "@/components/edit-transaction-sheet";
import { NetworkTotals } from "@/components/network-totals";
import { NewTransactionSheet } from "@/components/new-transaction-sheet";
import { PageContainer } from "@/components/page-container";
import { PlannedList } from "@/components/planned-list";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { TransactionsList } from "@/components/transactions-list";
import { UpcomingSection } from "@/components/upcoming-section";
import { WalletDialog } from "@/components/wallet-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  api,
  ApiError,
  apiPaths,
  peekCached,
  type BudgetItem,
  type BudgetsOverview,
  type Category,
  type FinanceSummary,
  type PlannedFrequency,
  type PlannedQueueItem,
  type PlannedTransaction,
  type Transaction,
  type User,
  type Wallet,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { getTodayKey, parseDateKey } from "@/lib/dates";
import { nextHabitColor } from "@/lib/habit-colors";
import { cn } from "@/lib/utils";
import { getWalletIconComponent } from "@/lib/wallet-icons";
import { useThemeStore } from "@/store/theme";
import { showToast } from "@/store/toast";

type FinanceSegment = "overview" | "activity" | "plan";

function formatTodayLabel(): string {
  const date = parseDateKey(getTodayKey());
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function WalletsChipStrip({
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
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-65 sm:text-base">Wallets</h2>
        <span className="font-data text-xs opacity-50">{wallets.length}</span>
      </div>

      {wallets.length === 0 ? (
        <EmptyState
          compact
          icon={WalletIcon}
          title="No wallets yet"
          description="Add a bank account, cash wallet, or card to track balances."
          actionLabel="Add wallet"
          onAction={onAddWallet}
        />
      ) : (
        <div className="flex gap-2.5 overflow-x-auto pb-1">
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
                className="app-card flex min-h-11 shrink-0 items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-subtle)] active:scale-[0.99]"
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    background: `color-mix(in srgb, ${displayColor} 15%, transparent)`,
                  }}
                >
                  <Icon className="h-4 w-4" style={{ color: displayColor }} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium opacity-75">
                    {wallet.name}
                  </p>
                  <p
                    className="font-data text-sm font-semibold tabular-nums"
                    style={{
                      color: isNegative
                        ? "var(--color-expense)"
                        : "var(--color-inverse)",
                    }}
                  >
                    {formatMoney(wallet.balance, walletCurrency)}
                  </p>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onAddWallet}
            aria-label="Add wallet"
            className="btn-accent-ghost flex min-h-11 shrink-0 items-center gap-1.5 rounded-2xl px-4 text-xs font-medium"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            <span>Add</span>
          </button>
        </div>
      )}
    </section>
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

  const [segment, setSegment] = useState<FinanceSegment>("overview");
  const [wallets, setWallets] = useState<Wallet[]>(
    () => peekCached<Wallet[]>(apiPaths.wallets) ?? [],
  );
  const [transactions, setTransactions] = useState<Transaction[]>(
    () => peekCached<Transaction[]>(apiPaths.transactions) ?? [],
  );
  const [plannedQueue, setPlannedQueue] = useState<PlannedQueueItem[]>(
    () => peekCached<PlannedQueueItem[]>(apiPaths.plannedQueue) ?? [],
  );
  const [plannedTransactions, setPlannedTransactions] = useState<
    PlannedTransaction[]
  >(
    () =>
      peekCached<PlannedTransaction[]>(apiPaths.plannedTransactions) ?? [],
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
  const [defaultSpendWallet, setDefaultSpendWallet] = useState<string | null>(
    () => peekCached<User>(apiPaths.me)?.settings?.defaultSpendWallet ?? null,
  );
  const [loading, setLoading] = useState(
    () => !hasCachedFinanceData(currentMonth),
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pendingDeletedTxIds, setPendingDeletedTxIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingSkippedKeys, setPendingSkippedKeys] = useState<Set<string>>(
    () => new Set(),
  );

  const [txSheetOpen, setTxSheetOpen] = useState(false);
  const [txDefaultRepeat, setTxDefaultRepeat] = useState(false);
  const [walletDialogOpen, setWalletDialogOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [editingTransaction, setEditingTransaction] =
    useState<Transaction | null>(null);
  const [budgetFormOpen, setBudgetFormOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetItem | null>(null);
  const [viewingBudgetId, setViewingBudgetId] = useState<string | null>(null);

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
        const [w, t, queue, rules, summary, cats, bOverview, me] =
          await Promise.all([
            api.getWallets(),
            api.getTransactions(),
            api.getPlannedQueue(),
            api.getPlannedTransactions().catch(() => [] as PlannedTransaction[]),
            api.getFinanceSummary(month).catch(() => null),
            api.getCategories().catch(() => [] as Category[]),
            api.getBudgets(true).catch(() => null),
            api.getMe().catch(() => null),
          ]);
        if (bOverview) {
          void api.getBudgets(false).catch(() => undefined);
          setBudgetsOverview(bOverview);
        }
        setWallets(w);
        setTransactions(t);
        setPlannedQueue(queue);
        setPlannedTransactions(rules);
        if (summary) {
          setFinanceSummary(summary);
        }
        if (cats.length > 0) {
          setCategories(cats);
        }
        if (me?.settings) {
          setDefaultSpendWallet(me.settings.defaultSpendWallet ?? null);
        }
        setEditingWallet((current) =>
          current
            ? (w.find((wallet) => wallet.id === current.id) ?? null)
            : null,
        );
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

  useEffect(() => {
    let cancelled = false;
    const month = getTodayKey().slice(0, 7);
    const hadCached = hasCachedFinanceData(month);
    Promise.all([
      api.getWallets(),
      api.getTransactions(),
      api.getPlannedQueue(),
      api.getPlannedTransactions().catch(() => [] as PlannedTransaction[]),
      api.getFinanceSummary(month).catch(() => null),
      api.getCategories().catch(() => [] as Category[]),
      api.getBudgets(true).catch(() => null),
      api.getMe().catch(() => null),
    ])
      .then(([w, t, queue, rules, summary, cats, bOverview, me]) => {
        if (cancelled) return;
        setWallets(w);
        setTransactions(t);
        setPlannedQueue(queue);
        setPlannedTransactions(rules);
        if (summary) setFinanceSummary(summary);
        if (cats.length > 0) setCategories(cats);
        if (bOverview) {
          setBudgetsOverview(bOverview);
          void api.getBudgets(false).catch(() => undefined);
        }
        if (me?.settings) {
          setDefaultSpendWallet(me.settings.defaultSpendWallet ?? null);
        }
        setEditingWallet((current) =>
          current
            ? (w.find((wallet) => wallet.id === current.id) ?? null)
            : null,
        );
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

  async function handleCreateTransaction(payload: {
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
  }) {
    if (payload.kind === "now") {
      await api.createTransaction({
        type: payload.type,
        amount: payload.amount,
        date: payload.date,
        category: payload.category,
        budgetId: payload.type === "expense" ? payload.budgetId : undefined,
        excludeFromFlex:
          payload.type === "expense" ? payload.excludeFromFlex : false,
        note: payload.note || undefined,
        fromWalletId:
          payload.type === "expense" || payload.type === "transfer"
            ? payload.fromWalletId
            : undefined,
        toWalletId:
          payload.type === "income" || payload.type === "transfer"
            ? payload.toWalletId
            : undefined,
      });
      void api.getCheckin(payload.date).catch(() => undefined);
      await loadData({ silent: true });
      showToast({ message: "Transaction saved", tone: "success" });
      return;
    }

    await api.createPlannedTransaction({
      type: payload.type,
      category: payload.type === "transfer" ? undefined : payload.category,
      autoPost: payload.type === "income" ? payload.autoPost : true,
      amount: payload.amount,
      note: payload.note || undefined,
      fromWalletId:
        payload.type === "expense" || payload.type === "transfer"
          ? payload.fromWalletId
          : undefined,
      toWalletId:
        payload.type === "income" || payload.type === "transfer"
          ? payload.toWalletId
          : undefined,
      kind: payload.kind,
      scheduledDate:
        payload.kind === "scheduled" ? payload.scheduledDate : undefined,
      frequency: payload.kind === "recurring" ? payload.frequency : undefined,
      weeklyDays:
        payload.kind === "recurring" && payload.frequency === "weekly"
          ? payload.weeklyDays
          : undefined,
      monthlyDays:
        payload.kind === "recurring" && payload.frequency === "monthly"
          ? payload.monthlyDays
          : undefined,
      yearlyDays:
        payload.kind === "recurring" && payload.frequency === "yearly"
          ? payload.yearlyDays
          : undefined,
      startDate: payload.kind === "recurring" ? payload.startDate : undefined,
      endDate:
        payload.kind === "recurring" && payload.endDate
          ? payload.endDate
          : undefined,
    });
    await loadData({ silent: true });
    showToast({
      message:
        payload.kind === "scheduled" ? "Scheduled" : "Recurring plan created",
      tone: "success",
    });
  }

  async function handlePausePlanned(plannedTransactionId: string) {
    await api.updatePlannedTransaction(plannedTransactionId, { active: false });
    await loadData({ silent: true });
    showToast({
      message: "Plan paused",
      onUndo: async () => {
        await api.updatePlannedTransaction(plannedTransactionId, {
          active: true,
        });
        await loadData({ silent: true });
      },
    });
  }

  async function handleResumePlanned(plannedTransactionId: string) {
    await api.updatePlannedTransaction(plannedTransactionId, { active: true });
    await loadData({ silent: true });
    showToast({ message: "Plan resumed", tone: "success" });
  }

  async function handleDeletePlanned(plannedTransactionId: string) {
    await api.deletePlannedTransaction(plannedTransactionId);
    await loadData({ silent: true });
    showToast({ message: "Plan deleted" });
  }

  async function handleReceiveOccurrence(
    plannedTransactionId: string,
    dueDate: string,
    data: { amount: number; date: string; walletId: string },
  ) {
    await api.receivePlannedOccurrence(plannedTransactionId, dueDate, data);
    void api.getCheckin(data.date).catch(() => undefined);
    await loadData({ silent: true });
    showToast({ message: "Marked received", tone: "success" });
  }

  function handleSkipOccurrence(item: PlannedQueueItem) {
    if (!item.dueDate) return;
    const dueDate = item.dueDate;
    const key = `${item.plannedTransactionId}:${dueDate}`;
    setPendingSkippedKeys((prev) => new Set(prev).add(key));

    showToast({
      message: `Skipped ${item.note || "upcoming item"}`,
      onUndo: () => {
        setPendingSkippedKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      },
      onCommit: async () => {
        try {
          await api.skipPlannedOccurrence(item.plannedTransactionId, dueDate);
        } finally {
          setPendingSkippedKeys((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
          await loadData({ silent: true });
        }
      },
    });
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
    showToast({ message: "Transaction updated", tone: "success" });
  }

  function handleDeleteTransactionWithUndo(txId: string) {
    setPendingDeletedTxIds((prev) => new Set(prev).add(txId));
    showToast({
      message: "Transaction deleted",
      onUndo: () => {
        setPendingDeletedTxIds((prev) => {
          const next = new Set(prev);
          next.delete(txId);
          return next;
        });
      },
      onCommit: async () => {
        try {
          await api.deleteTransaction(txId);
        } finally {
          setPendingDeletedTxIds((prev) => {
            const next = new Set(prev);
            next.delete(txId);
            return next;
          });
          await loadData({ silent: true });
        }
      },
    });
  }

  async function handleSaveBudget(
    payload: BudgetFormPayload,
    budgetId?: string,
  ) {
    if (budgetId) {
      await api.updateBudget(budgetId, payload);
      showToast({ message: "Budget updated", tone: "success" });
    } else {
      await api.createBudget(payload);
      showToast({ message: "Budget created", tone: "success" });
    }
    await loadData({ silent: true });
  }

  async function handleArchiveBudget(budgetId: string) {
    await api.archiveBudget(budgetId);
    await loadData({ silent: true });
    showToast({
      message: "Budget archived",
      onUndo: async () => {
        await api.restoreBudget(budgetId);
        await loadData({ silent: true });
      },
    });
  }

  async function handleRestoreBudget(budgetId: string) {
    await api.restoreBudget(budgetId);
    await loadData({ silent: true });
    showToast({ message: "Budget restored", tone: "success" });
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
    showToast({ message: "Wallet created", tone: "success" });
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
    showToast({ message: "Wallet updated", tone: "success" });
  }

  async function handleAdjustWalletBalance(
    walletId: string,
    data: { targetBalance: number; note?: string },
  ) {
    await api.adjustWalletBalance(walletId, data);
    await loadData({ silent: true });
    showToast({ message: "Balance adjusted", tone: "success" });
  }

  async function handleDeleteWallet(walletId: string) {
    await api.deleteWallet(walletId);
    setEditingWallet(null);
    await loadData({ silent: true });
    showToast({ message: "Wallet deleted" });
  }

  const visibleTransactions = useMemo(
    () => transactions.filter((t) => !pendingDeletedTxIds.has(t.id)),
    [transactions, pendingDeletedTxIds],
  );
  const visiblePlannedQueue = useMemo(
    () =>
      plannedQueue.filter(
        (item) =>
          !item.dueDate ||
          !pendingSkippedKeys.has(`${item.plannedTransactionId}:${item.dueDate}`),
      ),
    [plannedQueue, pendingSkippedKeys],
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
    budgetsOverview?.currency ??
      financeSummary?.currency ??
      wallets[0]?.currency,
  );
  const today = getTodayKey();
  const timelineRefreshKey = `${visiblePlannedQueue.length}:${visibleTransactions.length}:${financeSummary?.balance ?? 0}:${financeSummary?.perMonth.net ?? 0}`;

  function openNewTx(repeat = false) {
    setTxDefaultRepeat(repeat);
    setTxSheetOpen(true);
  }

  return (
    <PageContainer>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-4 flex items-center justify-between gap-3 sm:mb-6">
          <div className="w-11" aria-hidden />

          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Finance
            </h1>
            <p className="mt-0.5 text-xs opacity-60 sm:text-sm">
              {formatTodayLabel()}
            </p>
          </div>

          <button
            type="button"
            aria-label="Add transaction"
            onClick={() => openNewTx(false)}
            className="btn-accent flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-95"
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} />
          </button>
        </header>

        {/* Three segments: Overview · Activity · Plan */}
        <div
          role="tablist"
          aria-label="Finance views"
          className="mb-6 grid grid-cols-3 gap-1 rounded-2xl p-1"
          style={{
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
          }}
        >
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "activity", label: "Activity" },
              { id: "plan", label: "Plan" },
            ] as const
          ).map(({ id, label }) => {
            const active = segment === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSegment(id)}
                className={cn(
                  "min-h-11 rounded-xl text-xs font-medium transition-colors sm:text-sm",
                  active
                    ? "btn-accent"
                    : "opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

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
              className="mt-4 min-h-11"
              onClick={() => loadData()}
            >
              Retry
            </Button>
          </div>
        ) : loading ? (
          <div className="space-y-4">
            <ScanlineSkeleton className="h-28 rounded-2xl" />
            <ScanlineSkeleton className="h-24 rounded-2xl" />
            <ScanlineSkeleton className="h-24 rounded-2xl" />
          </div>
        ) : segment === "overview" ? (
          <div className="space-y-6">
            <NetworkTotals wallets={wallets} summary={financeSummary} />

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

            <UpcomingSection
              queue={visiblePlannedQueue}
              wallets={wallets}
              categories={categories}
              onReceive={handleReceiveOccurrence}
              onSkip={handleSkipOccurrence}
              onViewAllPlan={() => setSegment("plan")}
              onAddRecurring={() => openNewTx(true)}
            />

            <WalletsChipStrip
              wallets={wallets}
              onAddWallet={() => {
                setEditingWallet(null);
                setWalletDialogOpen(true);
              }}
              onEditWallet={setEditingWallet}
            />
          </div>
        ) : segment === "activity" ? (
          <TransactionsList
            transactions={visibleTransactions}
            wallets={wallets}
            categories={categories}
            budgets={activeBudgets}
            onSelectTransaction={setEditingTransaction}
            onAddTransaction={() => openNewTx(false)}
          />
        ) : (
          <div className="space-y-6">
            <BalanceTimelineChart
              wallets={wallets}
              transactions={visibleTransactions}
              refreshKey={timelineRefreshKey}
            />

            <PlannedList
              queue={visiblePlannedQueue}
              plannedTransactions={plannedTransactions}
              wallets={wallets}
              categories={categories}
              onPause={(id) => void handlePausePlanned(id)}
              onResume={handleResumePlanned}
              onDelete={handleDeletePlanned}
              onReceive={handleReceiveOccurrence}
              onSkip={handleSkipOccurrence}
              onAddPlan={() => openNewTx(true)}
            />
          </div>
        )}

        <NewTransactionSheet
          open={txSheetOpen}
          onOpenChange={setTxSheetOpen}
          wallets={wallets}
          categories={categories}
          transactions={visibleTransactions}
          budgets={activeBudgets}
          budgetCurrency={budgetCurrency}
          todayKey={budgetsOverview?.today ?? today}
          defaultSpendWalletName={defaultSpendWallet}
          defaultRepeatOpen={txDefaultRepeat}
          onCategoryCreated={handleCategoryCreated}
          onCreated={() => loadData({ silent: true })}
          onCreateTransaction={handleCreateTransaction}
        />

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
          onDelete={handleDeleteTransactionWithUndo}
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
