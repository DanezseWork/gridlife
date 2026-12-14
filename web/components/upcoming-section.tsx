"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  Clock,
  Repeat,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { SelectPicker } from "@/components/select-picker";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { Category, PlannedQueueItem, Wallet } from "@/lib/api";
import {
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { getTodayKey, parseDateKey } from "@/lib/dates";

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

export function queueCurrency(item: PlannedQueueItem): CurrencyCode {
  const wallet =
    item.type === "income"
      ? item.toWallet
      : item.type === "expense"
        ? item.fromWallet
        : (item.toWallet ?? item.fromWallet);
  return resolveCurrency(wallet?.currency);
}

export function queueWalletLabel(item: PlannedQueueItem): string {
  if (item.type === "transfer") {
    return `${item.fromWallet?.name ?? "?"} → ${item.toWallet?.name ?? "?"}`;
  }
  if (item.type === "income") return item.toWallet?.name ?? "—";
  return item.fromWallet?.name ?? "—";
}

function formatShortDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function OccurrenceStatusBadge({
  status,
  autoPost,
}: {
  status: "expected" | "late" | null;
  autoPost?: boolean;
}) {
  if (!status) {
    if (!autoPost) return null;
    return (
      <span
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium opacity-75"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        <Repeat aria-hidden className="h-3 w-3" />
        Auto
      </span>
    );
  }
  const isLate = status === "late";
  const color = isLate ? "var(--color-expense)" : "var(--color-income)";

  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
      style={{
        color,
        background: `color-mix(in srgb, ${color} 14%, transparent)`,
      }}
    >
      {isLate ? (
        <AlertCircle aria-hidden className="h-3 w-3" />
      ) : (
        <Clock aria-hidden className="h-3 w-3" />
      )}
      {isLate ? "Late" : "Expected"}
    </span>
  );
}

export function ReceiveOccurrenceSheet({
  item,
  wallets,
  onClose,
  onConfirm,
}: {
  item: PlannedQueueItem | null;
  wallets: Wallet[];
  onClose: () => void;
  onConfirm: (
    plannedId: string,
    dueDate: string,
    data: { amount: number; date: string; walletId: string },
  ) => Promise<void>;
}) {
  const today = getTodayKey();
  const itemKey = item
    ? `${item.plannedTransactionId}:${item.dueDate ?? ""}`
    : "closed";
  const [draft, setDraft] = useState<{
    key: string;
    amount: string;
    date: string;
    walletId: string;
  }>(() => ({
    key: itemKey,
    amount: item?.amount ?? "",
    date: today,
    walletId: item?.toWalletId ?? wallets[0]?.id ?? "",
  }));
  const [submitting, setSubmitting] = useState(false);

  const activeDraft =
    draft.key === itemKey
      ? draft
      : {
          key: itemKey,
          amount: item?.amount ?? "",
          date: today,
          walletId: item?.toWalletId ?? wallets[0]?.id ?? "",
        };

  const selectedWallet = wallets.find((w) => w.id === activeDraft.walletId);
  const currency = resolveCurrency(
    selectedWallet?.currency ?? item?.toWallet?.currency,
  );
  const parsedAmount = parseFloat(activeDraft.amount);
  const canConfirm =
    item !== null &&
    item.dueDate !== null &&
    activeDraft.amount.trim() !== "" &&
    !Number.isNaN(parsedAmount) &&
    parsedAmount >= 0.01 &&
    activeDraft.date <= today &&
    activeDraft.walletId !== "" &&
    !submitting;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canConfirm || !item || !item.dueDate) return;

    setSubmitting(true);
    try {
      await onConfirm(item.plannedTransactionId, item.dueDate, {
        amount: parsedAmount,
        date: activeDraft.date,
        walletId: activeDraft.walletId,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="responsive" size="md">
        <SheetHeader>
          <SheetTitle>Mark received</SheetTitle>
          {item && (
            <SheetDescription>
              {item.note || "Expected income"}
              {item.dueDate ? ` · Due ${formatShortDate(item.dueDate)}` : ""}
            </SheetDescription>
          )}
        </SheetHeader>

        {item && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="receive-amount">Amount ({currency})</Label>
              <Input
                id="receive-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                autoFocus
                value={activeDraft.amount}
                onChange={(e) =>
                  setDraft({ ...activeDraft, amount: e.target.value })
                }
                className="font-data min-h-11"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="receive-date">Received date</Label>
                <Input
                  id="receive-date"
                  type="date"
                  max={today}
                  value={activeDraft.date}
                  onChange={(e) =>
                    setDraft({ ...activeDraft, date: e.target.value })
                  }
                  className="min-h-11"
                />
              </div>

              <div className="space-y-2">
                <Label>Wallet</Label>
                <SelectPicker
                  value={activeDraft.walletId}
                  onChange={(walletId) =>
                    setDraft({ ...activeDraft, walletId })
                  }
                  options={wallets.map((w) => ({
                    value: w.id,
                    label: `${w.name} (${resolveCurrency(w.currency)})`,
                  }))}
                />
              </div>
            </div>

            {activeDraft.date > today && (
              <p className="text-xs text-[var(--color-expense)]">
                Received date cannot be in the future.
              </p>
            )}

            <Button
              type="submit"
              variant="accent"
              disabled={!canConfirm}
              className="min-h-11 w-full gap-1.5"
            >
              <Check className="h-4 w-4" />
              {submitting ? "Saving…" : "Confirm received"}
            </Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}

interface UpcomingSectionProps {
  queue: PlannedQueueItem[];
  wallets: Wallet[];
  categories: Category[];
  onReceive: (
    plannedTransactionId: string,
    dueDate: string,
    data: { amount: number; date: string; walletId: string },
  ) => Promise<void>;
  onSkip: (item: PlannedQueueItem) => void;
  onViewAllPlan: () => void;
  onAddRecurring: () => void;
}

export function UpcomingSection({
  queue,
  wallets,
  categories,
  onReceive,
  onSkip,
  onViewAllPlan,
  onAddRecurring,
}: UpcomingSectionProps) {
  const [receivingItem, setReceivingItem] = useState<PlannedQueueItem | null>(
    null,
  );

  const categoryNameBySlug = useMemo(
    () => new Map(categories.map((c) => [c.slug, c.name])),
    [categories],
  );

  const upcomingFive = useMemo(() => queue.slice(0, 5), [queue]);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-65 sm:text-base">
          Upcoming
        </h2>
        {queue.length > 5 && (
          <button
            type="button"
            onClick={onViewAllPlan}
            className="min-h-11 rounded-xl px-2.5 text-xs font-medium opacity-75 transition-opacity hover:opacity-100"
          >
            All in Plan ({queue.length})
          </button>
        )}
      </div>

      {upcomingFive.length === 0 ? (
        <EmptyState
          compact
          icon={CalendarClock}
          title="Nothing upcoming"
          description="Add a bill or expected paycheck to see what is due next."
          actionLabel="Add recurring"
          onAction={onAddRecurring}
        />
      ) : (
        <HoloCard className="divide-y divide-[var(--color-border)] overflow-hidden p-0">
          {upcomingFive.map((item) => {
            const config = typeConfig[item.type];
            const Icon = config.icon;
            const currency = queueCurrency(item);
            const rowKey = `${item.plannedTransactionId}:${item.dueDate ?? item.anchorDate}`;
            const isExpectedRow = !item.autoPost && item.dueDate !== null;
            const dueLabel = item.dueDate ?? item.nextDueDate ?? item.anchorDate;
            const categoryLabel = item.category
              ? (categoryNameBySlug.get(item.category) ??
                item.category.replace(/_/g, " "))
              : null;
            const title = item.note || categoryLabel || config.label;

            return (
              <div key={rowKey} className="space-y-2 px-3.5 py-3 sm:px-4">
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      color: config.color,
                      background: `color-mix(in srgb, ${config.color} 12%, transparent)`,
                    }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium leading-snug break-words">
                        {title}
                      </span>
                      <OccurrenceStatusBadge
                        status={item.occurrenceStatus}
                        autoPost={item.autoPost}
                      />
                    </div>
                    <p className="mt-0.5 text-xs opacity-65">
                      {isExpectedRow ? "Due" : "Next"}{" "}
                      {formatShortDate(dueLabel)} · {queueWalletLabel(item)}
                    </p>
                  </div>

                  <span
                    className="font-data shrink-0 text-sm font-semibold tabular-nums"
                    style={{ color: config.color }}
                  >
                    {item.type === "expense"
                      ? "−"
                      : item.type === "income"
                        ? "+"
                        : ""}
                    {formatMoney(item.amount, currency)}
                  </span>
                </div>

                {isExpectedRow && (
                  <div className="flex items-center gap-2 pl-12">
                    <Button
                      type="button"
                      variant="accent"
                      onClick={() => setReceivingItem(item)}
                      className="min-h-11 flex-1 rounded-xl text-xs sm:flex-initial sm:px-4"
                    >
                      Received
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => onSkip(item)}
                      className="min-h-11 flex-1 rounded-xl text-xs sm:flex-initial sm:px-4"
                    >
                      Skip
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </HoloCard>
      )}

      <ReceiveOccurrenceSheet
        item={receivingItem}
        wallets={wallets}
        onClose={() => setReceivingItem(null)}
        onConfirm={onReceive}
      />
    </section>
  );
}
