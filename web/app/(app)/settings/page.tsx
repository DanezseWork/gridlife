"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { LogOut } from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { PageContainer } from "@/components/page-container";
import { SelectPicker } from "@/components/select-picker";
import { ThemePicker } from "@/components/theme-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  api,
  apiPaths,
  clearResponseCache,
  peekCached,
  type PaydayMarker,
  type User,
  type UserSettings,
  type Wallet,
} from "@/lib/api";
import { clearToken } from "@/lib/auth";
import {
  settingsColorsForMode,
  useThemeStore,
  type ThemeMode,
} from "@/store/theme";

function formatPaydaysInput(paydays: PaydayMarker[] | undefined): string {
  if (!paydays || paydays.length === 0) return "15, last";
  return paydays.map((item) => String(item)).join(", ");
}

function parsePaydaysInput(raw: string): PaydayMarker[] | null {
  const parts = raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  if (parts.length < 1 || parts.length > 4) return null;

  const parsed: PaydayMarker[] = [];
  for (const part of parts) {
    if (part === "last") {
      parsed.push("last");
      continue;
    }
    if (!/^\d+$/.test(part)) return null;
    const day = Number(part);
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    parsed.push(day);
  }
  return parsed;
}

function settingsSignature(settings: UserSettings | null): string {
  if (!settings) return "empty";
  return [
    settings.timezone,
    settings.flexTargetPerHalf ?? "",
    formatPaydaysInput(settings.paydays),
    settings.savingsFloor ?? "",
    settings.studySessionsPerWeek ?? "",
    settings.defaultSpendWallet ?? "",
  ].join("|");
}

function BudgetSettingsCard({
  settings,
  wallets,
  onSaved,
}: {
  settings: UserSettings | null;
  wallets: Wallet[];
  onSaved: (next: UserSettings) => void;
}) {
  const [timezone, setTimezone] = useState(settings?.timezone ?? "UTC");
  const [defaultSpendWallet, setDefaultSpendWallet] = useState(
    settings?.defaultSpendWallet ?? "",
  );
  const [flexTarget, setFlexTarget] = useState(
    settings?.flexTargetPerHalf ?? "",
  );
  const [savingsFloor, setSavingsFloor] = useState(
    settings?.savingsFloor ?? "",
  );
  const [paydaysText, setPaydaysText] = useState(
    formatPaydaysInput(settings?.paydays),
  );
  const [studySessions, setStudySessions] = useState(
    settings?.studySessionsPerWeek != null
      ? String(settings.studySessionsPerWeek)
      : "",
  );
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const walletNames = Array.from(
    new Set([
      ...wallets.map((w) => w.name),
      ...(defaultSpendWallet ? [defaultSpendWallet] : []),
    ]),
  );

  async function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const tz = timezone.trim() || "UTC";
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
    } catch {
      setError("Enter a valid IANA timezone (e.g. Asia/Manila or UTC).");
      return;
    }

    const paydays = parsePaydaysInput(paydaysText);
    if (!paydays) {
      setError('Paydays must be 1–4 day numbers (1–31) or "last" (e.g. 15, last).');
      return;
    }

    const flexVal = flexTarget.trim() ? Number(flexTarget.trim()) : null;
    if (flexVal !== null && (Number.isNaN(flexVal) || flexVal < 0)) {
      setError("Flex target per half-month must be 0 or greater.");
      return;
    }

    const floorVal = savingsFloor.trim() ? Number(savingsFloor.trim()) : null;
    if (floorVal !== null && (Number.isNaN(floorVal) || floorVal < 0)) {
      setError("Savings floor must be 0 or greater.");
      return;
    }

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
        timezone: tz,
        defaultSpendWallet: defaultSpendWallet.trim() || null,
        flexTargetPerHalf: flexVal,
        savingsFloor: floorVal,
        paydays,
        studySessionsPerWeek: studyVal,
      });
      onSaved(updated);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <HoloCard>
      <form onSubmit={handleSaveBudget} className="space-y-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Budget</h2>
          <p className="mt-0.5 text-xs opacity-55">
            Half-month flex pool, paydays, and assistant defaults.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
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
                className="text-[11px] font-medium opacity-60 hover:opacity-100"
              >
                Use device
              </button>
            </div>
            <Input
              id="settings-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="UTC"
              className="min-h-11"
            />
          </div>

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
            <Label htmlFor="settings-flex-target">Flex target / half</Label>
            <Input
              id="settings-flex-target"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={flexTarget}
              onChange={(e) => setFlexTarget(e.target.value)}
              placeholder="Not set"
              className="font-data min-h-11"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="settings-savings-floor">Savings floor</Label>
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

          <div className="space-y-2">
            <Label htmlFor="settings-paydays">Paydays</Label>
            <Input
              id="settings-paydays"
              value={paydaysText}
              onChange={(e) => setPaydaysText(e.target.value)}
              placeholder="15, last"
              className="font-data min-h-11"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="settings-study-sessions">Study sessions / week</Label>
            <Input
              id="settings-study-sessions"
              type="number"
              inputMode="numeric"
              min="0"
              max="50"
              value={studySessions}
              onChange={(e) => setStudySessions(e.target.value)}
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
          className="w-full min-h-11"
        >
          {saving ? "Saving…" : savedFlash ? "Saved" : "Save budget settings"}
        </Button>
      </form>
    </HoloCard>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const applyFromBaseColor = useThemeStore((state) => state.applyFromBaseColor);
  const [settings, setSettings] = useState<UserSettings | null>(
    () => peekCached<User>(apiPaths.me)?.settings ?? null,
  );
  const [wallets, setWallets] = useState<Wallet[]>(
    () => peekCached<Wallet[]>(apiPaths.wallets) ?? [],
  );
  const [savingTheme, setSavingTheme] = useState(false);

  async function handleThemeChange(mode: ThemeMode) {
    setSavingTheme(true);
    try {
      const updated = await api.updateSettings(settingsColorsForMode(mode));
      setSettings(updated);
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
  }, [applyFromBaseColor]);

  return (
    <PageContainer>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-6 flex items-center justify-center sm:mb-8">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            Settings
          </h1>
        </header>

        <div className="space-y-4 lg:max-w-2xl">
          <ThemePicker onChange={handleThemeChange} />

          <BudgetSettingsCard
            key={settingsSignature(settings)}
            settings={settings}
            wallets={wallets}
            onSaved={setSettings}
          />

          <HoloCard>
            <Button
              type="button"
              onClick={handleLogout}
              variant="outline"
              className="w-full min-h-11 gap-2 sm:min-h-12"
            >
              <LogOut className="h-4 w-4" />
              Log out
            </Button>
          </HoloCard>

          {savingTheme && (
            <p className="text-center text-xs opacity-50 sm:text-sm">Saving…</p>
          )}
        </div>
      </motion.div>
    </PageContainer>
  );
}
