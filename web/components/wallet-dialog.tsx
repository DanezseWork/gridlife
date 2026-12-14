"use client";

import { createElement, useState } from "react";
import { Scale, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { CurrencyPicker } from "@/components/currency-picker";
import { CollapsibleIconPicker } from "@/components/collapsible-icon-picker";
import { HABIT_COLORS } from "@/lib/habit-colors";
import { getReadableItemColor } from "@/lib/color-utils";
import {
  DEFAULT_CURRENCY,
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import type { Wallet } from "@/lib/api";
import {
  DEFAULT_WALLET_ICON,
  getWalletIconComponent,
  WALLET_ICON_IDS,
  isWalletIconId,
  type WalletIconId,
} from "@/lib/wallet-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

export interface WalletForm {
  name: string;
  color: string;
  icon: WalletIconId;
  currency: CurrencyCode;
  initialAmount: string;
}

interface WalletDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallet?: Wallet | null;
  onCreate?: (data: {
    name: string;
    color: string;
    icon: string;
    currency: string;
    initialAmount?: number;
  }) => Promise<void>;
  onUpdate?: (
    walletId: string,
    data: {
      name: string;
      color: string;
      icon: string;
      currency: string;
    },
  ) => Promise<void>;
  onDelete?: (walletId: string) => Promise<void>;
  onAdjustBalance?: (
    walletId: string,
    data: { targetBalance: number; note?: string },
  ) => Promise<void>;
  defaultColor: string;
}

const DEFAULT_FORM: WalletForm = {
  name: "",
  color: HABIT_COLORS[0],
  icon: DEFAULT_WALLET_ICON,
  currency: DEFAULT_CURRENCY,
  initialAmount: "",
};

export function WalletDialog({
  open,
  onOpenChange,
  wallet,
  onCreate,
  onUpdate,
  onDelete,
  onAdjustBalance,
  defaultColor,
}: WalletDialogProps) {
  const mode = useThemeStore((state) => state.mode);
  const isEditing = wallet != null;
  const dialogKey = `${open ? "open" : "closed"}:${wallet?.id ?? "new"}:${wallet?.balance ?? ""}:${defaultColor}`;
  const buildInitialForm = (): WalletForm =>
    wallet
      ? {
          name: wallet.name,
          color: wallet.color,
          icon: isWalletIconId(wallet.icon) ? wallet.icon : DEFAULT_WALLET_ICON,
          currency: resolveCurrency(wallet.currency),
          initialAmount: "",
        }
      : {
          ...DEFAULT_FORM,
          color: defaultColor,
        };

  const [formState, setFormState] = useState<{
    key: string;
    form: WalletForm;
    confirmDelete: boolean;
  }>(() => ({
    key: dialogKey,
    form: buildInitialForm(),
    confirmDelete: false,
  }));

  const form =
    formState.key === dialogKey ? formState.form : buildInitialForm();
  const confirmDelete =
    formState.key === dialogKey ? formState.confirmDelete : false;

  function setForm(
    updater: WalletForm | ((current: WalletForm) => WalletForm),
  ) {
    setFormState((prev) => {
      const base = prev.key === dialogKey ? prev.form : buildInitialForm();
      const nextForm = typeof updater === "function" ? updater(base) : updater;
      return {
        key: dialogKey,
        form: nextForm,
        confirmDelete: prev.key === dialogKey ? prev.confirmDelete : false,
      };
    });
  }

  function setConfirmDelete(next: boolean) {
    setFormState((prev) => ({
      key: dialogKey,
      form: prev.key === dialogKey ? prev.form : buildInitialForm(),
      confirmDelete: next,
    }));
  }

  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adjustState, setAdjustState] = useState<{
    key: string;
    open: boolean;
    targetBalance: string;
    note: string;
  }>(() => ({
    key: dialogKey,
    open: false,
    targetBalance: wallet?.balance ?? "0",
    note: "",
  }));
  const [adjusting, setAdjusting] = useState(false);

  const activeAdjust =
    adjustState.key === dialogKey
      ? adjustState
      : {
          key: dialogKey,
          open: false,
          targetBalance: wallet?.balance ?? "0",
          note: "",
        };

  async function handleApplyAdjustment() {
    if (!isEditing || !wallet || !onAdjustBalance || adjusting || submitting) {
      return;
    }
    const parsedTarget = parseFloat(activeAdjust.targetBalance);
    if (Number.isNaN(parsedTarget)) return;

    setAdjusting(true);
    try {
      await onAdjustBalance(wallet.id, {
        targetBalance: parsedTarget,
        note: activeAdjust.note.trim() || undefined,
      });
      onOpenChange(false);
    } finally {
      setAdjusting(false);
    }
  }

  async function handleSubmit() {
    if (!form.name.trim() || submitting || deleting) return;
    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        color: form.color,
        icon: form.icon,
        currency: form.currency,
      };
      if (isEditing && onUpdate && wallet) {
        await onUpdate(wallet.id, payload);
      } else if (onCreate) {
        const initialAmount = form.initialAmount.trim()
          ? parseFloat(form.initialAmount)
          : undefined;
        await onCreate({
          ...payload,
          initialAmount:
            initialAmount != null &&
            !Number.isNaN(initialAmount) &&
            initialAmount !== 0
              ? initialAmount
              : undefined,
        });
      }
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!isEditing || !onDelete || !wallet || deleting || submitting) return;
    setDeleting(true);
    try {
      await onDelete(wallet.id);
      onOpenChange(false);
    } finally {
      setDeleting(false);
    }
  }

  const previewBalance = isEditing
    ? wallet?.balance ?? "0"
    : form.initialAmount.trim() || "0";

  const displayColor = getReadableItemColor(form.color, mode);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit wallet" : "New wallet"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <div
            className="flex items-center gap-3 rounded-xl p-3"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{
                background: `color-mix(in srgb, ${displayColor} 16%, transparent)`,
              }}
            >
              {createElement(getWalletIconComponent(form.icon), {
                className: "h-5 w-5",
                style: { color: displayColor },
              })}
            </div>
            <div className="min-w-0">
              <p className="truncate font-medium">
                {form.name.trim() || "Wallet name"}
              </p>
              <p className="font-data text-sm opacity-70">
                {formatMoney(previewBalance, form.currency)}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="wallet-name">Name</Label>
            <Input
              id="wallet-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Emergency fund"
              autoFocus={!isEditing}
              className="min-h-11 border-[var(--color-border)] bg-transparent sm:min-h-12"
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSubmit();
              }}
            />
          </div>

          <div className="space-y-2">
            <Label>Currency</Label>
            <CurrencyPicker
              value={form.currency}
              onChange={(currency) => setForm((f) => ({ ...f, currency }))}
              disabled={submitting || deleting}
            />
          </div>

          <div className="space-y-2">
            <Label>Color</Label>
            <div className="flex flex-wrap gap-2">
              {HABIT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Select color ${color}`}
                  onClick={() => setForm((f) => ({ ...f, color }))}
                  className={cn(
                    "h-9 w-9 rounded-full border border-black/10 transition-transform active:scale-95",
                    form.color === color &&
                      "ring-2 ring-offset-2 ring-offset-[var(--color-popover)]",
                  )}
                  style={{
                    background: color,
                    ...(form.color === color
                      ? { boxShadow: `0 0 0 2px ${getReadableItemColor(color, mode)}` }
                      : {}),
                  }}
                />
              ))}
            </div>
          </div>

          <CollapsibleIconPicker
            iconIds={WALLET_ICON_IDS}
            selectedIcon={form.icon}
            onSelect={(icon) => setForm((f) => ({ ...f, icon: icon as WalletIconId }))}
            getIconComponent={getWalletIconComponent}
            accentColor={displayColor}
            columns={5}
            resetKey={open ? wallet?.id ?? "new" : undefined}
          />

          {!isEditing && (
            <div className="space-y-2">
              <Label htmlFor="wallet-initial">
                Initial amount (optional, negative for debt)
              </Label>
              <Input
                id="wallet-initial"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={form.initialAmount}
                onChange={(e) =>
                  setForm((f) => ({ ...f, initialAmount: e.target.value }))
                }
                placeholder="0.00 or -500.00"
                className="font-data min-h-11 border-[var(--color-border)] bg-transparent sm:min-h-12"
              />
            </div>
          )}

          <Button
            onClick={() => void handleSubmit()}
            disabled={!form.name.trim() || submitting || deleting || adjusting}
            variant="accent"
            className="w-full min-h-11 sm:min-h-12"
          >
            {submitting
              ? isEditing
                ? "Saving…"
                : "Creating…"
              : isEditing
                ? "Save changes"
                : "Create wallet"}
          </Button>

          {isEditing && wallet && onAdjustBalance && (
            <div className="space-y-3 border-t border-[var(--color-border)] pt-4">
              {!activeAdjust.open ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting || deleting || adjusting}
                  onClick={() =>
                    setAdjustState({
                      key: dialogKey,
                      open: true,
                      targetBalance: wallet.balance,
                      note: "",
                    })
                  }
                  className="min-h-11 w-full gap-2 text-xs sm:text-sm"
                >
                  <Scale className="h-4 w-4" />
                  Adjust balance
                </Button>
              ) : (
                <div
                  className="space-y-3 rounded-xl p-3"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium sm:text-sm">
                      Adjust balance
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAdjustState({ ...activeAdjust, open: false })
                      }
                      className="text-xs opacity-60 hover:opacity-100"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="wallet-target-balance" className="text-xs">
                      Actual balance ({form.currency})
                    </Label>
                    <Input
                      id="wallet-target-balance"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      value={activeAdjust.targetBalance}
                      onChange={(e) =>
                        setAdjustState({
                          ...activeAdjust,
                          targetBalance: e.target.value,
                        })
                      }
                      className="font-data min-h-10"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="wallet-adjust-note" className="text-xs">
                      Note (optional)
                    </Label>
                    <Input
                      id="wallet-adjust-note"
                      value={activeAdjust.note}
                      onChange={(e) =>
                        setAdjustState({
                          ...activeAdjust,
                          note: e.target.value,
                        })
                      }
                      placeholder="Balance adjustment"
                      className="min-h-10 text-xs sm:text-sm"
                    />
                  </div>

                  {(() => {
                    const parsed = parseFloat(activeAdjust.targetBalance);
                    const current = Number(wallet.balance);
                    const delta = Number.isNaN(parsed)
                      ? 0
                      : Math.round((parsed - current) * 100) / 100;

                    return (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="opacity-65">Adjustment entry</span>
                        <span
                          className="font-data font-medium tabular-nums"
                          style={{
                            color:
                              delta > 0
                                ? "var(--color-income)"
                                : delta < 0
                                  ? "var(--color-expense)"
                                  : undefined,
                          }}
                        >
                          {delta > 0 ? "+" : delta < 0 ? "−" : ""}
                          {formatMoney(Math.abs(delta), form.currency)}
                        </span>
                      </div>
                    );
                  })()}

                  <Button
                    type="button"
                    variant="accent"
                    disabled={
                      adjusting ||
                      activeAdjust.targetBalance.trim() === "" ||
                      Number.isNaN(parseFloat(activeAdjust.targetBalance)) ||
                      Math.round(
                        (parseFloat(activeAdjust.targetBalance) -
                          Number(wallet.balance)) *
                          100,
                      ) === 0
                    }
                    onClick={() => void handleApplyAdjustment()}
                    className="min-h-11 w-full text-xs sm:text-sm"
                  >
                    {adjusting ? "Applying…" : "Apply adjustment"}
                  </Button>
                </div>
              )}
            </div>
          )}

          {isEditing && onDelete && (
            <div className="space-y-2 border-t border-[var(--color-border)] pt-4">
              {confirmDelete ? (
                <div className="space-y-3">
                  <p className="text-center text-sm opacity-60">
                    Delete &ldquo;{wallet.name}&rdquo;? This can&apos;t be undone.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-11 flex-1 rounded-lg border text-sm opacity-70 transition-colors hover:opacity-100"
                      style={{ borderColor: "var(--color-border)" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                      className="min-h-11 flex-1 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-50"
                      style={{ background: "var(--color-expense)" }}
                    >
                      {deleting ? "Deleting…" : "Delete wallet"}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={submitting || deleting}
                  onClick={() => setConfirmDelete(true)}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border text-sm text-[var(--color-expense)] transition-colors hover:opacity-85"
                  style={{ borderColor: "color-mix(in srgb, var(--color-expense) 35%, transparent)" }}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete wallet
                </button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
