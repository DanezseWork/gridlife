"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import type { DailyCheckin, DailyCheckinResponse } from "@/lib/api";
import { cn } from "@/lib/utils";

const inputStyle = {
  background: "var(--color-surface-subtle)",
  border: "1px solid var(--color-border)",
};

export function formatRunSeconds(totalSeconds: number | null): string {
  if (totalSeconds === null || totalSeconds <= 0) return "";
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function parseRunTimeToSeconds(raw: string): number | null | "invalid" {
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

export function formatPaceMinPerKm(
  km: number | null,
  seconds: number | null,
): string | null {
  if (!km || !seconds || km <= 0 || seconds <= 0) return null;
  const paceSeconds = Math.round(seconds / km);
  const mins = Math.floor(paceSeconds / 60);
  const secs = paceSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

interface DailyCheckinCardProps {
  date: string;
  data: DailyCheckinResponse | null;
  editable: boolean;
  onSave: (payload: {
    bibleRecapDay: number | null;
    runKm: number | null;
    runSeconds: number | null;
    studySession: string | null;
    floorDay: boolean;
    phoneOut: boolean;
    notes: string | null;
  }) => Promise<void>;
}

function checkinSignature(checkin: DailyCheckin | null): string {
  if (!checkin) return "empty";
  return [
    checkin.id,
    checkin.bibleRecapDay ?? "",
    checkin.runKm ?? "",
    checkin.runSeconds ?? "",
    checkin.studySession ?? "",
    checkin.floorDay ? "1" : "0",
    checkin.phoneOut ? "1" : "0",
    checkin.notes ?? "",
  ].join("|");
}

function EditableCheckinForm({
  checkin,
  serverSpendingLogged,
  completedStudySessions,
  onSave,
}: {
  checkin: DailyCheckin | null;
  serverSpendingLogged: boolean;
  completedStudySessions: string[];
  onSave: DailyCheckinCardProps["onSave"];
}) {
  const [bibleDay, setBibleDay] = useState(
    checkin?.bibleRecapDay != null ? String(checkin.bibleRecapDay) : "",
  );
  const [studySession, setStudySession] = useState(
    checkin?.studySession ?? "",
  );
  const [runKm, setRunKm] = useState(checkin?.runKm ?? "");
  const [runTime, setRunTime] = useState(
    formatRunSeconds(checkin?.runSeconds ?? null),
  );
  const [floorDay, setFloorDay] = useState(checkin?.floorDay ?? false);
  const [phoneOut, setPhoneOut] = useState(checkin?.phoneOut ?? false);
  const [notes, setNotes] = useState(checkin?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedKm = runKm.trim() ? Number(runKm.trim()) : null;
  const parsedSeconds = parseRunTimeToSeconds(runTime);
  const livePace =
    parsedKm !== null &&
    !Number.isNaN(parsedKm) &&
    typeof parsedSeconds === "number"
      ? formatPaceMinPerKm(parsedKm, parsedSeconds)
      : null;

  const spendingLogged =
    serverSpendingLogged || /no spend/i.test(notes);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const bibleVal = bibleDay.trim() ? Number(bibleDay.trim()) : null;
    if (
      bibleVal !== null &&
      (!Number.isInteger(bibleVal) || bibleVal < 1 || bibleVal > 366)
    ) {
      setError("Bible Recap day must be between 1 and 366.");
      return;
    }

    if (parsedKm !== null && (Number.isNaN(parsedKm) || parsedKm < 0)) {
      setError("Run km must be 0 or greater.");
      return;
    }

    if (parsedSeconds === "invalid") {
      setError("Run time should be mm:ss (e.g. 27:30).");
      return;
    }

    setSaving(true);
    try {
      await onSave({
        bibleRecapDay: bibleVal,
        runKm: parsedKm,
        runSeconds: parsedSeconds,
        studySession: studySession.trim() || null,
        floorDay,
        phoneOut,
        notes: notes.trim() || null,
      });
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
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
        <div className="flex items-center gap-2">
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
                    opacity: 0.7,
                  }
            }
          >
            {spendingLogged && <Check className="h-3 w-3" strokeWidth={2.5} />}
            {spendingLogged ? "Spend logged" : "Spend not logged"}
          </span>
          {livePace && (
            <span
              className="rounded-md px-2 py-0.5 font-data text-[11px] font-medium"
              style={{
                background: "var(--color-accent-surface)",
              }}
            >
              {livePace}
            </span>
          )}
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

        <button
          type="submit"
          disabled={saving}
          className="btn-accent min-h-8 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-transform active:scale-95 disabled:opacity-40"
        >
          {saving ? "Saving…" : savedFlash ? "Saved" : "Save"}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="space-y-1">
          <span className="block text-[11px] opacity-55">Bible Recap day</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={366}
            placeholder="Day #"
            value={bibleDay}
            onChange={(e) => setBibleDay(e.target.value)}
            className="font-data min-h-9 w-full rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
            style={inputStyle}
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] opacity-55">Study session</span>
          <input
            type="text"
            placeholder="e.g. SQL 3"
            value={studySession}
            onChange={(e) => setStudySession(e.target.value)}
            className="min-h-9 w-full rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
            style={inputStyle}
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] opacity-55">Run (km)</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min={0}
            placeholder="0.0"
            value={runKm}
            onChange={(e) => setRunKm(e.target.value)}
            className="font-data min-h-9 w-full rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
            style={inputStyle}
          />
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] opacity-55">Run time (mm:ss)</span>
          <input
            type="text"
            placeholder="27:30"
            value={runTime}
            onChange={(e) => setRunTime(e.target.value)}
            className="font-data min-h-9 w-full rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
            style={inputStyle}
          />
        </label>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            aria-pressed={floorDay}
            onClick={() => setFloorDay((v) => !v)}
            className={cn(
              "min-h-9 flex-1 rounded-lg border px-3 py-1.5 text-xs transition-colors sm:flex-none",
              floorDay
                ? "chip-active"
                : "border-[var(--color-border)] opacity-70 hover:opacity-100",
            )}
          >
            Floor day
          </button>
          <button
            type="button"
            aria-pressed={phoneOut}
            onClick={() => setPhoneOut((v) => !v)}
            className={cn(
              "min-h-9 flex-1 rounded-lg border px-3 py-1.5 text-xs transition-colors sm:flex-none",
              phoneOut
                ? "chip-active"
                : "border-[var(--color-border)] opacity-70 hover:opacity-100",
            )}
          >
            Phone out
          </button>
        </div>

        <input
          type="text"
          aria-label="Check-in notes"
          placeholder='Notes (type "no spend" on zero-spend days)'
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="min-h-9 min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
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
  editable,
  onSave,
}: DailyCheckinCardProps) {
  const checkin = data?.checkin ?? null;
  const spendingLogged = data?.spendingLogged ?? false;
  const completedStudySessions = data?.completedStudySessions ?? [];

  if (!editable) {
    if (!checkin && completedStudySessions.length === 0) return null;

    const km = checkin?.runKm ? Number(checkin.runKm) : null;
    const pace = formatPaceMinPerKm(km, checkin?.runSeconds ?? null);
    const summaryItems = [
      checkin?.bibleRecapDay != null ? `Bible Day ${checkin.bibleRecapDay}` : null,
      completedStudySessions.length > 0
        ? `Study: ${completedStudySessions.join(", ")}`
        : null,
      checkin?.studySession ? `Study: ${checkin.studySession}` : null,
      km != null
        ? `Run: ${km} km${
            checkin?.runSeconds ? ` (${formatRunSeconds(checkin.runSeconds)})` : ""
          }${pace ? ` · ${pace}` : ""}`
        : null,
      checkin?.floorDay ? "Floor day" : null,
      checkin?.phoneOut ? "Phone out" : null,
      spendingLogged ? "Spend logged" : null,
    ].filter(Boolean);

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
      key={`${date}:${checkinSignature(checkin)}`}
      checkin={checkin}
      serverSpendingLogged={spendingLogged}
      completedStudySessions={completedStudySessions}
      onSave={onSave}
    />
  );
}
