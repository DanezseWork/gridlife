"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Trash2 } from "lucide-react";
import {
  BudgetPeriodFields,
  initBudgetDraft,
  resolveBudgetDraft,
  type BudgetDraftState,
} from "@/components/budget-period-fields";
import { CurrencyPicker } from "@/components/currency-picker";
import { GridlifeLogo } from "@/components/gridlife-logo";
import { HoloCard } from "@/components/holo-card";
import { SelectPicker } from "@/components/select-picker";
import { ToggleSwitch } from "@/components/toggle-switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  api,
  CHECKIN_FIELD_TYPES,
  type Area,
  type Category,
  type CategoryKind,
  type CheckinField,
  type CheckinFieldType,
  type Wallet,
} from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import {
  DEFAULT_CURRENCY,
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { nextHabitColor } from "@/lib/habit-colors";
import {
  AREA_PRESETS,
  CATEGORY_PRESETS,
  CHECKIN_PRESETS,
  EXAMPLE_SQL_STUDY_PACK,
  STARTER_HABIT_PRESETS,
} from "@/lib/onboarding-presets";
import { cn } from "@/lib/utils";

const STEP_TITLES = [
  "Profile & locale",
  "Spending budget",
  "Wallets",
  "Categories",
  "Task areas",
  "Daily check-in",
  "Habits & study",
] as const;

function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function OnboardingPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 0: Profile & locale
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [timezone, setTimezone] = useState<string>(() =>
    detectBrowserTimezone(),
  );

  // Step 1: Budget
  const [budgetDraft, setBudgetDraft] = useState<BudgetDraftState>(() =>
    initBudgetDraft(),
  );

  // Step 2: Wallets
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [walletName, setWalletName] = useState("Checking");
  const [walletCurrency, setWalletCurrency] =
    useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [walletOpening, setWalletOpening] = useState("");

  // Step 3: Categories
  const [existingCategories, setExistingCategories] = useState<Category[]>([]);
  const [selectedCategorySlugs, setSelectedCategorySlugs] = useState<string[]>(
    () => CATEGORY_PRESETS.map((c) => c.slug),
  );
  const [customCategoryName, setCustomCategoryName] = useState("");
  const [customCategoryKind, setCustomCategoryKind] =
    useState<CategoryKind>("expense");
  const [customCategoryBudget, setCustomCategoryBudget] = useState(true);

  // Step 4: Areas
  const [existingAreas, setExistingAreas] = useState<Area[]>([]);
  const [selectedAreaSlugs, setSelectedAreaSlugs] = useState<string[]>(() =>
    AREA_PRESETS.map((a) => a.slug),
  );
  const [customAreaName, setCustomAreaName] = useState("");

  // Step 5: Check-in fields + floor-day label
  const [existingFields, setExistingFields] = useState<CheckinField[]>([]);
  const [selectedCheckinPresets, setSelectedCheckinPresets] = useState<
    string[]
  >(["mood", "sleep_hours"]);
  const [floorDayLabel, setFloorDayLabel] = useState("Rest day");
  const [customFieldLabel, setCustomFieldLabel] = useState("");
  const [customFieldType, setCustomFieldType] =
    useState<CheckinFieldType>("integer");
  const [customFieldUnit, setCustomFieldUnit] = useState("");
  const [customFieldGroup, setCustomFieldGroup] = useState("");

  // Step 6: Starter habits & Study pack
  const [selectedHabitPresets, setSelectedHabitPresets] = useState<string[]>(
    [],
  );
  const [importExampleStudyPack, setImportExampleStudyPack] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/login");
      return;
    }

    let active = true;
    Promise.all([
      api.getMe(),
      api.getWallets(),
      api.getCategories(true),
      api.getAreas(true),
      api.getCheckinFields(true),
    ])
      .then(([me, wList, cList, aList, fList]) => {
        if (!active) return;
        if (me.name) setName(me.name);
        if (me.settings) {
          const resolvedCur = resolveCurrency(me.settings.currency);
          setCurrency(resolvedCur);
          setWalletCurrency(resolvedCur);
          if (me.settings.timezone && me.settings.timezone !== "UTC") {
            setTimezone(me.settings.timezone);
          }
          setBudgetDraft(
            initBudgetDraft({
              budgetPeriod: me.settings.budgetPeriod,
              periodAnchors: me.settings.periodAnchors,
              budgetTarget: me.settings.budgetTarget,
            }),
          );
          if (me.settings.floorDayLabel) {
            setFloorDayLabel(me.settings.floorDayLabel);
          }
        }
        setWallets(wList);
        setExistingCategories(cList);
        if (cList.length > 0) {
          setSelectedCategorySlugs(
            cList.filter((c) => !c.archivedAt).map((c) => c.slug),
          );
        }
        setExistingAreas(aList);
        if (aList.length > 0) {
          setSelectedAreaSlugs(
            aList.filter((a) => !a.archivedAt).map((a) => a.slug),
          );
        }
        setExistingFields(fList);
        setReady(true);
      })
      .catch(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
    };
  }, [router]);

  async function finishOnboarding() {
    setBusy(true);
    setError(null);
    try {
      await api.updateSettings({ completeOnboarding: true });
      await api.getMe().catch(() => undefined);
      router.replace("/tasks");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to finish onboarding",
      );
      setBusy(false);
    }
  }

  async function handleAddWallet() {
    if (!walletName.trim()) return;
    setError(null);
    const opening = walletOpening.trim() ? Number(walletOpening.trim()) : 0;
    if (Number.isNaN(opening) || opening < 0) {
      setError("Opening balance must be 0 or greater.");
      return;
    }

    setBusy(true);
    try {
      await api.createWallet({
        name: walletName.trim(),
        currency: walletCurrency,
        color: nextHabitColor(wallets.length),
        icon: "wallet",
        initialAmount: opening > 0 ? opening : undefined,
      });
      const refreshed = await api.getWallets();
      setWallets(refreshed);
      setWalletName("");
      setWalletOpening("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add wallet");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveWallet(walletId: string) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteWallet(walletId);
      setWallets(await api.getWallets());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Wallets with transactions can be managed later on the Finance tab",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCustomCategory() {
    if (!customCategoryName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createCategory({
        name: customCategoryName.trim(),
        kind: customCategoryKind,
        countsTowardBudget:
          customCategoryKind === "income" ? false : customCategoryBudget,
        color: nextHabitColor(existingCategories.length),
        icon: "sparkles",
      });
      const updated = await api.getCategories(true);
      setExistingCategories(updated);
      setSelectedCategorySlugs((prev) =>
        prev.includes(created.slug) ? prev : [...prev, created.slug],
      );
      setCustomCategoryName("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create category",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCustomArea() {
    if (!customAreaName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createArea({
        name: customAreaName.trim(),
        color: nextHabitColor(existingAreas.length),
      });
      const updated = await api.getAreas(true);
      setExistingAreas(updated);
      setSelectedAreaSlugs((prev) =>
        prev.includes(created.slug) ? prev : [...prev, created.slug],
      );
      setCustomAreaName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create area");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCustomCheckinField() {
    if (!customFieldLabel.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createCheckinField({
        label: customFieldLabel.trim(),
        type: customFieldType,
        unit: customFieldUnit.trim() || null,
        group: customFieldGroup.trim() || null,
      });
      setExistingFields(await api.getCheckinFields(true));
      setCustomFieldLabel("");
      setCustomFieldUnit("");
      setCustomFieldGroup("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create check-in field",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveStepAndContinue() {
    setError(null);
    setBusy(true);

    try {
      if (step === 0) {
        const tz = timezone.trim() || "UTC";
        try {
          Intl.DateTimeFormat(undefined, { timeZone: tz });
        } catch {
          setError("Enter a valid IANA timezone (e.g. UTC or America/New_York).");
          setBusy(false);
          return;
        }
        await api.updateSettings({
          name: name.trim() || null,
          currency,
          timezone: tz,
        });
        setWalletCurrency(currency);
      } else if (step === 1) {
        const resolved = resolveBudgetDraft(budgetDraft);
        if (resolved.error) {
          setError(resolved.error);
          setBusy(false);
          return;
        }
        await api.updateSettings({
          budgetPeriod: resolved.budgetPeriod,
          periodAnchors: resolved.periodAnchors,
          budgetTarget: resolved.budgetTarget,
        });
      } else if (step === 2) {
        if (wallets.length > 0) {
          await api.updateSettings({
            defaultSpendWallet: wallets[0].name,
          });
        }
      } else if (step === 3) {
        const selectedSet = new Set(selectedCategorySlugs);
        if (selectedSet.size === 0) {
          setError("Keep at least one active category.");
          setBusy(false);
          return;
        }
        const bySlug = new Map(existingCategories.map((c) => [c.slug, c]));
        for (const preset of CATEGORY_PRESETS) {
          const existing = bySlug.get(preset.slug);
          const wanted = selectedSet.has(preset.slug);
          if (wanted && !existing) {
            await api.createCategory(preset);
          } else if (wanted && existing?.archivedAt) {
            await api.updateCategory(existing.id, { archived: false });
          } else if (!wanted && existing && !existing.archivedAt) {
            await api.updateCategory(existing.id, { archived: true });
          }
        }
        for (const cat of existingCategories) {
          const isPreset = CATEGORY_PRESETS.some((p) => p.slug === cat.slug);
          if (isPreset) continue;
          const wanted = selectedSet.has(cat.slug);
          if (wanted && cat.archivedAt) {
            await api.updateCategory(cat.id, { archived: false });
          } else if (!wanted && !cat.archivedAt) {
            await api.updateCategory(cat.id, { archived: true });
          }
        }
        setExistingCategories(await api.getCategories(true));
      } else if (step === 4) {
        const selectedSet = new Set(selectedAreaSlugs);
        const bySlug = new Map(existingAreas.map((a) => [a.slug, a]));
        for (const preset of AREA_PRESETS) {
          const existing = bySlug.get(preset.slug);
          const wanted = selectedSet.has(preset.slug);
          if (wanted && !existing) {
            await api.createArea(preset);
          } else if (wanted && existing?.archivedAt) {
            await api.updateArea(existing.id, { archived: false });
          } else if (!wanted && existing && !existing.archivedAt) {
            await api.updateArea(existing.id, { archived: true });
          }
        }
        for (const area of existingAreas) {
          const isPreset = AREA_PRESETS.some((p) => p.slug === area.slug);
          if (isPreset) continue;
          const wanted = selectedSet.has(area.slug);
          if (wanted && area.archivedAt) {
            await api.updateArea(area.id, { archived: false });
          } else if (!wanted && !area.archivedAt) {
            await api.updateArea(area.id, { archived: true });
          }
        }
        setExistingAreas(await api.getAreas(true));
      } else if (step === 5) {
        const byKey = new Map(existingFields.map((f) => [f.key, f]));
        for (const group of CHECKIN_PRESETS) {
          if (!selectedCheckinPresets.includes(group.id)) continue;
          for (const fieldDef of group.fields) {
            const existing = byKey.get(fieldDef.key);
            if (!existing) {
              await api.createCheckinField({
                key: fieldDef.key,
                label: fieldDef.label,
                type: fieldDef.type,
                unit: fieldDef.unit ?? null,
                min: fieldDef.min ?? null,
                max: fieldDef.max ?? null,
                placeholder: fieldDef.placeholder ?? null,
                group: fieldDef.group ?? null,
              });
            } else if (existing.archivedAt) {
              await api.updateCheckinField(existing.id, { archived: false });
            }
          }
        }
        await api.updateSettings({
          floorDayLabel: floorDayLabel.trim() || "Rest day",
        });
        setExistingFields(await api.getCheckinFields(true));
      } else if (step === 6) {
        let flashcardHabitId: string | null = null;
        const currentHabits = await api.getHabits();
        const existingHabitNames = new Set(
          currentHabits.map((h) => h.name.trim().toLowerCase()),
        );

        for (const preset of STARTER_HABIT_PRESETS) {
          if (!selectedHabitPresets.includes(preset.id)) continue;
          if (existingHabitNames.has(preset.name.toLowerCase())) {
            const match = currentHabits.find(
              (h) => h.name.trim().toLowerCase() === preset.name.toLowerCase(),
            );
            if (preset.isFlashcardHabit && match) {
              flashcardHabitId = match.id;
            }
            continue;
          }
          const created = await api.createHabit({
            name: preset.name,
            color: preset.color,
            icon: preset.icon,
            targetCount: preset.targetCount,
            frequency: preset.frequency,
            weeklyDays: preset.weeklyDays,
          });
          if (preset.isFlashcardHabit) {
            flashcardHabitId = created.id;
          }
        }

        if (importExampleStudyPack) {
          const imported = await api.importStudyPlanPack(
            EXAMPLE_SQL_STUDY_PACK,
          );
          if (flashcardHabitId) {
            const decks = await api.getStudyDecks();
            const packDeck = decks.find((d) => d.planId === imported.planId);
            if (packDeck) {
              await api.updateStudyDeck(packDeck.id, {
                completionHabitId: flashcardHabitId,
              });
            }
          }
        }

        await finishOnboarding();
        return;
      }

      setStep((s) => Math.min(s + 1, STEP_TITLES.length - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save step");
    } finally {
      setBusy(false);
    }
  }

  function handleSkipStep() {
    setError(null);
    if (step >= STEP_TITLES.length - 1) {
      void finishOnboarding();
    } else {
      setStep((s) => s + 1);
    }
  }

  if (!ready) {
    return null;
  }

  const allDisplayCategories = [
    ...CATEGORY_PRESETS.map((p) => ({
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      countsTowardBudget: p.countsTowardBudget,
    })),
    ...existingCategories
      .filter((c) => !CATEGORY_PRESETS.some((p) => p.slug === c.slug))
      .map((c) => ({
        slug: c.slug,
        name: c.name,
        kind: c.kind,
        countsTowardBudget: c.countsTowardBudget,
      })),
  ];

  const allDisplayAreas = [
    ...AREA_PRESETS.map((p) => ({ slug: p.slug, name: p.name })),
    ...existingAreas
      .filter((a) => !AREA_PRESETS.some((p) => p.slug === a.slug))
      .map((a) => ({ slug: a.slug, name: a.name })),
  ];

  const customFieldsOnly = existingFields.filter(
    (f) =>
      !f.archivedAt &&
      !CHECKIN_PRESETS.some((g) => g.fields.some((gf) => gf.key === f.key)),
  );

  return (
    <div
      className="min-h-screen px-4 py-6 sm:px-6"
      style={{
        background: "var(--color-base)",
        paddingTop: "calc(1.25rem + env(safe-area-inset-top, 0px))",
        paddingBottom: "calc(2rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="mx-auto w-full max-w-xl space-y-5">
        <header className="flex items-center justify-between gap-3">
          <GridlifeLogo className="text-xl sm:text-2xl" />
          <button
            type="button"
            disabled={busy}
            onClick={() => void finishOnboarding()}
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium opacity-60 transition-opacity hover:opacity-100"
          >
            Skip setup
          </button>
        </header>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs opacity-60">
            <span>
              Step {step + 1} of {STEP_TITLES.length}
            </span>
            <span>{STEP_TITLES[step]}</span>
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {STEP_TITLES.map((label, idx) => (
              <button
                key={label}
                type="button"
                aria-label={`Go to ${label}`}
                onClick={() => {
                  setError(null);
                  setStep(idx);
                }}
                className="h-1.5 rounded-full transition-opacity"
                style={{
                  background:
                    idx <= step
                      ? "var(--color-inverse)"
                      : "var(--color-border)",
                  opacity: idx === step ? 1 : idx < step ? 0.55 : 0.35,
                }}
              />
            ))}
          </div>
        </div>

        <HoloCard className="space-y-5 p-5 sm:p-6">
          {step === 0 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Welcome to Gridlife
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Set your display name, default currency, and timezone.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="onb-name">Your name (optional)</Label>
                <Input
                  id="onb-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex"
                  className="min-h-11"
                />
              </div>

              <div className="space-y-2">
                <Label>Default currency</Label>
                <CurrencyPicker
                  value={currency}
                  onChange={(c) => setCurrency(c)}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="onb-tz">Timezone</Label>
                  <button
                    type="button"
                    onClick={() => setTimezone(detectBrowserTimezone())}
                    className="text-[11px] font-medium opacity-65 hover:opacity-100"
                  >
                    Use device
                  </button>
                </div>
                <Input
                  id="onb-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  placeholder="e.g. UTC or America/New_York"
                  className="min-h-11"
                />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Spending budget
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Choose how often your discretionary spending budget resets, or
                  turn budgeting off.
                </p>
              </div>
              <BudgetPeriodFields
                draft={budgetDraft}
                onChange={setBudgetDraft}
                currencyCode={currency}
              />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Wallets
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Add accounts or cash wallets. Opening balances are recorded as
                  an initial income transaction.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(["Checking", "Cash", "Savings", "Credit Card"] as const).map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWalletName(preset)}
                      className="rounded-lg border border-[var(--color-border)] px-2.5 py-1 text-xs opacity-75 hover:opacity-100"
                    >
                      + {preset}
                    </button>
                  ),
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-1">
                  <Label htmlFor="onb-wallet-name">Wallet name</Label>
                  <Input
                    id="onb-wallet-name"
                    value={walletName}
                    onChange={(e) => setWalletName(e.target.value)}
                    placeholder="Checking"
                    className="min-h-11"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-1">
                  <Label>Currency</Label>
                  <CurrencyPicker
                    value={walletCurrency}
                    onChange={setWalletCurrency}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-1">
                  <Label htmlFor="onb-wallet-bal">Opening balance</Label>
                  <Input
                    id="onb-wallet-bal"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={walletOpening}
                    onChange={(e) => setWalletOpening(e.target.value)}
                    placeholder="0.00"
                    className="font-data min-h-11"
                  />
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                disabled={busy || !walletName.trim()}
                onClick={() => void handleAddWallet()}
                className="w-full min-h-11 gap-1.5"
              >
                <Plus className="h-4 w-4" />
                Add wallet
              </Button>

              {wallets.length > 0 && (
                <ul className="space-y-2 pt-1">
                  {wallets.map((w) => (
                    <li
                      key={w.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium">{w.name}</p>
                        <p className="font-data text-xs opacity-60">
                          {formatMoney(w.balance, resolveCurrency(w.currency))}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${w.name}`}
                        onClick={() => void handleRemoveWallet(w.id)}
                        className="rounded-md p-1.5 opacity-55 hover:opacity-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Transaction categories
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Pick the categories you use, or add your own. You can edit or
                  reorder these anytime in Settings.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {allDisplayCategories.map((cat) => {
                  const checked = selectedCategorySlugs.includes(cat.slug);
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      onClick={() =>
                        setSelectedCategorySlugs((prev) =>
                          prev.includes(cat.slug)
                            ? prev.filter((s) => s !== cat.slug)
                            : [...prev, cat.slug],
                        )
                      }
                      className={cn(
                        "flex min-h-10 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors",
                        checked
                          ? "chip-active"
                          : "border-[var(--color-border)] opacity-65 hover:opacity-100",
                      )}
                    >
                      <span className="truncate font-medium">{cat.name}</span>
                      {checked && (
                        <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                <p className="text-xs font-medium opacity-75">
                  Add custom category
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={customCategoryName}
                    onChange={(e) => setCustomCategoryName(e.target.value)}
                    placeholder="e.g. Pet care"
                    className="min-h-10"
                  />
                  <SelectPicker
                    value={customCategoryKind}
                    onChange={(val) =>
                      setCustomCategoryKind(val as CategoryKind)
                    }
                    options={[
                      { value: "expense", label: "Expense" },
                      { value: "income", label: "Income" },
                      { value: "both", label: "Both" },
                    ]}
                  />
                </div>
                {customCategoryKind !== "income" && (
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className="opacity-75">
                      Counts toward spending budget
                    </span>
                    <ToggleSwitch
                      checked={customCategoryBudget}
                      onCheckedChange={setCustomCategoryBudget}
                      aria-label="Counts toward spending budget"
                    />
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !customCategoryName.trim()}
                  onClick={() => void handleAddCustomCategory()}
                  className="w-full min-h-10 text-xs"
                >
                  Add category
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Task areas
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Optional life/work buckets for tagging tasks and open loops.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {allDisplayAreas.map((area) => {
                  const checked = selectedAreaSlugs.includes(area.slug);
                  return (
                    <button
                      key={area.slug}
                      type="button"
                      onClick={() =>
                        setSelectedAreaSlugs((prev) =>
                          prev.includes(area.slug)
                            ? prev.filter((s) => s !== area.slug)
                            : [...prev, area.slug],
                        )
                      }
                      className={cn(
                        "flex min-h-10 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors",
                        checked
                          ? "chip-active"
                          : "border-[var(--color-border)] opacity-65 hover:opacity-100",
                      )}
                    >
                      <span className="truncate font-medium">{area.name}</span>
                      {checked && (
                        <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <Input
                  value={customAreaName}
                  onChange={(e) => setCustomAreaName(e.target.value)}
                  placeholder="Add custom area (e.g. Home)"
                  className="min-h-10 flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !customAreaName.trim()}
                  onClick={() => void handleAddCustomArea()}
                  className="min-h-10"
                >
                  Add
                </Button>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Daily check-in & rest days
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Choose metrics for your daily check-in card on Tasks. Yes/no
                  daily habits belong on the Habits tab.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {CHECKIN_PRESETS.map((preset) => {
                  const checked = selectedCheckinPresets.includes(preset.id);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setSelectedCheckinPresets((prev) =>
                          prev.includes(preset.id)
                            ? prev.filter((id) => id !== preset.id)
                            : [...prev, preset.id],
                        )
                      }
                      className={cn(
                        "flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition-colors",
                        checked
                          ? "chip-active"
                          : "border-[var(--color-border)] opacity-70 hover:opacity-100",
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium sm:text-sm">
                          {preset.title}
                        </p>
                        <p className="mt-0.5 text-[11px] opacity-65">
                          {preset.description}
                        </p>
                      </div>
                      {checked && (
                        <Check
                          className="mt-0.5 h-4 w-4 shrink-0"
                          strokeWidth={2.5}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {customFieldsOnly.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customFieldsOnly.map((f) => (
                    <span
                      key={f.id}
                      className="rounded-lg border border-[var(--color-border)] px-2.5 py-1 text-xs"
                    >
                      {f.label} ({f.type})
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                <p className="text-xs font-medium opacity-75">
                  Add custom check-in field
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={customFieldLabel}
                    onChange={(e) => setCustomFieldLabel(e.target.value)}
                    placeholder="Field label (e.g. Cycling)"
                    className="min-h-10"
                  />
                  <SelectPicker
                    value={customFieldType}
                    onChange={(v) => setCustomFieldType(v as CheckinFieldType)}
                    options={CHECKIN_FIELD_TYPES.map((t) => ({
                      value: t,
                      label: t.charAt(0).toUpperCase() + t.slice(1),
                    }))}
                  />
                  <Input
                    value={customFieldUnit}
                    onChange={(e) => setCustomFieldUnit(e.target.value)}
                    placeholder="Unit (optional, e.g. km)"
                    className="min-h-10"
                  />
                  <Input
                    value={customFieldGroup}
                    onChange={(e) => setCustomFieldGroup(e.target.value)}
                    placeholder="Pace group (optional)"
                    className="min-h-10"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !customFieldLabel.trim()}
                  onClick={() => void handleAddCustomCheckinField()}
                  className="w-full min-h-10 text-xs"
                >
                  Add custom field
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onb-floor-label">
                  Streak-protecting rest day label
                </Label>
                <Input
                  id="onb-floor-label"
                  value={floorDayLabel}
                  onChange={(e) => setFloorDayLabel(e.target.value)}
                  placeholder="Rest day"
                  className="min-h-11"
                />
                <p className="text-[11px] opacity-55">
                  Toggling this on your daily check-in keeps your study streak
                  intact on recovery days.
                </p>
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  Starter habits & study
                </h1>
                <p className="mt-0.5 text-xs opacity-60">
                  Everything below is optional — pick any starter habits or load
                  an example structured study plan.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Starter habits (optional)</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {STARTER_HABIT_PRESETS.map((habit) => {
                    const checked = selectedHabitPresets.includes(habit.id);
                    return (
                      <button
                        key={habit.id}
                        type="button"
                        onClick={() =>
                          setSelectedHabitPresets((prev) =>
                            prev.includes(habit.id)
                              ? prev.filter((id) => id !== habit.id)
                              : [...prev, habit.id],
                          )
                        }
                        className={cn(
                          "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors sm:text-sm",
                          checked
                            ? "chip-active"
                            : "border-[var(--color-border)] opacity-70 hover:opacity-100",
                        )}
                      >
                        <span className="font-medium">
                          {habit.name}
                          {habit.targetCount > 1
                            ? ` (${habit.targetCount}×)`
                            : ""}
                        </span>
                        {checked && (
                          <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="flex items-center justify-between gap-3 rounded-xl p-3.5"
                style={{
                  background: "var(--color-surface-subtle)",
                  border: "1px solid var(--color-border)",
                }}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium sm:text-sm">
                    Import example Study Plan Pack (SQL Fundamentals)
                  </p>
                  <p className="mt-0.5 text-[11px] opacity-60">
                    Adds 1 phase with 3 structured practice sessions, free docs
                    links, and a starter flashcard deck.
                  </p>
                </div>
                <ToggleSwitch
                  checked={importExampleStudyPack}
                  onCheckedChange={setImportExampleStudyPack}
                  aria-label="Import example SQL Fundamentals study plan pack"
                />
              </div>
            </div>
          )}

          {error && (
            <p
              className="text-xs sm:text-sm"
              style={{ color: "var(--color-expense)" }}
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || step === 0}
              onClick={() => {
                setError(null);
                setStep((s) => Math.max(0, s - 1));
              }}
              className="min-h-11"
            >
              Back
            </Button>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={handleSkipStep}
                className="min-h-11"
              >
                Skip
              </Button>
              <Button
                type="button"
                variant="accent"
                disabled={busy}
                onClick={() => void handleSaveStepAndContinue()}
                className="min-h-11 px-5"
              >
                {busy
                  ? "Saving…"
                  : step === STEP_TITLES.length - 1
                    ? "Finish setup"
                    : "Continue"}
              </Button>
            </div>
          </div>
        </HoloCard>
      </div>
    </div>
  );
}
