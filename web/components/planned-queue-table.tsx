"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  Repeat,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { SelectPicker } from "@/components/select-picker";
import {
  TablePagination,
  useTablePagination,
} from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Category, PlannedQueueItem, Wallet } from "@/lib/api";
import {
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { getTodayKey, parseDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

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

function queueCurrency(item: PlannedQueueItem): CurrencyCode {
  const wallet =
    item.type === "income"
      ? item.toWallet
      : item.type === "expense"
        ? item.fromWallet
        : (item.toWallet ?? item.fromWallet);
  return resolveCurrency(wallet?.currency);
}

function walletLabel(item: PlannedQueueItem): string {
  if (item.type === "transfer") {
    return `${item.fromWallet?.name ?? "?"} → ${item.toWallet?.name ?? "?"}`;
  }
  if (item.type === "income") return item.toWallet?.name ?? "—";
  return item.fromWallet?.name ?? "—";
}

function formatQueueDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString();
}

function planKindLabel(item: PlannedQueueItem): string {
  if (item.kind === "scheduled") return "Scheduled";
  if (item.frequency === "weekly") return "Weekly";
  if (item.frequency === "monthly") return "Monthly";
  if (item.frequency === "yearly") return "Yearly";
  return "Recurring";
}

interface PlannedQueueTableProps {
  queue: PlannedQueueItem[];
  wallets: Wallet[];
  categories?: Category[];
  onDeactivate: (plannedTransactionId: string) => Promise<void> | void;
  onReceive?: (
    plannedTransactionId: string,
    dueDate: string,
    data: { amount: number; date: string; walletId: string },
  ) => Promise<void>;
  onSkip?: (plannedTransactionId: string, dueDate: string) => Promise<void>;
}

function OccurrenceStatusBadge({
  status,
}: {
  status: "expected" | "late" | null;
}) {
  if (!status) return null;
  const isLate = status === "late";
  const color = isLate ? "var(--color-expense)" : "var(--color-income)";

  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium"
      style={{
        color,
        background: `color-mix(in srgb, ${color} 14%, transparent)`,
      }}
    >
      {isLate ? "Late" : "Expected"}
    </span>
  );
}

function ReceiveOccurrenceSheet({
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
  const itemKey = item ? `${item.plannedTransactionId}:${item.dueDate ?? ""}` : "closed";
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
  const currency = resolveCurrency(selectedWallet?.currency ?? item?.toWallet?.currency);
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
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl border-[var(--color-border)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>Mark received</SheetTitle>
          {item && (
            <SheetDescription>
              {item.note || "Expected income"}
              {item.dueDate ? ` · Due ${formatQueueDate(item.dueDate)}` : ""}
            </SheetDescription>
          )}
        </SheetHeader>

        {item && (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label htmlFor="receive-amount">Amount ({currency})</Label>
              <Input
                id="receive-amount"
                type="number"
                step="0.01"
                min="0.01"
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

export function PlannedQueueTable({
  queue,
  wallets,
  categories,
  onDeactivate,
  onReceive,
  onSkip,
}: PlannedQueueTableProps) {
  const [kindFilter, setKindFilter] = useState<
    "all" | "scheduled" | "recurring"
  >("all");
  const [receivingItem, setReceivingItem] = useState<PlannedQueueItem | null>(
    null,
  );
  const [skippingKey, setSkippingKey] = useState<string | null>(null);

  const categoryNameBySlug = useMemo(
    () => new Map((categories ?? []).map((c) => [c.slug, c.name])),
    [categories],
  );

  const filteredQueue = useMemo(() => {
    if (kindFilter === "all") return queue;
    return queue.filter((item) => item.kind === kindFilter);
  }, [queue, kindFilter]);

  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    paginatedItems,
  } = useTablePagination(filteredQueue, [kindFilter, queue.length]);

  async function handleSkipClick(item: PlannedQueueItem) {
    if (!onSkip || !item.dueDate) return;
    const key = `${item.plannedTransactionId}:${item.dueDate}`;
    setSkippingKey(key);
    try {
      await onSkip(item.plannedTransactionId, item.dueDate);
    } finally {
      setSkippingKey(null);
    }
  }

  if (wallets.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium opacity-60 sm:text-base">
          Scheduled & recurring plans
        </h2>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { value: "all", label: "All" },
              { value: "scheduled", label: "Scheduled" },
              { value: "recurring", label: "Recurring" },
            ] as const
          ).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setKindFilter(value)}
              className={cn(
                "min-h-9 rounded-lg border px-3 py-1.5 text-xs transition-colors sm:text-sm",
                kindFilter === value
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <HoloCard className="overflow-hidden p-0">
        {filteredQueue.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm opacity-60 sm:text-base">
            No active scheduled or recurring plans.
          </p>
        ) : (
          <>
            {/* Mobile-first card stack (< 640px) so Received / Skip never clip at 390px */}
            <div className="divide-y divide-[var(--color-border)] sm:hidden">
              {paginatedItems.map((item) => {
                const config = typeConfig[item.type];
                const Icon = config.icon;
                const currency = queueCurrency(item);
                const PlanIcon =
                  item.kind === "scheduled" ? CalendarClock : Repeat;
                const rowKey = `${item.plannedTransactionId}:${item.dueDate ?? item.anchorDate}`;
                const isExpectedRow =
                  !item.autoPost && item.dueDate !== null;
                const dueLabel = item.dueDate ?? item.nextDueDate ?? item.anchorDate;

                return (
                  <div key={rowKey} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium"
                          style={{
                            color: config.color,
                            background: `color-mix(in srgb, ${config.color} 12%, transparent)`,
                          }}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          {config.label}
                        </span>
                        <OccurrenceStatusBadge status={item.occurrenceStatus} />
                        {item.category && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] opacity-70"
                            style={{
                              background: "var(--color-surface-subtle)",
                              border: "1px solid var(--color-border)",
                            }}
                          >
                            {categoryNameBySlug.get(item.category) ??
                              item.category.replace(/_/g, " ")}
                          </span>
                        )}
                      </div>

                      <span
                        className="font-data shrink-0 text-sm font-semibold tabular-nums"
                        style={{ color: config.color }}
                      >
                        {item.type === "expense"
                          ? "-"
                          : item.type === "income"
                            ? "+"
                            : ""}
                        {formatMoney(item.amount, currency)}
                      </span>
                    </div>

                    <div className="space-y-0.5 text-xs">
                      {item.note && (
                        <p className="font-medium">{item.note}</p>
                      )}
                      <p className="opacity-65">
                        <PlanIcon className="mr-1 inline h-3.5 w-3.5 opacity-70" />
                        {item.scheduleSummary} · {walletLabel(item)}
                      </p>
                      <p className="font-data opacity-55">
                        {isExpectedRow ? "Due" : "Next"}:{" "}
                        {formatQueueDate(dueLabel)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {isExpectedRow && onReceive && onSkip ? (
                        <div className="flex flex-1 items-center gap-2">
                          <Button
                            type="button"
                            variant="accent"
                            onClick={() => setReceivingItem(item)}
                            className="h-9 flex-1 text-xs"
                          >
                            Received
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={skippingKey === rowKey}
                            onClick={() => void handleSkipClick(item)}
                            className="h-9 px-3 text-xs"
                          >
                            {skippingKey === rowKey ? "Skipping…" : "Skip"}
                          </Button>
                        </div>
                      ) : (
                        <span />
                      )}

                      <button
                        type="button"
                        onClick={() => void onDeactivate(item.plannedTransactionId)}
                        className="px-1 py-1 text-xs text-[var(--color-expense)] opacity-80 transition-opacity hover:opacity-100"
                      >
                        Cancel plan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop / tablet table (>= 640px) */}
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-[var(--color-border)] hover:bg-transparent">
                    <TableHead className="pl-4 text-xs opacity-60 sm:text-sm">
                      When
                    </TableHead>
                    <TableHead className="text-xs opacity-60 sm:text-sm">
                      Type
                    </TableHead>
                    <TableHead className="text-xs opacity-60 sm:text-sm">
                      Schedule
                    </TableHead>
                    <TableHead className="text-xs opacity-60 sm:text-sm">
                      Wallet
                    </TableHead>
                    <TableHead className="text-right text-xs opacity-60 sm:text-sm">
                      Amount
                    </TableHead>
                    <TableHead className="pr-4 text-right text-xs opacity-60 sm:text-sm">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.map((item) => {
                    const config = typeConfig[item.type];
                    const Icon = config.icon;
                    const currency = queueCurrency(item);
                    const PlanIcon =
                      item.kind === "scheduled" ? CalendarClock : Repeat;
                    const rowKey = `${item.plannedTransactionId}:${item.dueDate ?? item.anchorDate}`;
                    const isExpectedRow =
                      !item.autoPost && item.dueDate !== null;

                    return (
                      <TableRow
                        key={rowKey}
                        className="border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]"
                      >
                        <TableCell className="pl-4 font-data text-xs tabular-nums sm:text-sm">
                          <div className="text-[11px] uppercase tracking-wide opacity-45 sm:text-xs">
                            {isExpectedRow || item.kind === "scheduled"
                              ? "Due"
                              : "Started"}
                          </div>
                          <div>
                            {formatQueueDate(
                              isExpectedRow && item.dueDate
                                ? item.dueDate
                                : item.anchorDate,
                            )}
                          </div>
                          {!isExpectedRow &&
                            item.kind === "recurring" &&
                            item.nextDueDate && (
                              <div className="mt-0.5 text-[11px] opacity-50 sm:text-xs">
                                Next: {formatQueueDate(item.nextDueDate)}
                              </div>
                            )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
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
                            <OccurrenceStatusBadge
                              status={item.occurrenceStatus}
                            />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium sm:text-sm">
                                <PlanIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                                {planKindLabel(item)}
                              </span>
                              {item.category && (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] opacity-70"
                                  style={{
                                    background: "var(--color-surface-subtle)",
                                    border: "1px solid var(--color-border)",
                                  }}
                                >
                                  {categoryNameBySlug.get(item.category) ??
                                    item.category.replace(/_/g, " ")}
                                </span>
                              )}
                            </div>
                            <p className="text-xs leading-snug opacity-60 sm:text-sm">
                              {item.scheduleSummary}
                            </p>
                            {item.note && (
                              <p className="truncate text-xs opacity-45 sm:text-sm">
                                {item.note}
                              </p>
                            )}
                            {item.endDate && (
                              <p className="text-[11px] opacity-45 sm:text-xs">
                                Until {formatQueueDate(item.endDate)}
                              </p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-48 truncate opacity-70">
                          {walletLabel(item)}
                        </TableCell>
                        <TableCell
                          className="text-right font-data text-xs font-medium tabular-nums sm:text-sm"
                          style={{ color: config.color }}
                        >
                          {item.type === "expense"
                            ? "-"
                            : item.type === "income"
                              ? "+"
                              : ""}
                          {formatMoney(item.amount, currency)}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {isExpectedRow && onReceive && onSkip && (
                              <>
                                <Button
                                  type="button"
                                  variant="accent"
                                  onClick={() => setReceivingItem(item)}
                                  className="h-8 px-3 text-xs"
                                >
                                  Received
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  disabled={skippingKey === rowKey}
                                  onClick={() => void handleSkipClick(item)}
                                  className="h-8 px-2.5 text-xs"
                                >
                                  {skippingKey === rowKey
                                    ? "Skipping…"
                                    : "Skip"}
                                </Button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void onDeactivate(item.plannedTransactionId)
                              }
                              className="text-xs text-[var(--color-expense)] opacity-80 transition-opacity hover:opacity-100 sm:text-sm"
                            >
                              Cancel plan
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
        <TablePagination
          totalItems={filteredQueue.length}
          page={page}
          pageSize={pageSize}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </HoloCard>

      {onReceive && (
        <ReceiveOccurrenceSheet
          item={receivingItem}
          wallets={wallets}
          onClose={() => setReceivingItem(null)}
          onConfirm={onReceive}
        />
      )}
    </section>
  );
}
