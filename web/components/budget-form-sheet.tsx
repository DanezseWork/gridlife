"use client";

import { createElement, useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { CollapsibleIconPicker } from "@/components/collapsible-icon-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ApiError,
  type BudgetItem,
  type BudgetItemPeriod,
  type Category,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { resolveCurrency } from "@/lib/currencies";
import { addDaysToDateKey, getTodayKey } from "@/lib/dates";
import { HABIT_COLORS } from "@/lib/habit-colors";
import {
  getHabitIconComponent,
  HABIT_ICON_IDS,
} from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

const PERIOD_OPTIONS: Array<{ value: BudgetItemPeriod; label: string }> = [
  { value: "budget_period", label: "This spending period" },
  { value: "monthly", label: "Monthly" },
  { value: "weekly", label: "Weekly" },
  { value: "once", label: "One-off" },
];

export interface BudgetFormPayload {
  name: string;
  amount: number;
  period: BudgetItemPeriod;
  startDate: string | null;
  endDate: string | null;
  categories: string[];
  color: string;
  icon: string;
}

interface BudgetFormSheetProps {
  open: boolean;
  budget: BudgetItem | null;
  currency: string;
  categories: Category[];
  defaultColor: string;
  onClose: () => void;
  onSave: (data: BudgetFormPayload, budgetId?: string) => Promise<void>;
}

function BudgetFormBody({
  budget,
  currency,
  categories,
  defaultColor,
  onClose,
  onSave,
}: {
  budget: BudgetItem | null;
  currency: string;
  categories: Category[];
  defaultColor: string;
  onClose: () => void;
  onSave: BudgetFormSheetProps["onSave"];
}) {
  const mode = useThemeStore((state) => state.mode);
  const today = getTodayKey();
  const resolvedCurrency = resolveCurrency(currency);

  const [name, setName] = useState(budget?.name ?? "");
  const [amount, setAmount] = useState(
    budget ? String(budget.amount) : "",
  );
  const [period, setPeriod] = useState<BudgetItemPeriod>(
    budget?.period ?? "monthly",
  );
  const [startDate, setStartDate] = useState(
    budget?.startDate ?? today,
  );
  const [endDate, setEndDate] = useState(
    budget?.endDate ?? addDaysToDateKey(today, 7),
  );
  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    budget?.categories ?? [],
  );
  const [color, setColor] = useState(budget?.color ?? defaultColor);
  const [icon, setIcon] = useState(budget?.icon ?? "target");
  const [styleOpen, setStyleOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () =>
      categories.filter(
        (c) => !c.archivedAt && (c.kind === "expense" || c.kind === "both"),
      ),
    [categories],
  );

  const parsedAmount = parseFloat(amount);
  const invalidOnceDates =
    period === "once" && (!startDate || !endDate || startDate > endDate);

  const canSubmit =
    name.trim().length > 0 &&
    amount.trim() !== "" &&
    !Number.isNaN(parsedAmount) &&
    parsedAmount >= 0.01 &&
    !invalidOnceDates &&
    !submitting;

  function toggleCategory(slug: string) {
    setSelectedCategories((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      await onSave(
        {
          name: name.trim(),
          amount: parsedAmount,
          period,
          startDate: period === "once" ? startDate : null,
          endDate: period === "once" ? endDate : null,
          categories: selectedCategories,
          color,
          icon,
        },
        budget?.id,
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not save budget",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const readableColor = getReadableItemColor(color, mode);

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-2">
      <div className="space-y-2">
        <Label htmlFor="budget-name">Name</Label>
        <Input
          id="budget-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Food & Dining or Summer Trip"
          maxLength={80}
          className="min-h-11"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="budget-amount">Limit ({resolvedCurrency})</Label>
        <Input
          id="budget-amount"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          className="font-data min-h-11"
        />
      </div>

      <div className="space-y-2">
        <Label>Period</Label>
        <div className="grid grid-cols-2 gap-2">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPeriod(opt.value)}
              className={cn(
                "min-h-10 rounded-lg border px-2.5 py-2 text-xs transition-colors sm:text-sm",
                period === opt.value
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-70 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {period === "once" && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="budget-start-date">Start date</Label>
            <Input
              id="budget-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-11"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="budget-end-date">End date</Label>
            <Input
              id="budget-end-date"
              type="date"
              min={startDate || undefined}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-11"
            />
          </div>
        </div>
      )}

      {invalidOnceDates && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          Choose valid start and end dates (start date must be on or before end
          date).
        </p>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label>Categories (optional)</Label>
          {selectedCategories.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedCategories([])}
              className="text-xs opacity-60 hover:opacity-100"
            >
              Clear ({selectedCategories.length})
            </button>
          )}
        </div>

        {expenseCategories.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {expenseCategories.map((cat) => {
              const selected = selectedCategories.includes(cat.slug);
              const catColor = getReadableItemColor(cat.color, mode);
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleCategory(cat.slug)}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                    selected
                      ? "chip-active"
                      : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                  )}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: catColor }}
                  />
                  <span>{cat.name}</span>
                  {selected && <Check className="h-3 w-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs opacity-55">No expense categories available.</p>
        )}

        <p className="text-xs leading-relaxed opacity-55">
          Expenses in these categories count automatically. You can also pick
          this budget when logging a spend.
        </p>
      </div>

      <div
        className="rounded-xl p-3"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        <button
          type="button"
          onClick={() => setStyleOpen((open) => !open)}
          aria-expanded={styleOpen}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{
                background: `color-mix(in srgb, ${readableColor} 16%, transparent)`,
              }}
            >
              {createElement(getHabitIconComponent(icon), {
                className: "h-4 w-4",
                style: { color: readableColor },
              })}
            </span>
            <span className="text-xs font-medium opacity-80">
              Color &amp; icon
            </span>
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 opacity-60 transition-transform",
              styleOpen && "rotate-180",
            )}
          />
        </button>

        {styleOpen && (
          <div className="mt-3 space-y-3 border-t border-[var(--color-border)] pt-3">
            <div className="space-y-1.5">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-2">
                {HABIT_COLORS.slice(0, 14).map((hex) => {
                  const selected = color.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => setColor(hex)}
                      className={cn(
                        "h-7 w-7 rounded-full transition-transform",
                        selected && "scale-110 ring-2 ring-[var(--color-inverse)]",
                      )}
                      style={{ background: hex }}
                    />
                  );
                })}
              </div>
            </div>

            <CollapsibleIconPicker
              iconIds={HABIT_ICON_IDS}
              selectedIcon={icon}
              onSelect={setIcon}
              getIconComponent={getHabitIconComponent}
              accentColor={readableColor}
              columns={7}
              resetKey={budget?.id ?? "new"}
            />
          </div>
        )}
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="accent"
        disabled={!canSubmit}
        className="min-h-11 w-full"
      >
        {submitting
          ? "Saving…"
          : budget
            ? "Save budget"
            : "Create budget"}
      </Button>
    </form>
  );
}

export function BudgetFormSheet({
  open,
  budget,
  currency,
  categories,
  defaultColor,
  onClose,
  onSave,
}: BudgetFormSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-[var(--color-border)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>{budget ? "Edit budget" : "New budget"}</SheetTitle>
        </SheetHeader>
        {open && (
          <BudgetFormBody
            key={
              budget
                ? `${budget.id}:${budget.name}:${budget.amount}:${budget.period}:${budget.startDate ?? ""}:${budget.endDate ?? ""}:${budget.categories.join(",")}:${budget.color}:${budget.icon}`
                : "new-budget"
            }
            budget={budget}
            currency={currency}
            categories={categories}
            defaultColor={defaultColor}
            onClose={onClose}
            onSave={onSave}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
