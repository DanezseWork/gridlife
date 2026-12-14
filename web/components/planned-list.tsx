"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  Pause,
  Play,
  Repeat,
  Trash2,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import {
  OccurrenceStatusBadge,
  queueCurrency,
  queueWalletLabel,
  ReceiveOccurrenceSheet,
} from "@/components/upcoming-section";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  Category,
  PlannedQueueItem,
  PlannedTransaction,
  Wallet,
} from "@/lib/api";
import {
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { parseDateKey } from "@/lib/dates";
import { formatPlannedScheduleWords } from "@/lib/planned-schedule";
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

function ruleCurrency(rule: PlannedTransaction): CurrencyCode {
  const wallet =
    rule.type === "income"
      ? rule.toWallet
      : rule.type === "expense"
        ? rule.fromWallet
        : (rule.toWallet ?? rule.fromWallet);
  return resolveCurrency(wallet?.currency);
}

function formatQueueDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

interface PlannedListProps {
  queue: PlannedQueueItem[];
  plannedTransactions: PlannedTransaction[];
  wallets: Wallet[];
  categories?: Category[];
  onPause: (plannedTransactionId: string) => void;
  onResume: (plannedTransactionId: string) => Promise<void>;
  onDelete: (plannedTransactionId: string) => Promise<void>;
  onReceive: (
    plannedTransactionId: string,
    dueDate: string,
    data: { amount: number; date: string; walletId: string },
  ) => Promise<void>;
  onSkip: (item: PlannedQueueItem) => void;
  onAddPlan?: () => void;
}

export function PlannedList({
  queue,
  plannedTransactions,
  wallets,
  categories,
  onPause,
  onResume,
  onDelete,
  onReceive,
  onSkip,
  onAddPlan,
}: PlannedListProps) {
  const [kindFilter, setKindFilter] = useState<
    "all" | "recurring" | "scheduled"
  >("all");
  const [receivingItem, setReceivingItem] = useState<PlannedQueueItem | null>(
    null,
  );
  const [pausedOpen, setPausedOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const categoryNameBySlug = useMemo(
    () => new Map((categories ?? []).map((c) => [c.slug, c.name])),
    [categories],
  );

  const filteredQueue = useMemo(() => {
    if (kindFilter === "all") return queue;
    return queue.filter((item) => item.kind === kindFilter);
  }, [queue, kindFilter]);

  const pausedRules = useMemo(
    () => plannedTransactions.filter((r) => !r.active),
    [plannedTransactions],
  );

  async function handleResume(id: string) {
    setBusyId(id);
    try {
      await onResume(id);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  }

  if (wallets.length === 0) return null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-70 sm:text-base">
          Recurring &amp; scheduled
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { value: "all", label: "All" },
              { value: "recurring", label: "Recurring" },
              { value: "scheduled", label: "Scheduled" },
            ] as const
          ).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setKindFilter(value)}
              className={cn(
                "min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm",
                kindFilter === value
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredQueue.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title={
            kindFilter === "all"
              ? "No active recurring or scheduled plans"
              : `No active ${kindFilter} plans`
          }
          description="Set up recurring bills, expected paydays, or future transfers."
          actionLabel={onAddPlan ? "Add plan" : undefined}
          onAction={onAddPlan}
        />
      ) : (
        <HoloCard className="overflow-hidden p-0">
          {/* Mobile-first list (< md) */}
          <div className="divide-y divide-[var(--color-border)] md:hidden">
            {filteredQueue.map((item) => {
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
              const name = item.note || categoryLabel || config.label;
              const scheduleWords = formatPlannedScheduleWords(
                item.kind,
                item.frequency,
                item.scheduleDays,
                item.scheduleSummary,
              );

              return (
                <div key={rowKey} className="space-y-2.5 p-3.5">
                  <div className="flex items-start gap-3">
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
                          {name}
                        </span>
                        <OccurrenceStatusBadge
                          status={item.occurrenceStatus}
                          autoPost={item.autoPost}
                        />
                      </div>
                      <p className="mt-0.5 text-xs opacity-65">
                        {scheduleWords} · {isExpectedRow ? "Due" : "Next"}{" "}
                        {formatQueueDate(dueLabel)} · {queueWalletLabel(item)}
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

                  <div className="flex flex-wrap items-center justify-between gap-2 pl-12">
                    {isExpectedRow ? (
                      <div className="flex flex-1 items-center gap-2">
                        <Button
                          type="button"
                          variant="accent"
                          onClick={() => setReceivingItem(item)}
                          className="min-h-11 flex-1 rounded-xl text-xs"
                        >
                          Received
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => onSkip(item)}
                          className="min-h-11 flex-1 rounded-xl text-xs"
                        >
                          Skip
                        </Button>
                      </div>
                    ) : (
                      <span />
                    )}

                    <button
                      type="button"
                      onClick={() => onPause(item.plannedTransactionId)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-medium opacity-75 transition-opacity hover:bg-[var(--color-surface-subtle)] hover:opacity-100"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table (md+) */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="border-[var(--color-border)] hover:bg-transparent">
                  <TableHead className="pl-4 text-xs opacity-65">Name</TableHead>
                  <TableHead className="text-xs opacity-65">Schedule</TableHead>
                  <TableHead className="text-xs opacity-65">Next date</TableHead>
                  <TableHead className="text-xs opacity-65">Wallet</TableHead>
                  <TableHead className="text-right text-xs opacity-65">
                    Amount
                  </TableHead>
                  <TableHead className="pr-4 text-right text-xs opacity-65">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredQueue.map((item) => {
                  const config = typeConfig[item.type];
                  const Icon = config.icon;
                  const PlanIcon =
                    item.kind === "scheduled" ? CalendarClock : Repeat;
                  const currency = queueCurrency(item);
                  const rowKey = `${item.plannedTransactionId}:${item.dueDate ?? item.anchorDate}`;
                  const isExpectedRow = !item.autoPost && item.dueDate !== null;
                  const dueLabel =
                    item.dueDate ?? item.nextDueDate ?? item.anchorDate;
                  const categoryLabel = item.category
                    ? (categoryNameBySlug.get(item.category) ??
                      item.category.replace(/_/g, " "))
                    : null;
                  const name = item.note || categoryLabel || config.label;
                  const scheduleWords = formatPlannedScheduleWords(
                    item.kind,
                    item.frequency,
                    item.scheduleDays,
                    item.scheduleSummary,
                  );

                  return (
                    <TableRow
                      key={rowKey}
                      className="border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]"
                    >
                      <TableCell className="pl-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                            style={{
                              color: config.color,
                              background: `color-mix(in srgb, ${config.color} 12%, transparent)`,
                            }}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="font-medium">{name}</span>
                          <OccurrenceStatusBadge
                            status={item.occurrenceStatus}
                            autoPost={item.autoPost}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="text-xs opacity-75 sm:text-sm">
                        <span className="inline-flex items-center gap-1.5">
                          <PlanIcon className="h-3.5 w-3.5 opacity-65" />
                          {scheduleWords}
                        </span>
                      </TableCell>
                      <TableCell className="font-data text-xs tabular-nums sm:text-sm">
                        {formatQueueDate(dueLabel)}
                      </TableCell>
                      <TableCell className="text-xs opacity-75 sm:text-sm">
                        {queueWalletLabel(item)}
                      </TableCell>
                      <TableCell
                        className="text-right font-data text-sm font-medium tabular-nums"
                        style={{ color: config.color }}
                      >
                        {item.type === "expense"
                          ? "−"
                          : item.type === "income"
                            ? "+"
                            : ""}
                        {formatMoney(item.amount, currency)}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {isExpectedRow && (
                            <>
                              <Button
                                type="button"
                                variant="accent"
                                onClick={() => setReceivingItem(item)}
                                className="h-9 px-3 text-xs"
                              >
                                Received
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => onSkip(item)}
                                className="h-9 px-2.5 text-xs"
                              >
                                Skip
                              </Button>
                            </>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => onPause(item.plannedTransactionId)}
                            className="h-9 gap-1 px-2.5 text-xs"
                          >
                            <Pause className="h-3.5 w-3.5" />
                            Pause
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </HoloCard>
      )}

      {pausedRules.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            aria-expanded={pausedOpen}
            onClick={() => setPausedOpen((v) => !v)}
            className="app-card flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl px-4 py-2 text-left text-xs font-medium opacity-80 transition-opacity hover:opacity-100 sm:text-sm"
          >
            <span>Paused plans ({pausedRules.length})</span>
            <ChevronDown
              aria-hidden
              className={cn(
                "h-4 w-4 opacity-60 transition-transform",
                pausedOpen && "rotate-180",
              )}
            />
          </button>

          {pausedOpen && (
            <HoloCard className="divide-y divide-[var(--color-border)] overflow-hidden p-0">
              {pausedRules.map((rule) => {
                const config = typeConfig[rule.type];
                const currency = ruleCurrency(rule);
                const categoryLabel = rule.category
                  ? (categoryNameBySlug.get(rule.category) ??
                    rule.category.replace(/_/g, " "))
                  : null;
                const name = rule.note || categoryLabel || config.label;
                const scheduleWords = formatPlannedScheduleWords(
                  rule.kind,
                  rule.frequency,
                  rule.scheduleDays,
                );
                const isBusy = busyId === rule.id;

                return (
                  <div
                    key={rule.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 opacity-80 sm:px-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium break-words">{name}</p>
                      <p className="mt-0.5 text-xs opacity-65">
                        {scheduleWords} ·{" "}
                        <span className="font-data tabular-nums">
                          {formatMoney(rule.amount, currency)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleResume(rule.id)}
                        className="min-h-11 gap-1 rounded-xl px-3 text-xs"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Resume
                      </Button>

                      {confirmDeleteId === rule.id ? (
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => void handleDelete(rule.id)}
                          className="min-h-11 rounded-xl px-3 text-xs"
                        >
                          Confirm delete
                        </Button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete paused plan ${name}`}
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(rule.id)}
                          className="flex h-11 w-11 items-center justify-center rounded-xl opacity-70 hover:opacity-100"
                          style={{ color: "var(--color-expense)" }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </HoloCard>
          )}
        </div>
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
