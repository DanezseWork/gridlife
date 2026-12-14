"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type {
  CheckinField,
  DailyCheckin,
  DailyCheckinResponse,
  FlexBudgetSummary,
} from "@/lib/api";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { cn } from "@/lib/utils";
import { showToast } from "@/store/toast";

const inputStyle = {
  background: "var(--color-surface-subtle)",
  border: "1px solid var(--color-border)",
};

const DISTANCE_UNITS = new Set([
  "km",
  "mi",
  "mile",
  "miles",
  "m",
  "yd",
  "yds",
]);

export function formatDurationSeconds(totalSeconds: number | null): string {
  if (totalSeconds === null || totalSeconds < 0) return "";
  if (totalSeconds === 0) return "0:00";
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function parseDurationToSeconds(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes(":")) {
    const parts = trimmed.split(":").map((part) => part.trim());
    if (parts.length < 2 || parts.length > 3) return "invalid";
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 0)) return "invalid";
    if (parts.length === 2) {
      const [m, s] = nums;
      if (s >= 60) return "invalid";
      return m * 60 + s;
    }
    const [h, m, s] = nums;
    if (m >= 60 || s >= 60) return "invalid";
    return h * 3600 + m * 60 + s;
  }

  const minutes = Number(trimmed);
  if (Number.isNaN(minutes) || minutes < 0) return "invalid";
  return Math.round(minutes * 60);
}

function normalizeDistanceUnitLabel(unit: string): string {
  const lower = unit.trim().toLowerCase();
  if (lower === "mile" || lower === "miles") return "mi";
  if (lower === "yds") return "yd";
  return unit.trim();
}

export function isDistanceUnit(unit: string | null | undefined): boolean {
  if (!unit) return false;
  return DISTANCE_UNITS.has(unit.trim().toLowerCase());
}

export function formatPacePerUnit(
  distance: number | null,
  seconds: number | null,
  unit: string,
): string | null {
  if (!distance || !seconds || distance <= 0 || seconds <= 0) return null;
  const paceSeconds = Math.round(seconds / distance);
  const mins = Math.floor(paceSeconds / 60);
  const secs = paceSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")} /${normalizeDistanceUnitLabel(unit)}`;
}

export function computeGroupPaceBadges(
  fields: CheckinField[],
  values: Record<string, unknown>,
): string[] {
  const byGroup = new Map<string, CheckinField[]>();
  for (const field of fields) {
    const g = field.group?.trim();
    if (!g) continue;
    const list = byGroup.get(g) ?? [];
    list.push(field);
    byGroup.set(g, list);
  }

  const badges: string[] = [];
  for (const [, groupFields] of byGroup) {
    const distField = groupFields.find(
      (f) =>
        (f.type === "decimal" || f.type === "integer") &&
        isDistanceUnit(f.unit),
    );
    const durField = groupFields.find((f) => f.type === "duration");
    if (!distField || !durField || !distField.unit) continue;

    const rawDist = values[distField.key];
    const rawDur = values[durField.key];
    const dist =
      typeof rawDist === "number"
        ? rawDist
        : typeof rawDist === "string" && rawDist.trim()
          ? Number(rawDist)
          : null;
    const dur =
      typeof rawDur === "number"
        ? rawDur
        : typeof rawDur === "string"
          ? (() => {
              const p = parseDurationToSeconds(rawDur);
              return typeof p === "number" ? p : null;
            })()
          : null;

    if (dist !== null && !Number.isNaN(dist) && dur !== null) {
      const formatted = formatPacePerUnit(dist, dur, distField.unit);
      if (formatted) badges.push(formatted);
    }
  }

  return badges;
}

export interface DailyCheckinCardProps {
  date: string;
  data: DailyCheckinResponse | null;
  fields: CheckinField[];
  floorDayLabel?: string;
  flexBudget?: FlexBudgetSummary | null;
  currency?: string;
  editable: boolean;
  onSave: (payload: {
    values: Record<string, unknown>;
    noSpend: boolean;
    floorDay: boolean;
    notes: string | null;
  }) => Promise<void>;
}

function formatCheckinFlexLine(
  flexBudget: FlexBudgetSummary | null | undefined,
  date: string,
  currency?: string,
): { text: string; isOver: boolean } | null {
  if (
    !flexBudget ||
    flexBudget.target === null ||
    flexBudget.left === null ||
    flexBudget.perDayLeft === null
  ) {
    return null;
  }
  if (date < flexBudget.window.start || date > flexBudget.window.end) {
    return null;
  }
  const cur = resolveCurrency(currency);
  if (flexBudget.left < 0) {
    return {
      text: `${formatMoney(Math.abs(flexBudget.left), cur)} over · ${formatMoney(0, cur)}/day`,
      isOver: true,
    };
  }
  return {
    text: `${formatMoney(flexBudget.left, cur)} left · ${formatMoney(flexBudget.perDayLeft, cur)}/day`,
    isOver: false,
  };
}

function checkinSignature(
  checkin: DailyCheckin | null,
  fields: CheckinField[],
): string {
  const fieldIds = fields.map((f) => `${f.id}:${f.archivedAt ?? ""}`).join(",");
  if (!checkin) return `empty:${fieldIds}`;
  return [
    checkin.id,
    JSON.stringify(checkin.values ?? {}),
    checkin.noSpend ? "1" : "0",
    checkin.floorDay ? "1" : "0",
    checkin.notes ?? "",
    fieldIds,
  ].join("|");
}

function initialDraftForField(
  field: CheckinField,
  values: Record<string, unknown>,
): string | number | boolean | null {
  const raw = values[field.key];
  if (raw === undefined || raw === null) {
    return field.type === "boolean"
      ? false
      : field.type === "rating"
        ? null
        : "";
  }
  if (field.type === "duration") {
    return typeof raw === "number" ? formatDurationSeconds(raw) : String(raw);
  }
  if (field.type === "boolean") {
    return Boolean(raw);
  }
  if (field.type === "rating") {
    return typeof raw === "number" ? raw : Number(raw) || null;
  }
  return String(raw);
}

function formatCompactFieldSummary(
  field: CheckinField,
  rawVal: unknown,
): string | null {
  if (rawVal === null || rawVal === undefined || rawVal === "") return null;
  const label = field.label.toLowerCase();
  if (field.type === "boolean") {
    return rawVal === true ? label : null;
  }
  if (field.type === "duration") {
    const secs = typeof rawVal === "number" ? rawVal : Number(rawVal);
    if (Number.isNaN(secs)) return null;
    return formatDurationSeconds(secs);
  }
  if (field.type === "rating") {
    return `${label} ${String(rawVal)}`;
  }
  if (field.unit) {
    return `${String(rawVal)} ${field.unit}`;
  }
  return `${label} ${String(rawVal)}`;
}

function formatReadOnlyFieldSummary(
  field: CheckinField,
  rawVal: unknown,
): string | null {
  if (rawVal === null || rawVal === undefined || rawVal === "") return null;
  if (field.type === "boolean") {
    return rawVal === true ? field.label : null;
  }
  if (field.type === "duration") {
    const secs = typeof rawVal === "number" ? rawVal : Number(rawVal);
    if (Number.isNaN(secs)) return null;
    return `${field.label}: ${formatDurationSeconds(secs)}`;
  }
  if (field.type === "rating") {
    const max = field.max ?? 5;
    return `${field.label}: ${String(rawVal)}/${max}`;
  }
  const unit = field.unit ? ` ${field.unit}` : "";
  return `${field.label}: ${String(rawVal)}${unit}`;
}

function EditableCheckinForm({
  date,
  checkin,
  activeFields,
  floorLabel,
  flexBudget,
  currency,
  serverSpendingLogged,
  completedStudySessions,
  onSave,
}: {
  date: string;
  checkin: DailyCheckin | null;
  activeFields: CheckinField[];
  floorLabel: string;
  flexBudget?: FlexBudgetSummary | null;
  currency?: string;
  serverSpendingLogged: boolean;
  completedStudySessions: string[];
  onSave: DailyCheckinCardProps["onSave"];
}) {
  const isSaved = checkin !== null;
  const [expanded, setExpanded] = useState(!isSaved);
  const storedValues = checkin?.values ?? {};
  const [drafts, setDrafts] = useState<
    Record<string, string | number | boolean | null>
  >(() => {
    const map: Record<string, string | number | boolean | null> = {};
    for (const f of activeFields) {
      map[f.key] = initialDraftForField(f, storedValues);
    }
    return map;
  });

  const [floorDay, setFloorDay] = useState(checkin?.floorDay ?? false);
  const [noSpend, setNoSpend] = useState(checkin?.noSpend ?? false);
  const [notes, setNotes] = useState(checkin?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const livePaceBadges = useMemo(() => {
    const previewValues: Record<string, unknown> = {};
    for (const f of activeFields) {
      previewValues[f.key] = drafts[f.key];
    }
    return computeGroupPaceBadges(activeFields, previewValues);
  }, [activeFields, drafts]);

  const spendingLogged = serverSpendingLogged || noSpend;
  const flexLine = spendingLogged
    ? formatCheckinFlexLine(flexBudget, date, currency)
    : null;

  const nonBooleanFields = activeFields.filter((f) => f.type !== "boolean");
  const booleanFields = activeFields.filter((f) => f.type === "boolean");

  const collapsedSummaryParts = useMemo(() => {
    const vals = checkin?.values ?? {};
    const parts: string[] = ["Check-in saved"];
    for (const f of activeFields) {
      const formatted = formatCompactFieldSummary(f, vals[f.key]);
      if (formatted) parts.push(formatted);
    }
    if (checkin?.floorDay) {
      parts.push(floorLabel.toLowerCase());
    }
    if (checkin?.noSpend) {
      parts.push("no spend");
    } else if (serverSpendingLogged) {
      parts.push("spend logged");
    }
    if (completedStudySessions.length > 0) {
      parts.push(`study: ${completedStudySessions[0]}`);
    }
    return parts;
  }, [
    checkin,
    activeFields,
    floorLabel,
    serverSpendingLogged,
    completedStudySessions,
  ]);

  if (isSaved && !expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        aria-expanded={false}
        className="app-card mb-4 flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-subtle)]"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
            style={{
              background:
                "color-mix(in srgb, var(--color-income) 16%, transparent)",
              color: "var(--color-income)",
            }}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
          <span className="min-w-0 text-xs leading-snug font-medium sm:text-sm">
            {collapsedSummaryParts.join(" · ")}
          </span>
        </div>
        <ChevronDown
          aria-hidden
          className="h-4 w-4 shrink-0 opacity-55"
        />
      </button>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const nextValues: Record<string, unknown> = { ...storedValues };

    for (const field of activeFields) {
      const raw = drafts[field.key];

      if (field.type === "boolean") {
        if (raw === true) {
          nextValues[field.key] = true;
        } else {
          delete nextValues[field.key];
        }
        continue;
      }

      if (field.type === "rating") {
        if (raw === null || raw === "" || raw === undefined) {
          delete nextValues[field.key];
        } else {
          const num = Number(raw);
          const min = field.min ?? 1;
          const max = field.max ?? 5;
          if (!Number.isInteger(num) || num < min || num > max) {
            setError(`${field.label} must be between ${min} and ${max}.`);
            return;
          }
          nextValues[field.key] = num;
        }
        continue;
      }

      const str =
        typeof raw === "string" ? raw.trim() : String(raw ?? "").trim();
      if (!str) {
        delete nextValues[field.key];
        continue;
      }

      if (field.type === "text") {
        nextValues[field.key] = str;
        continue;
      }

      if (field.type === "duration") {
        const parsed = parseDurationToSeconds(str);
        if (parsed === "invalid" || parsed === null) {
          setError(`${field.label} should be mm:ss (e.g. 27:30).`);
          return;
        }
        if (field.min !== null && parsed < field.min) {
          setError(`${field.label} must be at least ${field.min}s.`);
          return;
        }
        if (field.max !== null && parsed > field.max) {
          setError(`${field.label} must be at most ${field.max}s.`);
          return;
        }
        nextValues[field.key] = parsed;
        continue;
      }

      const num = Number(str);
      if (Number.isNaN(num)) {
        setError(`${field.label} must be a valid number.`);
        return;
      }
      if (field.type === "integer" && !Number.isInteger(num)) {
        setError(`${field.label} must be a whole number.`);
        return;
      }
      if (field.min !== null && num < field.min) {
        setError(`${field.label} must be at least ${field.min}.`);
        return;
      }
      if (field.max !== null && num > field.max) {
        setError(`${field.label} must be at most ${field.max}.`);
        return;
      }
      nextValues[field.key] = num;
    }

    setSaving(true);
    try {
      await onSave({
        values: nextValues,
        noSpend,
        floorDay,
        notes: notes.trim() || null,
      });
      setExpanded(false);
      showToast({ message: "Check-in saved", tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save check-in");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="app-card mb-4 space-y-3 rounded-2xl p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-semibold tracking-wide uppercase opacity-75 sm:text-sm">
            Daily check-in
          </h2>
          <span
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
            style={
              spendingLogged
                ? {
                    color: "var(--color-income)",
                    background:
                      "color-mix(in srgb, var(--color-income) 14%, transparent)",
                  }
                : {
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                    opacity: 0.75,
                  }
            }
          >
            {spendingLogged && <Check className="h-3 w-3" strokeWidth={2.5} />}
            {spendingLogged ? "Spend logged" : "Spend not logged"}
          </span>
          {flexLine && (
            <span
              className="font-data inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
                color: flexLine.isOver ? "var(--color-expense)" : undefined,
              }}
            >
              {flexLine.text}
            </span>
          )}
          {livePaceBadges.map((pace) => (
            <span
              key={pace}
              className="rounded-md px-2 py-0.5 font-data text-[11px] font-medium"
              style={{
                background: "var(--color-accent-surface)",
              }}
            >
              {pace}
            </span>
          ))}
          {completedStudySessions.length > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              Study: {completedStudySessions.join(", ")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isSaved && (
            <button
              type="button"
              aria-label="Collapse check-in"
              aria-expanded={true}
              onClick={() => setExpanded(false)}
              className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 transition-opacity hover:opacity-100"
            >
              <ChevronDown className="h-4 w-4 rotate-180" />
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="btn-accent min-h-11 rounded-xl px-4 text-xs font-semibold transition-transform active:scale-95 disabled:opacity-40 sm:text-sm"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {nonBooleanFields.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {nonBooleanFields.map((field) => {
            const val = drafts[field.key];
            const labelSuffix =
              field.type === "duration"
                ? " (mm:ss)"
                : field.unit
                  ? ` (${field.unit})`
                  : "";

            if (field.type === "rating") {
              const min = Math.round(field.min ?? 1);
              const max = Math.round(field.max ?? 5);
              const count = Math.max(1, Math.min(10, max - min + 1));
              const options = Array.from({ length: count }, (_, i) => min + i);
              return (
                <div key={field.id} className="col-span-2 space-y-1 sm:col-span-2">
                  <span className="block text-[11px] opacity-65">
                    {field.label}
                  </span>
                  <div className="flex min-h-11 gap-1.5">
                    {options.map((n) => {
                      const active = val === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setDrafts((prev) => ({
                              ...prev,
                              [field.key]: active ? null : n,
                            }))
                          }
                          className={cn(
                            "font-data min-h-11 flex-1 rounded-xl border text-xs font-medium transition-colors sm:text-sm",
                            active
                              ? "chip-active"
                              : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                          )}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const isNumeric =
              field.type === "integer" || field.type === "decimal";

            return (
              <label key={field.id} className="space-y-1">
                <span className="block text-[11px] opacity-65">
                  {field.label}
                  {labelSuffix}
                </span>
                <input
                  type={isNumeric ? "number" : "text"}
                  inputMode={
                    field.type === "integer"
                      ? "numeric"
                      : field.type === "decimal"
                        ? "decimal"
                        : undefined
                  }
                  step={
                    field.type === "integer"
                      ? "1"
                      : field.type === "decimal"
                        ? "any"
                        : undefined
                  }
                  min={isNumeric && field.min !== null ? field.min : undefined}
                  max={isNumeric && field.max !== null ? field.max : undefined}
                  placeholder={
                    field.placeholder ??
                    (field.type === "duration" ? "27:30" : undefined)
                  }
                  value={typeof val === "string" ? val : String(val ?? "")}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [field.key]: e.target.value,
                    }))
                  }
                  className={cn(
                    "min-h-11 w-full rounded-xl px-2.5 py-2 text-sm",
                    (isNumeric || field.type === "duration") && "font-data",
                  )}
                  style={inputStyle}
                />
              </label>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={floorDay}
            onClick={() => setFloorDay((v) => !v)}
            className={cn(
              "min-h-11 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
              floorDay
                ? "chip-active"
                : "border-[var(--color-border)] opacity-75 hover:opacity-100",
            )}
          >
            {floorLabel}
          </button>

          <button
            type="button"
            aria-pressed={noSpend}
            onClick={() => setNoSpend((v) => !v)}
            className={cn(
              "min-h-11 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
              noSpend
                ? "chip-active"
                : "border-[var(--color-border)] opacity-75 hover:opacity-100",
            )}
          >
            No spend
          </button>

          {booleanFields.map((field) => {
            const checked = Boolean(drafts[field.key]);
            return (
              <button
                key={field.id}
                type="button"
                aria-pressed={checked}
                onClick={() =>
                  setDrafts((prev) => ({
                    ...prev,
                    [field.key]: !checked,
                  }))
                }
                className={cn(
                  "min-h-11 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
                  checked
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                )}
              >
                {field.label}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          aria-label="Check-in notes"
          placeholder="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-xl px-3 py-2 text-sm"
          style={inputStyle}
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}
    </form>
  );
}

export function DailyCheckinCard({
  date,
  data,
  fields,
  floorDayLabel = "Rest day",
  flexBudget,
  currency,
  editable,
  onSave,
}: DailyCheckinCardProps) {
  const checkin = data?.checkin ?? null;
  const spendingLogged = data?.spendingLogged ?? false;
  const completedStudySessions = data?.completedStudySessions ?? [];
  const activeFields = useMemo(
    () => fields.filter((f) => !f.archivedAt),
    [fields],
  );
  const floorLabel = floorDayLabel.trim() || "Rest day";

  if (!editable) {
    if (!checkin && completedStudySessions.length === 0) return null;

    const values = checkin?.values ?? {};
    const knownKeys = new Set(fields.map((f) => f.key));
    const paceBadges = computeGroupPaceBadges(fields, values);
    const flexLine = spendingLogged
      ? formatCheckinFlexLine(flexBudget, date, currency)
      : null;

    const fieldItems = [
      ...fields.map((f) => formatReadOnlyFieldSummary(f, values[f.key])),
      ...Object.entries(values)
        .filter(([k]) => !knownKeys.has(k) && k !== "study_session")
        .map(([k, v]) => {
          const pretty = k.replace(/_/g, " ");
          if (typeof v === "boolean") return v ? pretty : null;
          if (v === null || v === undefined || v === "") return null;
          return `${pretty}: ${String(v)}`;
        }),
    ].filter((item): item is string => Boolean(item));

    const summaryItems = [
      ...fieldItems,
      ...paceBadges,
      completedStudySessions.length > 0
        ? `Study: ${completedStudySessions.join(", ")}`
        : null,
      checkin?.floorDay ? floorLabel : null,
      checkin?.noSpend ? "No spend" : spendingLogged ? "Spend logged" : null,
      flexLine ? flexLine.text : null,
    ].filter(Boolean);

    if (summaryItems.length === 0 && !checkin?.notes) return null;

    return (
      <section className="app-card mb-4 space-y-1.5 rounded-2xl p-3.5 sm:p-4">
        <h2 className="text-xs font-semibold tracking-wide uppercase opacity-65">
          Daily check-in
        </h2>
        {summaryItems.length > 0 && (
          <p className="text-xs opacity-80 sm:text-sm">
            {summaryItems.join(" · ")}
          </p>
        )}
        {checkin?.notes && (
          <p className="text-xs opacity-60">{checkin.notes}</p>
        )}
      </section>
    );
  }

  return (
    <EditableCheckinForm
      key={`${date}:${checkinSignature(checkin, activeFields)}`}
      date={date}
      checkin={checkin}
      activeFields={activeFields}
      floorLabel={floorLabel}
      flexBudget={flexBudget}
      currency={currency}
      serverSpendingLogged={spendingLogged}
      completedStudySessions={completedStudySessions}
      onSave={onSave}
    />
  );
}
