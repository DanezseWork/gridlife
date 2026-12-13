"use client";

import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  computeExpenseBudgetWarnings,
  ExpenseBudgetPicker,
} from "@/components/expense-budget-picker";
import { IncomeSourceChips } from "@/components/income-source-chips";
import { SelectPicker } from "@/components/select-picker";
import { ToggleSwitch } from "@/components/toggle-switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { BudgetItem, Category, Transaction, Wallet } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { getTodayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

interface EditTransactionSheetProps {
  transaction: Transaction | null;
  wallets: Wallet[];
  categories: Category[];
  budgets?: BudgetItem[];
  budgetCurrency?: string;
  todayKey?: string;
  onClose: () => void;
  onCategoryCreated: (created: Category) => void;
  onSave: (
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
  ) => Promise<void>;
  onDelete: (txId: string) => Promise<void>;
}

function EditTransactionFormBody({
  tx,
  wallets,
  categories,
  budgets,
  budgetCurrency,
  todayKey,
  onClose,
  onCategoryCreated,
  onSave,
  onDelete,
}: {
  tx: Transaction;
  wallets: Wallet[];
  categories: Category[];
  budgets: BudgetItem[];
  budgetCurrency: string;
  todayKey: string;
  onClose: () => void;
  onCategoryCreated: (created: Category) => void;
  onSave: EditTransactionSheetProps["onSave"];
  onDelete: EditTransactionSheetProps["onDelete"];
}) {
  const today = getTodayKey();
  const initialDate = tx.date.slice(0, 10);

  const [type, setType] = useState<"income" | "expense" | "transfer">(tx.type);
  const [amount, setAmount] = useState(tx.amount);
  const [date, setDate] = useState(initialDate);
  const [category, setCategory] = useState(tx.category || "other");
  const [selectedBudgetId, setSelectedBudgetId] = useState<string | null>(
    tx.budgetId ?? null,
  );
  const [note, setNote] = useState(tx.note ?? "");
  const [fromWalletId, setFromWalletId] = useState(
    tx.fromWalletId ?? wallets[0]?.id ?? "",
  );
  const [toWalletId, setToWalletId] = useState(
    tx.toWalletId ?? wallets[1]?.id ?? wallets[0]?.id ?? "",
  );
  const [excludeFromFlex, setExcludeFromFlex] = useState(tx.excludeFromFlex);
  const [isAdjustment, setIsAdjustment] = useState(tx.isAdjustment);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fromWallet = useMemo(
    () => wallets.find((w) => w.id === fromWalletId),
    [wallets, fromWalletId],
  );
  const toWallet = useMemo(
    () => wallets.find((w) => w.id === toWalletId),
    [wallets, toWalletId],
  );
  const fromCurrency = resolveCurrency(fromWallet?.currency);
  const toCurrency = resolveCurrency(toWallet?.currency);
  const txCurrency =
    type === "expense"
      ? fromCurrency
      : type === "income"
        ? toCurrency
        : fromCurrency;

  const transferTargets = useMemo(
    () =>
      wallets.filter(
        (w) =>
          w.id !== fromWalletId &&
          resolveCurrency(w.currency) === fromCurrency,
      ),
    [wallets, fromWalletId, fromCurrency],
  );

  const effectiveToWalletId = useMemo(() => {
    if (type !== "transfer") return toWalletId;
    if (transferTargets.length === 0) return "";
    return transferTargets.some((w) => w.id === toWalletId)
      ? toWalletId
      : transferTargets[0].id;
  }, [type, toWalletId, transferTargets]);

  const expenseCategoryOptions = useMemo(() => {
    const active = categories.filter(
      (c) => !c.archivedAt && (c.kind === "expense" || c.kind === "both"),
    );
    const list =
      active.length > 0
        ? active.map((c) => ({ value: c.slug, label: c.name }))
        : [{ value: "other", label: "Other" }];

    if (
      tx.type === "expense" &&
      tx.category &&
      !list.some((opt) => opt.value === tx.category)
    ) {
      list.push({
        value: tx.category,
        label: `${tx.category.replace(/_/g, " ")} (archived)`,
      });
    }
    return list;
  }, [categories, tx.category, tx.type]);

  const effectiveCategory = useMemo(() => {
    if (type === "transfer") return "other";
    if (type === "income") {
      const incomeActive = categories.filter(
        (c) => !c.archivedAt && (c.kind === "income" || c.kind === "both"),
      );
      if (
        incomeActive.some((c) => c.slug === category) ||
        (tx.type === "income" && category === tx.category)
      ) {
        return category;
      }
      const fallback = incomeActive.find((c) => c.slug === "income");
      return fallback?.slug ?? incomeActive[0]?.slug ?? "income";
    }
    if (expenseCategoryOptions.some((opt) => opt.value === category)) {
      return category;
    }
    const other = expenseCategoryOptions.find((opt) => opt.value === "other");
    return other?.value ?? expenseCategoryOptions[0]?.value ?? "other";
  }, [type, categories, category, expenseCategoryOptions, tx.category, tx.type]);

  const parsedAmount = parseFloat(amount);
  const resolvedBudgetCurrency = resolveCurrency(budgetCurrency);
  const budgetWarnings = useMemo(() => {
    if (type !== "expense") return [];
    return computeExpenseBudgetWarnings({
      budgets,
      amount: parsedAmount,
      txDate: date,
      category: effectiveCategory,
      selectedBudgetId,
      isAdjustment,
      existingTx: tx,
    });
  }, [
    type,
    budgets,
    parsedAmount,
    date,
    effectiveCategory,
    selectedBudgetId,
    isAdjustment,
    tx,
  ]);
  const minAmount = type === "expense" ? 0 : 0.01;
  const isFutureDate = date > today;
  const canSave =
    amount.trim() !== "" &&
    !Number.isNaN(parsedAmount) &&
    parsedAmount >= minAmount &&
    date !== "" &&
    !isFutureDate &&
    !submitting &&
    !deleting &&
    !(type === "expense" && !fromWalletId) &&
    !(type === "income" && !toWalletId) &&
    !(
      type === "transfer" &&
      (!fromWalletId || !effectiveToWalletId || transferTargets.length === 0)
    );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;

    setSubmitting(true);
    setError(null);
    try {
      await onSave(tx.id, {
        type,
        amount: parsedAmount,
        date,
        category: effectiveCategory,
        budgetId: type === "expense" ? selectedBudgetId : null,
        excludeFromFlex: type === "expense" ? excludeFromFlex : false,
        isAdjustment,
        note: note.trim() || null,
        fromWalletId:
          type === "expense" || type === "transfer" ? fromWalletId : null,
        toWalletId:
          type === "income"
            ? toWalletId
            : type === "transfer"
              ? effectiveToWalletId
              : null,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update transaction",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (deleting || submitting) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(tx.id);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not delete transaction",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-2">
      <div className="flex gap-2">
        {(["expense", "income", "transfer"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => {
              setType(option);
              if (option === "income" && category === "other") {
                setCategory("income");
              } else if (option === "expense" && category === "income") {
                setCategory("other");
              }
            }}
            className={cn(
              "min-h-10 flex-1 rounded-lg border px-2 py-1.5 text-xs capitalize transition-colors sm:text-sm",
              type === option
                ? "chip-active"
                : "border-[var(--color-border)] opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
            )}
          >
            {option}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="edit-tx-amount">Amount ({txCurrency})</Label>
          <Input
            id="edit-tx-amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            min={minAmount === 0 ? "0" : "0.01"}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="font-data min-h-11"
          />
          {budgetWarnings.map((w) => (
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
              {w.name}: {formatMoney(w.spentAfter, resolvedBudgetCurrency)} of{" "}
              {formatMoney(w.amount, resolvedBudgetCurrency)} after this
            </p>
          ))}
        </div>

        <div className="space-y-2">
          <Label htmlFor="edit-tx-date">Date</Label>
          <Input
            id="edit-tx-date"
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-11"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {(type === "expense" || type === "transfer") && (
          <div className="space-y-2">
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

        {(type === "income" || type === "transfer") && (
          <div className="space-y-2">
            <Label>To wallet</Label>
            <SelectPicker
              value={type === "transfer" ? effectiveToWalletId : toWalletId}
              onChange={setToWalletId}
              disabled={type === "transfer" && transferTargets.length === 0}
              options={(type === "transfer" ? transferTargets : wallets).map(
                (w) => ({
                  value: w.id,
                  label: `${w.name} (${resolveCurrency(w.currency)})`,
                }),
              )}
            />
          </div>
        )}
      </div>

      {type === "transfer" && transferTargets.length === 0 && (
        <p className="text-xs text-[var(--color-expense)]">
          No other wallets share {fromCurrency}.
        </p>
      )}

      {type === "income" && (
        <IncomeSourceChips
          categories={categories}
          value={effectiveCategory}
          onChange={setCategory}
          onCategoryCreated={onCategoryCreated}
          archivedSlug={tx.type === "income" ? tx.category : null}
        />
      )}

      {type === "expense" && (
        <>
          <div className="space-y-2">
            <Label>Category</Label>
            <SelectPicker
              value={effectiveCategory}
              onChange={setCategory}
              options={expenseCategoryOptions}
            />
          </div>

          {!isAdjustment && (
            <ExpenseBudgetPicker
              budgets={budgets}
              today={todayKey}
              txDate={date}
              category={effectiveCategory}
              selectedBudgetId={selectedBudgetId}
              onChange={setSelectedBudgetId}
            />
          )}
        </>
      )}

      <div className="space-y-2">
        <Label htmlFor="edit-tx-note">Note (optional)</Label>
        <Input
          id="edit-tx-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a note"
          className="min-h-11"
        />
      </div>

      {type === "expense" && (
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

      <div
        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        <div className="min-w-0">
          <p className="text-xs font-medium sm:text-sm">Balance adjustment</p>
          <p className="text-[11px] opacity-55">
            Excluded from income, spending, and cash-flow totals
          </p>
        </div>
        <ToggleSwitch
          checked={isAdjustment}
          onCheckedChange={setIsAdjustment}
          aria-label="Mark as balance adjustment"
        />
      </div>

      {isFutureDate && (
        <p className="text-xs text-[var(--color-expense)]">
          Transaction date cannot be in the future.
        </p>
      )}

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="accent"
        disabled={!canSave}
        className="min-h-11 w-full"
      >
        {submitting ? "Saving…" : "Save changes"}
      </Button>

      <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
        {confirmDelete ? (
          <div className="space-y-2.5">
            <p className="text-center text-xs opacity-65 sm:text-sm">
              Delete this transaction? This can&apos;t be undone.
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="min-h-10 flex-1"
              >
                Cancel
              </Button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="min-h-10 flex-1 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-50"
                style={{ background: "var(--color-expense)" }}
              >
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={submitting || deleting}
            onClick={() => setConfirmDelete(true)}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border text-xs text-[var(--color-expense)] transition-colors hover:opacity-85 sm:text-sm"
            style={{
              borderColor:
                "color-mix(in srgb, var(--color-expense) 35%, transparent)",
            }}
          >
            <Trash2 className="h-4 w-4" />
            Delete transaction
          </button>
        )}
      </div>
    </form>
  );
}

export function EditTransactionSheet({
  transaction,
  wallets,
  categories,
  budgets = [],
  budgetCurrency = "USD",
  todayKey,
  onClose,
  onCategoryCreated,
  onSave,
  onDelete,
}: EditTransactionSheetProps) {
  const resolvedToday = todayKey ?? getTodayKey();
  return (
    <Sheet
      open={transaction !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-[var(--color-border)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>Edit transaction</SheetTitle>
        </SheetHeader>
        {transaction && (
          <EditTransactionFormBody
            key={`${transaction.id}:${transaction.amount}:${transaction.date}:${transaction.category}:${transaction.budgetId ?? ""}:${transaction.isAdjustment}:${transaction.excludeFromFlex}:${transaction.note ?? ""}:${transaction.fromWalletId ?? ""}:${transaction.toWalletId ?? ""}`}
            tx={transaction}
            wallets={wallets}
            categories={categories}
            budgets={budgets}
            budgetCurrency={budgetCurrency}
            todayKey={resolvedToday}
            onClose={onClose}
            onCategoryCreated={onCategoryCreated}
            onSave={onSave}
            onDelete={onDelete}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
