"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { motion } from "framer-motion";
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronLeft,
  ClipboardList,
  FolderKanban,
  GraduationCap,
  GripVertical,
  LogOut,
  Palette,
  Pencil,
  Plus,
  Tags,
  User as UserIcon,
  Wallet as WalletIcon,
  X,
} from "lucide-react";
import {
  BudgetPeriodFields,
  initBudgetDraft,
  resolveBudgetDraft,
  type BudgetDraftState,
} from "@/components/budget-period-fields";
import { CurrencyPicker } from "@/components/currency-picker";
import { HoloCard } from "@/components/holo-card";
import { PageContainer } from "@/components/page-container";
import { SelectPicker } from "@/components/select-picker";
import { ThemePicker } from "@/components/theme-picker";
import { ToggleSwitch } from "@/components/toggle-switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListRow } from "@/components/ui/list-row";
import {
  api,
  apiPaths,
  CHECKIN_FIELD_TYPES,
  clearResponseCache,
  peekCached,
  type Area,
  type Category,
  type CategoryKind,
  type CheckinField,
  type CheckinFieldType,
  type User,
  type UserSettings,
  type Wallet,
} from "@/lib/api";
import { clearToken } from "@/lib/auth";
import { formatMoney, resolveCurrency, type CurrencyCode } from "@/lib/currencies";
import { HABIT_COLORS, nextHabitColor } from "@/lib/habit-colors";
import {
  settingsColorsForMode,
  useThemeStore,
  type ThemeMode,
} from "@/store/theme";
import { showToast } from "@/store/toast";

type SettingsSection =
  | "appearance"
  | "money"
  | "categories"
  | "areas"
  | "checkin"
  | "study"
  | "account";

const SECTION_TITLES: Record<SettingsSection, string> = {
  appearance: "Appearance",
  money: "Money",
  categories: "Income sources & categories",
  areas: "Task areas",
  checkin: "Check-in fields",
  study: "Study",
  account: "Account",
};

const BUDGET_PERIOD_LABELS: Record<string, string> = {
  monthly: "Monthly",
  semi_monthly: "Semi-monthly",
  biweekly: "Biweekly",
  weekly: "Weekly",
  none: "No spending budget",
};

function isSettingsSection(value: string | null): value is SettingsSection {
  return (
    value === "appearance" ||
    value === "money" ||
    value === "categories" ||
    value === "areas" ||
    value === "checkin" ||
    value === "study" ||
    value === "account"
  );
}

function settingsSignature(settings: UserSettings | null): string {
  if (!settings) return "empty";
  return [
    settings.currency,
    settings.timezone,
    settings.budgetPeriod,
    JSON.stringify(settings.periodAnchors),
    settings.budgetTarget ?? "",
    settings.floorDayLabel,
    settings.savingsFloor ?? "",
    settings.studySessionsPerWeek ?? "",
    settings.defaultSpendWallet ?? "",
  ].join("|");
}

function SortableRowShell({
  id,
  children,
}: {
  id: string;
  children: (dragProps: {
    attributes: ReturnType<typeof useSortable>["attributes"];
    listeners: ReturnType<typeof useSortable>["listeners"];
  }) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.65 : 1,
      }}
    >
      {children({ attributes, listeners })}
    </li>
  );
}

function MoneySettingsCard({
  settings,
  wallets,
  onSaved,
}: {
  settings: UserSettings | null;
  wallets: Wallet[];
  onSaved: (next: UserSettings) => void;
}) {
  const [currency, setCurrency] = useState<CurrencyCode>(() =>
    resolveCurrency(settings?.currency),
  );
  const [timezone, setTimezone] = useState(settings?.timezone ?? "UTC");
  const [budgetDraft, setBudgetDraft] = useState<BudgetDraftState>(() =>
    initBudgetDraft({
      budgetPeriod: settings?.budgetPeriod,
      periodAnchors: settings?.periodAnchors,
      budgetTarget: settings?.budgetTarget,
    }),
  );
  const [defaultSpendWallet, setDefaultSpendWallet] = useState(
    settings?.defaultSpendWallet ?? "",
  );
  const [savingsFloor, setSavingsFloor] = useState(
    settings?.savingsFloor ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const walletNames = Array.from(
    new Set([
      ...wallets.map((w) => w.name),
      ...(defaultSpendWallet ? [defaultSpendWallet] : []),
    ]),
  );

  async function handleSaveMoney(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const tz = timezone.trim() || "UTC";
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
    } catch {
      setError("Enter a valid IANA timezone (e.g. UTC or America/New_York).");
      return;
    }

    const resolvedBudget = resolveBudgetDraft(budgetDraft);
    if (resolvedBudget.error) {
      setError(resolvedBudget.error);
      return;
    }

    const floorVal = savingsFloor.trim() ? Number(savingsFloor.trim()) : null;
    if (floorVal !== null && (Number.isNaN(floorVal) || floorVal < 0)) {
      setError("Savings floor must be 0 or greater.");
      return;
    }

    setSaving(true);
    try {
      const updated = await api.updateSettings({
        currency,
        timezone: tz,
        budgetPeriod: resolvedBudget.budgetPeriod,
        periodAnchors: resolvedBudget.periodAnchors,
        budgetTarget: resolvedBudget.budgetTarget,
        defaultSpendWallet: defaultSpendWallet.trim() || null,
        savingsFloor: floorVal,
      });
      onSaved(updated);
      showToast({ message: "Money settings saved", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <HoloCard>
      <form onSubmit={handleSaveMoney} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Default currency</Label>
            <CurrencyPicker value={currency} onChange={setCurrency} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="settings-timezone">Timezone</Label>
              <button
                type="button"
                onClick={() =>
                  setTimezone(
                    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
                  )
                }
                className="min-h-8 px-1 text-xs font-medium opacity-70 hover:opacity-100"
              >
                Use device
              </button>
            </div>
            <Input
              id="settings-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="e.g. UTC or America/New_York"
              className="min-h-11"
            />
          </div>
        </div>

        <BudgetPeriodFields
          draft={budgetDraft}
          onChange={setBudgetDraft}
          currencyCode={currency}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="settings-default-wallet">Default spend wallet</Label>
            <SelectPicker
              id="settings-default-wallet"
              value={defaultSpendWallet}
              onChange={setDefaultSpendWallet}
              options={[
                { value: "", label: "None" },
                ...walletNames.map((name) => ({
                  value: name,
                  label: name,
                })),
              ]}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="settings-savings-floor">
              Savings floor ({currency})
            </Label>
            <Input
              id="settings-savings-floor"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={savingsFloor}
              onChange={(e) => setSavingsFloor(e.target.value)}
              placeholder="Not set"
              className="font-data min-h-11"
            />
          </div>
        </div>

        {error && (
          <p className="text-xs" style={{ color: "var(--color-expense)" }}>
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="accent"
          disabled={saving}
          className="min-h-11 w-full"
        >
          {saving ? "Saving…" : "Save money settings"}
        </Button>
      </form>
    </HoloCard>
  );
}

function FloorDayLabelCard({
  settings,
  onSaved,
}: {
  settings: UserSettings | null;
  onSaved: (next: UserSettings) => void;
}) {
  const [floorDayLabel, setFloorDayLabel] = useState(
    settings?.floorDayLabel ?? "Rest day",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateSettings({
        floorDayLabel: floorDayLabel.trim() || "Rest day",
      });
      onSaved(updated);
      showToast({ message: "Check-in label saved", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save label");
    } finally {
      setSaving(false);
    }
  }

  return (
    <HoloCard>
      <form onSubmit={handleSave} className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold sm:text-base">
            Rest / floor-day toggle label
          </h2>
          <p className="mt-0.5 text-xs opacity-60">
            Protects your study streak on rest, travel, or sick days.
          </p>
        </div>
        <div className="flex gap-2">
          <Input
            id="settings-floor-label"
            aria-label="Rest / floor-day label"
            value={floorDayLabel}
            onChange={(e) => setFloorDayLabel(e.target.value)}
            placeholder="Rest day"
            className="min-h-11 flex-1"
          />
          <Button
            type="submit"
            variant="accent"
            disabled={saving}
            className="min-h-11 shrink-0 px-4"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
        {error && (
          <p className="text-xs" style={{ color: "var(--color-expense)" }}>
            {error}
          </p>
        )}
      </form>
    </HoloCard>
  );
}

function StudySettingsCard({
  settings,
  onSaved,
}: {
  settings: UserSettings | null;
  onSaved: (next: UserSettings) => void;
}) {
  const [studySessions, setStudySessions] = useState(
    settings?.studySessionsPerWeek != null
      ? String(settings.studySessionsPerWeek)
      : "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const studyVal = studySessions.trim() ? Number(studySessions.trim()) : null;
    if (
      studyVal !== null &&
      (!Number.isInteger(studyVal) || studyVal < 0 || studyVal > 50)
    ) {
      setError("Study sessions per week must be a whole number (0–50).");
      return;
    }

    setSaving(true);
    try {
      const updated = await api.updateSettings({
        studySessionsPerWeek: studyVal,
      });
      onSaved(updated);
      showToast({ message: "Study settings saved", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <HoloCard>
      <form onSubmit={handleSave} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="settings-study-sessions">
            Weekly study sessions goal
          </Label>
          <Input
            id="settings-study-sessions"
            type="number"
            inputMode="numeric"
            min="0"
            max="50"
            value={studySessions}
            onChange={(e) => setStudySessions(e.target.value)}
            placeholder="Not set (0–50)"
            className="font-data min-h-11"
          />
          <p className="text-xs opacity-60">
            Used for 14-day review comparisons across your study plans.
          </p>
        </div>

        {error && (
          <p className="text-xs" style={{ color: "var(--color-expense)" }}>
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="accent"
          disabled={saving}
          className="min-h-11 w-full"
        >
          {saving ? "Saving…" : "Save study settings"}
        </Button>
      </form>
    </HoloCard>
  );
}

function CategoriesEditorCard({
  categories,
  onChanged,
}: {
  categories: Category[];
  onChanged: (next: Category[]) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<CategoryKind>("expense");
  const [newCountsBudget, setNewCountsBudget] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editKind, setEditKind] = useState<CategoryKind>("expense");
  const [editCountsBudget, setEditCountsBudget] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const activeList = categories.filter((c) => !c.archivedAt);
  const expenseCategories = activeList.filter((c) => c.kind !== "income");
  const incomeCategories = activeList.filter((c) => c.kind === "income");
  const archivedList = categories.filter((c) => Boolean(c.archivedAt));

  async function refresh() {
    const [all] = await Promise.all([
      api.getCategories(true),
      api.getCategories(false).catch(() => undefined),
    ]);
    onChanged(all);
  }

  async function handleSectionDragEnd(
    section: "expense" | "income",
    event: DragEndEvent,
  ) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const sectionList =
      section === "expense" ? expenseCategories : incomeCategories;
    const oldIdx = sectionList.findIndex((c) => c.id === active.id);
    const newIdx = sectionList.findIndex((c) => c.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const moved = arrayMove(sectionList, oldIdx, newIdx);
    const reorderedActive =
      section === "expense"
        ? [...moved, ...incomeCategories]
        : [...expenseCategories, ...moved];

    const fullIds = [
      ...reorderedActive.map((c) => c.id),
      ...archivedList.map((c) => c.id),
    ];
    onChanged([...reorderedActive, ...archivedList]);
    await api.reorderCategories(fullIds);
    await refresh();
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createCategory({
        name: newName.trim(),
        kind: newKind,
        countsTowardBudget: newKind === "income" ? false : newCountsBudget,
        color: nextHabitColor(categories.length),
        icon: "sparkles",
      });
      setNewName("");
      await refresh();
      showToast({ message: "Category added", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add category");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(catId: string) {
    if (!editName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateCategory(catId, {
        name: editName.trim(),
        kind: editKind,
        countsTowardBudget: editKind === "income" ? false : editCountsBudget,
      });
      setEditingId(null);
      await refresh();
      showToast({ message: "Category saved", tone: "success" });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update category",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleArchive(cat: Category) {
    setBusy(true);
    setError(null);
    try {
      await api.updateCategory(cat.id, { archived: !cat.archivedAt });
      await refresh();
      showToast({
        message: cat.archivedAt ? "Category restored" : "Category archived",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to archive category",
      );
    } finally {
      setBusy(false);
    }
  }

  function renderCategoryRows(list: Category[]) {
    return (
      <ul className="space-y-2">
        {list.map((cat) => (
          <SortableRowShell key={cat.id} id={cat.id}>
            {({ attributes, listeners }) => (
              <div className="rounded-xl border border-[var(--color-border)] p-2">
                {editingId === cat.id ? (
                  <div className="space-y-2.5 p-1">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="min-h-11 text-sm"
                      />
                      <SelectPicker
                        value={editKind}
                        onChange={(v) => setEditKind(v as CategoryKind)}
                        options={[
                          { value: "expense", label: "Expense" },
                          { value: "income", label: "Income" },
                          { value: "both", label: "Both" },
                        ]}
                      />
                    </div>
                    {editKind !== "income" && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="opacity-75">
                          Counts toward spending budget
                        </span>
                        <ToggleSwitch
                          checked={editCountsBudget}
                          onCheckedChange={setEditCountsBudget}
                          aria-label="Counts toward spending budget"
                        />
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        aria-label="Cancel editing"
                        onClick={() => setEditingId(null)}
                        className="min-h-11 px-3 text-xs"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="accent"
                        disabled={busy}
                        onClick={() => void handleSaveEdit(cat.id)}
                        className="min-h-11 px-4 text-xs"
                      >
                        <Check className="mr-1 h-4 w-4" />
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Reorder ${cat.name}`}
                        className="flex h-11 w-8 shrink-0 touch-none items-center justify-center rounded-lg opacity-45 hover:opacity-100"
                        {...attributes}
                        {...listeners}
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: cat.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-words">
                          {cat.name}
                        </p>
                        <p className="font-mono text-[11px] opacity-60">
                          {cat.slug} · {cat.kind}
                          {cat.kind !== "income" && !cat.countsTowardBudget
                            ? " · excluded from budget"
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        aria-label={`Edit ${cat.name}`}
                        onClick={() => {
                          setEditingId(cat.id);
                          setEditName(cat.name);
                          setEditKind(cat.kind);
                          setEditCountsBudget(cat.countsTowardBudget);
                        }}
                        className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 hover:opacity-100"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Archive ${cat.name}`}
                        disabled={busy || activeList.length <= 1}
                        onClick={() => void handleToggleArchive(cat)}
                        className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 hover:opacity-100 disabled:opacity-25"
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </SortableRowShell>
        ))}
      </ul>
    );
  }

  return (
    <HoloCard className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Categories</h2>
          <p className="mt-0.5 text-xs opacity-60">
            Drag to reorder. Archiving hides a category while keeping past
            transactions valid.
          </p>
        </div>
        {archivedList.length > 0 && (
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="min-h-11 shrink-0 px-2 text-xs font-medium opacity-70 hover:opacity-100"
          >
            {showArchived
              ? "Hide archived"
              : `Archived (${archivedList.length})`}
          </button>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(e) => void handleSectionDragEnd("expense", e)}
      >
        <SortableContext
          items={expenseCategories.map((c) => c.id)}
          strategy={verticalListSortingStrategy}
        >
          {renderCategoryRows(expenseCategories)}
        </SortableContext>
      </DndContext>

      <div className="space-y-2.5 border-t border-[var(--color-border)] pt-3.5">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">
            Income sources
          </h3>
          <p className="mt-0.5 text-xs opacity-60">
            Shown as source chips when logging or expecting income.
          </p>
        </div>

        {incomeCategories.length === 0 ? (
          <p className="text-xs opacity-60">No dedicated income sources yet.</p>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={(e) => void handleSectionDragEnd("income", e)}
          >
            <SortableContext
              items={incomeCategories.map((c) => c.id)}
              strategy={verticalListSortingStrategy}
            >
              {renderCategoryRows(incomeCategories)}
            </SortableContext>
          </DndContext>
        )}
      </div>

      {showArchived && archivedList.length > 0 && (
        <ul className="space-y-1.5 border-t border-[var(--color-border)] pt-3">
          {archivedList.map((cat) => (
            <li
              key={cat.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] px-3 py-1.5 text-xs opacity-75"
            >
              <span>
                {cat.name}{" "}
                <span className="font-mono text-[10px]">({cat.slug})</span>
              </span>
              <button
                type="button"
                onClick={() => void handleToggleArchive(cat)}
                className="inline-flex min-h-11 items-center gap-1 px-2 font-medium hover:opacity-100"
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleAdd}
        className="space-y-2.5 border-t border-[var(--color-border)] pt-3"
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New category name"
            className="min-h-11 text-sm"
          />
          <SelectPicker
            value={newKind}
            onChange={(v) => setNewKind(v as CategoryKind)}
            options={[
              { value: "expense", label: "Expense" },
              { value: "income", label: "Income" },
              { value: "both", label: "Both" },
            ]}
          />
        </div>
        {newKind !== "income" && (
          <div className="flex items-center justify-between text-xs">
            <span className="opacity-75">Counts toward spending budget</span>
            <ToggleSwitch
              checked={newCountsBudget}
              onCheckedChange={setNewCountsBudget}
              aria-label="New category counts toward spending budget"
            />
          </div>
        )}
        <Button
          type="submit"
          variant="outline"
          disabled={busy || !newName.trim()}
          className="min-h-11 w-full gap-1.5 text-xs sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          Add category
        </Button>
      </form>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}
    </HoloCard>
  );
}

function AreasEditorCard({
  areas,
  onChanged,
}: {
  areas: Area[];
  onChanged: (next: Area[]) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<string>(HABIT_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const activeList = areas.filter((a) => !a.archivedAt);
  const archivedList = areas.filter((a) => Boolean(a.archivedAt));

  async function refresh() {
    const [all] = await Promise.all([
      api.getAreas(true),
      api.getAreas(false).catch(() => undefined),
    ]);
    onChanged(all);
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = activeList.findIndex((a) => a.id === active.id);
    const newIdx = activeList.findIndex((a) => a.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const reorderedActive = arrayMove(activeList, oldIdx, newIdx);
    const fullIds = [
      ...reorderedActive.map((a) => a.id),
      ...archivedList.map((a) => a.id),
    ];
    onChanged([...reorderedActive, ...archivedList]);
    await api.reorderAreas(fullIds);
    await refresh();
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createArea({
        name: newName.trim(),
        color: nextHabitColor(areas.length),
      });
      setNewName("");
      await refresh();
      showToast({ message: "Task area added", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add area");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(areaId: string) {
    if (!editName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateArea(areaId, {
        name: editName.trim(),
        color: editColor,
      });
      setEditingId(null);
      await refresh();
      showToast({ message: "Task area saved", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update area");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleArchive(area: Area) {
    setBusy(true);
    setError(null);
    try {
      await api.updateArea(area.id, { archived: !area.archivedAt });
      await refresh();
      showToast({
        message: area.archivedAt ? "Task area restored" : "Task area archived",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive area");
    } finally {
      setBusy(false);
    }
  }

  return (
    <HoloCard className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Task areas</h2>
          <p className="mt-0.5 text-xs opacity-60">
            Life and project buckets available when creating or editing tasks.
          </p>
        </div>
        {archivedList.length > 0 && (
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="min-h-11 shrink-0 px-2 text-xs font-medium opacity-70 hover:opacity-100"
          >
            {showArchived
              ? "Hide archived"
              : `Archived (${archivedList.length})`}
          </button>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(e) => void handleDragEnd(e)}
      >
        <SortableContext
          items={activeList.map((a) => a.id)}
          strategy={verticalListSortingStrategy}
        >
          <ul className="space-y-2">
            {activeList.map((area) => (
              <SortableRowShell key={area.id} id={area.id}>
                {({ attributes, listeners }) => (
                  <div className="rounded-xl border border-[var(--color-border)] p-2">
                    {editingId === area.id ? (
                      <div className="space-y-2.5 p-1">
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="min-h-11 text-sm"
                        />
                        <div className="flex flex-wrap gap-2">
                          {HABIT_COLORS.slice(0, 12).map((c) => (
                            <button
                              key={c}
                              type="button"
                              aria-label={`Color ${c}`}
                              onClick={() => setEditColor(c)}
                              className="h-7 w-7 rounded-full border"
                              style={{
                                background: c,
                                borderColor:
                                  editColor === c
                                    ? "var(--color-inverse)"
                                    : "transparent",
                              }}
                            />
                          ))}
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            aria-label="Cancel editing"
                            onClick={() => setEditingId(null)}
                            className="min-h-11 px-3 text-xs"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="accent"
                            disabled={busy}
                            onClick={() => void handleSaveEdit(area.id)}
                            className="min-h-11 px-4 text-xs"
                          >
                            <Check className="mr-1 h-4 w-4" />
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Reorder ${area.name}`}
                            className="flex h-11 w-8 shrink-0 touch-none items-center justify-center rounded-lg opacity-45 hover:opacity-100"
                            {...attributes}
                            {...listeners}
                          >
                            <GripVertical className="h-4 w-4" />
                          </button>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ background: area.color }}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium break-words">
                              {area.name}
                            </p>
                            <p className="font-mono text-[11px] opacity-60">
                              {area.slug}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            aria-label={`Edit ${area.name}`}
                            onClick={() => {
                              setEditingId(area.id);
                              setEditName(area.name);
                              setEditColor(area.color);
                            }}
                            className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 hover:opacity-100"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Archive ${area.name}`}
                            disabled={busy}
                            onClick={() => void handleToggleArchive(area)}
                            className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 hover:opacity-100"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </SortableRowShell>
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      {showArchived && archivedList.length > 0 && (
        <ul className="space-y-1.5 border-t border-[var(--color-border)] pt-3">
          {archivedList.map((area) => (
            <li
              key={area.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] px-3 py-1.5 text-xs opacity-75"
            >
              <span>
                {area.name}{" "}
                <span className="font-mono text-[10px]">({area.slug})</span>
              </span>
              <button
                type="button"
                onClick={() => void handleToggleArchive(area)}
                className="inline-flex min-h-11 items-center gap-1 px-2 font-medium hover:opacity-100"
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleAdd}
        className="flex gap-2 border-t border-[var(--color-border)] pt-3"
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New task area name"
          className="min-h-11 flex-1 text-sm"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={busy || !newName.trim()}
          className="min-h-11 gap-1 px-4 text-xs sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </form>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}
    </HoloCard>
  );
}

function CheckinFieldsEditorCard({
  fields,
  onChanged,
}: {
  fields: CheckinField[];
  onChanged: (next: CheckinField[]) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState<CheckinFieldType>("integer");
  const [newUnit, setNewUnit] = useState("");
  const [newMin, setNewMin] = useState("");
  const [newMax, setNewMax] = useState("");
  const [newGroup, setNewGroup] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [editMin, setEditMin] = useState("");
  const [editMax, setEditMax] = useState("");
  const [editGroup, setEditGroup] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const activeList = fields.filter((f) => !f.archivedAt);
  const archivedList = fields.filter((f) => Boolean(f.archivedAt));

  async function refresh() {
    const [all] = await Promise.all([
      api.getCheckinFields(true),
      api.getCheckinFields(false).catch(() => undefined),
    ]);
    onChanged(all);
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = activeList.findIndex((f) => f.id === active.id);
    const newIdx = activeList.findIndex((f) => f.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const reorderedActive = arrayMove(activeList, oldIdx, newIdx);
    const fullIds = [
      ...reorderedActive.map((f) => f.id),
      ...archivedList.map((f) => f.id),
    ];
    onChanged([...reorderedActive, ...archivedList]);
    await api.reorderCheckinFields(fullIds);
    await refresh();
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createCheckinField({
        label: newLabel.trim(),
        type: newType,
        unit: newUnit.trim() || null,
        min: newMin.trim() ? Number(newMin.trim()) : undefined,
        max: newMax.trim() ? Number(newMax.trim()) : undefined,
        group: newGroup.trim() || null,
      });
      setNewLabel("");
      setNewUnit("");
      setNewMin("");
      setNewMax("");
      setNewGroup("");
      await refresh();
      showToast({ message: "Check-in field added", tone: "success" });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to add check-in field",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(fieldId: string) {
    if (!editLabel.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateCheckinField(fieldId, {
        label: editLabel.trim(),
        unit: editUnit.trim() || null,
        min: editMin.trim() ? Number(editMin.trim()) : null,
        max: editMax.trim() ? Number(editMax.trim()) : null,
        group: editGroup.trim() || null,
      });
      setEditingId(null);
      await refresh();
      showToast({ message: "Check-in field saved", tone: "success" });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update check-in field",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleArchive(field: CheckinField) {
    setBusy(true);
    setError(null);
    try {
      await api.updateCheckinField(field.id, { archived: !field.archivedAt });
      await refresh();
      showToast({
        message: field.archivedAt
          ? "Check-in field restored"
          : "Check-in field archived",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to archive check-in field",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <HoloCard className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            Daily check-in fields
          </h2>
          <p className="mt-0.5 text-xs opacity-60">
            Pair a distance field (km/mi) and a duration field under the same
            group name to show pace automatically.
          </p>
        </div>
        {archivedList.length > 0 && (
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="min-h-11 shrink-0 px-2 text-xs font-medium opacity-70 hover:opacity-100"
          >
            {showArchived
              ? "Hide archived"
              : `Archived (${archivedList.length})`}
          </button>
        )}
      </div>

      {activeList.length > 0 ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={(e) => void handleDragEnd(e)}
        >
          <SortableContext
            items={activeList.map((f) => f.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="space-y-2">
              {activeList.map((field) => (
                <SortableRowShell key={field.id} id={field.id}>
                  {({ attributes, listeners }) => (
                    <div className="rounded-xl border border-[var(--color-border)] p-2">
                      {editingId === field.id ? (
                        <div className="space-y-2.5 p-1">
                          <div className="grid gap-2 sm:grid-cols-2">
                            <Input
                              value={editLabel}
                              onChange={(e) => setEditLabel(e.target.value)}
                              placeholder="Label"
                              className="min-h-11 text-sm"
                            />
                            <Input
                              value={editUnit}
                              onChange={(e) => setEditUnit(e.target.value)}
                              placeholder="Unit (optional, e.g. km)"
                              className="min-h-11 text-sm"
                            />
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              value={editMin}
                              onChange={(e) => setEditMin(e.target.value)}
                              placeholder="Min (optional)"
                              className="font-data min-h-11 text-sm"
                            />
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              value={editMax}
                              onChange={(e) => setEditMax(e.target.value)}
                              placeholder="Max (optional)"
                              className="font-data min-h-11 text-sm"
                            />
                            <Input
                              value={editGroup}
                              onChange={(e) => setEditGroup(e.target.value)}
                              placeholder="Group (optional, e.g. run)"
                              className="min-h-11 text-sm sm:col-span-2"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              aria-label="Cancel editing"
                              onClick={() => setEditingId(null)}
                              className="min-h-11 px-3 text-xs"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="accent"
                              disabled={busy}
                              onClick={() => void handleSaveEdit(field.id)}
                              className="min-h-11 px-4 text-xs"
                            >
                              <Check className="mr-1 h-4 w-4" />
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Reorder ${field.label}`}
                              className="flex h-11 w-8 shrink-0 touch-none items-center justify-center rounded-lg opacity-45 hover:opacity-100"
                              {...attributes}
                              {...listeners}
                            >
                              <GripVertical className="h-4 w-4" />
                            </button>
                            <div className="min-w-0">
                              <p className="text-sm font-medium break-words">
                                {field.label}
                                {field.unit ? ` (${field.unit})` : ""}
                              </p>
                              <p className="font-mono text-[11px] opacity-60">
                                {field.key} · {field.type}
                                {field.group ? ` · group:${field.group}` : ""}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center">
                            <button
                              type="button"
                              aria-label={`Edit ${field.label}`}
                              onClick={() => {
                                setEditingId(field.id);
                                setEditLabel(field.label);
                                setEditUnit(field.unit ?? "");
                                setEditMin(
                                  field.min !== null ? String(field.min) : "",
                                );
                                setEditMax(
                                  field.max !== null ? String(field.max) : "",
                                );
                                setEditGroup(field.group ?? "");
                              }}
                              className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 hover:opacity-100"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Archive ${field.label}`}
                              disabled={busy}
                              onClick={() => void handleToggleArchive(field)}
                              className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 hover:opacity-100"
                            >
                              <Archive className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </SortableRowShell>
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      ) : (
        <p className="text-xs opacity-65">
          No custom check-in fields yet. Your check-in card still shows rest
          day, no-spend, and notes.
        </p>
      )}

      {showArchived && archivedList.length > 0 && (
        <ul className="space-y-1.5 border-t border-[var(--color-border)] pt-3">
          {archivedList.map((field) => (
            <li
              key={field.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] px-3 py-1.5 text-xs opacity-75"
            >
              <span>
                {field.label}{" "}
                <span className="font-mono text-[10px]">
                  ({field.key} · {field.type})
                </span>
              </span>
              <button
                type="button"
                onClick={() => void handleToggleArchive(field)}
                className="inline-flex min-h-11 items-center gap-1 px-2 font-medium hover:opacity-100"
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleAdd}
        className="space-y-2.5 border-t border-[var(--color-border)] pt-3"
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="New field label (e.g. Sleep hours)"
            className="min-h-11 text-sm"
          />
          <SelectPicker
            value={newType}
            onChange={(v) => setNewType(v as CheckinFieldType)}
            options={CHECKIN_FIELD_TYPES.map((t) => ({
              value: t,
              label: t.charAt(0).toUpperCase() + t.slice(1),
            }))}
          />
          <Input
            value={newUnit}
            onChange={(e) => setNewUnit(e.target.value)}
            placeholder="Unit (optional, e.g. km, h)"
            className="min-h-11 text-sm"
          />
          <Input
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value)}
            placeholder="Pace group (optional, e.g. run)"
            className="min-h-11 text-sm"
          />
          <Input
            type="number"
            inputMode="decimal"
            step="any"
            value={newMin}
            onChange={(e) => setNewMin(e.target.value)}
            placeholder="Min (optional)"
            className="font-data min-h-11 text-sm"
          />
          <Input
            type="number"
            inputMode="decimal"
            step="any"
            value={newMax}
            onChange={(e) => setNewMax(e.target.value)}
            placeholder="Max (optional)"
            className="font-data min-h-11 text-sm"
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          disabled={busy || !newLabel.trim()}
          className="min-h-11 w-full gap-1.5 text-xs sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          Add check-in field
        </Button>
      </form>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}
    </HoloCard>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const mode = useThemeStore((state) => state.mode);
  const applyFromBaseColor = useThemeStore((state) => state.applyFromBaseColor);

  const [user, setUser] = useState<User | null>(
    () => peekCached<User>(apiPaths.me) ?? null,
  );
  const [settings, setSettings] = useState<UserSettings | null>(
    () => peekCached<User>(apiPaths.me)?.settings ?? null,
  );
  const [wallets, setWallets] = useState<Wallet[]>(
    () => peekCached<Wallet[]>(apiPaths.wallets) ?? [],
  );
  const [categories, setCategories] = useState<Category[]>(
    () =>
      peekCached<Category[]>(apiPaths.allCategories) ??
      peekCached<Category[]>(apiPaths.categories) ??
      [],
  );
  const [areas, setAreas] = useState<Area[]>(
    () =>
      peekCached<Area[]>(apiPaths.allAreas) ??
      peekCached<Area[]>(apiPaths.areas) ??
      [],
  );
  const [checkinFields, setCheckinFields] = useState<CheckinField[]>(
    () =>
      peekCached<CheckinField[]>(apiPaths.allCheckinFields) ??
      peekCached<CheckinField[]>(apiPaths.checkinFields) ??
      [],
  );
  const [activeSection, setActiveSection] = useState<SettingsSection | null>(
    () => {
      if (typeof window === "undefined") return null;
      const param = new URLSearchParams(window.location.search).get("section");
      return isSettingsSection(param) ? param : null;
    },
  );
  const [savingTheme, setSavingTheme] = useState(false);

  function openSection(section: SettingsSection) {
    setActiveSection(section);
  }

  function goBackToList() {
    setActiveSection(null);
    if (typeof window !== "undefined" && window.location.search) {
      window.history.replaceState(null, "", "/settings");
    }
  }

  async function handleThemeChange(nextMode: ThemeMode) {
    setSavingTheme(true);
    try {
      const updated = await api.updateSettings(settingsColorsForMode(nextMode));
      setSettings(updated);
      showToast({ message: "Appearance saved", tone: "success" });
    } finally {
      setSavingTheme(false);
    }
  }

  function handleLogout() {
    clearToken();
    clearResponseCache();
    router.replace("/login");
  }

  useEffect(() => {
    api
      .getMe()
      .then((me) => {
        setUser(me);
        if (me.settings) {
          setSettings(me.settings);
          applyFromBaseColor(me.settings.baseColor);
        }
      })
      .catch(() => undefined);

    api
      .getWallets()
      .then((list) => setWallets(list))
      .catch(() => undefined);

    api
      .getCategories(true)
      .then((list) => setCategories(list))
      .catch(() => undefined);

    api
      .getAreas(true)
      .then((list) => setAreas(list))
      .catch(() => undefined);

    api
      .getCheckinFields(true)
      .then((list) => setCheckinFields(list))
      .catch(() => undefined);
  }, [applyFromBaseColor]);

  const activeCategoriesCount = categories.filter((c) => !c.archivedAt).length;
  const activeAreasCount = areas.filter((a) => !a.archivedAt).length;
  const activeFieldsCount = checkinFields.filter((f) => !f.archivedAt).length;

  const currency = resolveCurrency(settings?.currency);
  const periodLabel =
    BUDGET_PERIOD_LABELS[settings?.budgetPeriod ?? "monthly"] ?? "Monthly";
  const moneySubtitle = settings
    ? settings.budgetTarget
      ? `${currency} · ${periodLabel} · ${formatMoney(settings.budgetTarget, currency)} target`
      : `${currency} · ${periodLabel}`
    : "Currency, timezone, spending budget";

  if (activeSection !== null) {
    return (
      <PageContainer>
        <motion.div
          key={activeSection}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <header className="mb-5 flex items-center justify-between gap-3 sm:mb-7">
            <button
              type="button"
              onClick={goBackToList}
              aria-label="Back to Settings"
              className="btn-accent-outline inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-xs font-medium sm:text-sm"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Settings</span>
            </button>

            <h1 className="min-w-0 flex-1 truncate text-center text-lg font-bold tracking-tight sm:text-xl">
              {SECTION_TITLES[activeSection]}
            </h1>

            <div className="w-20" aria-hidden />
          </header>

          <div className="space-y-4 lg:max-w-2xl">
            {activeSection === "appearance" && (
              <>
                <ThemePicker onChange={handleThemeChange} />
                {savingTheme && (
                  <p className="text-center text-xs opacity-60">Saving…</p>
                )}
              </>
            )}

            {activeSection === "money" && (
              <MoneySettingsCard
                key={settingsSignature(settings)}
                settings={settings}
                wallets={wallets}
                onSaved={setSettings}
              />
            )}

            {activeSection === "categories" && (
              <CategoriesEditorCard
                categories={categories}
                onChanged={setCategories}
              />
            )}

            {activeSection === "areas" && (
              <AreasEditorCard areas={areas} onChanged={setAreas} />
            )}

            {activeSection === "checkin" && (
              <>
                <FloorDayLabelCard
                  key={settings?.floorDayLabel ?? "Rest day"}
                  settings={settings}
                  onSaved={setSettings}
                />
                <CheckinFieldsEditorCard
                  fields={checkinFields}
                  onChanged={setCheckinFields}
                />
              </>
            )}

            {activeSection === "study" && (
              <StudySettingsCard
                key={String(settings?.studySessionsPerWeek ?? "")}
                settings={settings}
                onSaved={setSettings}
              />
            )}

            {activeSection === "account" && (
              <HoloCard className="space-y-4">
                <div>
                  <p className="text-xs uppercase tracking-wide opacity-60">
                    Owner account
                  </p>
                  <p className="mt-1 text-base font-semibold">
                    {user?.name || "Gridlife Owner"}
                  </p>
                  {user?.email && (
                    <p className="text-xs opacity-65 sm:text-sm">
                      {user.email}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  onClick={handleLogout}
                  variant="outline"
                  className="min-h-11 w-full gap-2"
                >
                  <LogOut className="h-4 w-4" />
                  Log out
                </Button>
              </HoloCard>
            )}
          </div>
        </motion.div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-5 flex items-center justify-center sm:mb-7">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            Settings
          </h1>
        </header>

        <HoloCard className="divide-y divide-[var(--color-border)] overflow-hidden p-0 lg:max-w-2xl">
          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <Palette className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Appearance"
            subtitle={mode === "dark" ? "Dark mode" : "Light mode"}
            showChevron
            onClick={() => openSection("appearance")}
          />

          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <WalletIcon className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Money"
            subtitle={moneySubtitle}
            showChevron
            onClick={() => openSection("money")}
          />

          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <Tags className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Income sources & categories"
            subtitle={`${activeCategoriesCount} active`}
            showChevron
            onClick={() => openSection("categories")}
          />

          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <FolderKanban className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Task areas"
            subtitle={`${activeAreasCount} active`}
            showChevron
            onClick={() => openSection("areas")}
          />

          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <ClipboardList className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Check-in fields"
            subtitle={`${activeFieldsCount} fields · ${settings?.floorDayLabel || "Rest day"}`}
            showChevron
            onClick={() => openSection("checkin")}
          />

          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <GraduationCap className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Study"
            subtitle={
              settings?.studySessionsPerWeek != null
                ? `${settings.studySessionsPerWeek} sessions / week`
                : "Weekly goal not set"
            }
            showChevron
            onClick={() => openSection("study")}
          />

          <ListRow
            leading={
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: "var(--color-surface-subtle)" }}
              >
                <UserIcon className="h-4 w-4 opacity-80" />
              </span>
            }
            title="Account"
            subtitle={user?.email ?? "Log out"}
            showChevron
            onClick={() => openSection("account")}
          />
        </HoloCard>
      </motion.div>
    </PageContainer>
  );
}
