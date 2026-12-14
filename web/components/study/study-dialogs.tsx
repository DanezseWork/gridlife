"use client";

import { useState } from "react";
import { Archive, Check, Download, Trash2 } from "lucide-react";
import { CollapsibleIconPicker } from "@/components/collapsible-icon-picker";
import { MarkdownContent } from "@/components/study/markdown-content";
import { ToggleSwitch } from "@/components/toggle-switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  STUDY_SESSION_KINDS,
  type Habit,
  type StudyDeckSummary,
  type StudyPhaseItem,
  type StudyPlanItem,
  type StudyPlanSchedule,
  type StudySessionItem,
  type StudySessionKind,
} from "@/lib/api";
import { getOnAccentColor, getReadableItemColor } from "@/lib/color-utils";
import { HABIT_COLORS } from "@/lib/habit-colors";
import {
  getHabitIconComponent,
  HABIT_ICON_IDS,
  isHabitIconId,
} from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

export function SessionKindBadge({ kind }: { kind: StudySessionKind | string }) {
  const styles: Record<string, { label: string; className: string }> = {
    build: {
      label: "Build",
      className: "border-emerald-500/35 text-emerald-500 bg-emerald-500/10",
    },
    rebuild: {
      label: "Rebuild",
      className: "border-sky-500/35 text-sky-500 bg-sky-500/10",
    },
    explain: {
      label: "Explain",
      className: "border-amber-500/35 text-amber-500 bg-amber-500/10",
    },
    checkpoint: {
      label: "Checkpoint",
      className: "border-purple-500/35 text-purple-500 bg-purple-500/10",
    },
  };
  const entry = styles[kind] ?? {
    label: kind,
    className: "border-[var(--color-border)] opacity-75",
  };
  return (
    <span
      className={cn(
        "font-data inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide",
        entry.className,
      )}
    >
      {entry.label}
    </span>
  );
}

export interface StudyPlanFormValues {
  title: string;
  goal: string;
  targetDate: string;
  color: string;
  icon: string;
  linkedHabitId: string;
  schedule: StudyPlanSchedule | null;
}

interface StudyPlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan?: StudyPlanItem | null;
  habits: Habit[];
  defaultColor: string;
  onSave: (values: StudyPlanFormValues) => Promise<void>;
  onArchive?: (planId: string) => Promise<void>;
  onExportPack?: (planId: string) => Promise<void>;
}

const WEEKDAY_LABELS = [
  { d: 0, label: "Sun" },
  { d: 1, label: "Mon" },
  { d: 2, label: "Tue" },
  { d: 3, label: "Wed" },
  { d: 4, label: "Thu" },
  { d: 5, label: "Fri" },
  { d: 6, label: "Sat" },
] as const;

function StudyPlanFormInner({
  plan,
  habits,
  defaultColor,
  onSave,
  onArchive,
  onExportPack,
  onClose,
}: {
  plan?: StudyPlanItem | null;
  habits: Habit[];
  defaultColor: string;
  onSave: (values: StudyPlanFormValues) => Promise<void>;
  onArchive?: (planId: string) => Promise<void>;
  onExportPack?: (planId: string) => Promise<void>;
  onClose: () => void;
}) {
  const mode = useThemeStore((s) => s.mode);
  const [title, setTitle] = useState(plan?.title ?? "");
  const [goal, setGoal] = useState(plan?.goal ?? "");
  const [targetDate, setTargetDate] = useState(plan?.targetDate ?? "");
  const [color, setColor] = useState(plan?.color ?? defaultColor);
  const [icon, setIcon] = useState<string>(
    plan?.icon && isHabitIconId(plan.icon) ? plan.icon : "graduation-cap",
  );
  const [linkedHabitId, setLinkedHabitId] = useState(plan?.linkedHabitId ?? "");
  const [scheduleDays, setScheduleDays] = useState<number[]>(
    plan?.schedule?.days ?? [],
  );
  const [scheduleTime, setScheduleTime] = useState(
    plan?.schedule?.time ?? "08:00",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const readableColor = getReadableItemColor(color, mode);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const schedule: StudyPlanSchedule | null =
        scheduleDays.length > 0
          ? {
              days: [...scheduleDays].sort((a, b) => a - b),
              ...(scheduleTime.trim() ? { time: scheduleTime.trim() } : {}),
            }
          : null;

      await onSave({
        title: title.trim(),
        goal: goal.trim(),
        targetDate: targetDate.trim(),
        color,
        icon,
        linkedHabitId,
        schedule,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save plan");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive() {
    if (!plan || !onArchive) return;
    setSaving(true);
    try {
      await onArchive(plan.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive plan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="plan-title">Plan title</Label>
        <Input
          id="plan-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Postgres & Query Tuning"
          autoFocus={!plan}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="plan-goal">Goal</Label>
        <Input
          id="plan-goal"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="What does finishing this plan unlock?"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="plan-target">Target date (optional)</Label>
          <Input
            id="plan-target"
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="font-data"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="plan-habit">Linked habit (optional)</Label>
          <select
            id="plan-habit"
            value={linkedHabitId}
            onChange={(e) => setLinkedHabitId(e.target.value)}
            className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
            style={{
              borderColor: "var(--color-border)",
              color: "var(--color-inverse)",
              background: "var(--color-surface)",
            }}
          >
            <option value="">None</option>
            {habits.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Optional study schedule */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Session schedule (optional)</Label>
          {scheduleDays.length > 0 && (
            <button
              type="button"
              onClick={() => setScheduleDays([])}
              className="text-[11px] opacity-60 hover:opacity-100"
            >
              Clear
            </button>
          )}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAY_LABELS.map((w) => {
            const active = scheduleDays.includes(w.d);
            return (
              <button
                key={w.d}
                type="button"
                onClick={() =>
                  setScheduleDays((prev) =>
                    prev.includes(w.d)
                      ? prev.filter((x) => x !== w.d)
                      : [...prev, w.d],
                  )
                }
                className={cn(
                  "min-h-8 rounded-lg border text-xs font-medium",
                  active
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-65",
                )}
              >
                {w.label}
              </button>
            );
          })}
        </div>
        {scheduleDays.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs opacity-65">Time</span>
            <Input
              type="time"
              value={scheduleTime}
              onChange={(e) => setScheduleTime(e.target.value)}
              className="font-data h-8 w-32"
            />
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label>Color</Label>
        <div className="grid grid-cols-9 gap-1.5">
          {HABIT_COLORS.slice(0, 18).map((hex) => {
            const selected = color.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Select color ${hex}`}
                onClick={() => setColor(hex)}
                className="flex aspect-square items-center justify-center rounded-lg transition-transform active:scale-95"
                style={{
                  background: hex,
                  color: getOnAccentColor(hex),
                  boxShadow: selected
                    ? "0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-inverse)"
                    : undefined,
                }}
              >
                {selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              </button>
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
        resetKey={plan?.id ?? "new"}
      />

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <div className="flex items-center gap-1.5">
          {plan && onArchive && (
            <button
              type="button"
              disabled={saving}
              onClick={handleArchive}
              className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-medium"
              style={{ color: "var(--color-expense)" }}
            >
              <Archive className="h-3.5 w-3.5" />
              Archive
            </button>
          )}
          {plan && onExportPack && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onExportPack(plan.id)}
              className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" />
              Export pack
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
          >
            {saving ? "Saving..." : plan ? "Save" : "Create plan"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function StudyPlanDialog({
  open,
  onOpenChange,
  plan,
  habits,
  defaultColor,
  onSave,
  onArchive,
  onExportPack,
}: StudyPlanDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{plan ? "Edit study plan" : "New study plan"}</DialogTitle>
        </DialogHeader>
        {open && (
          <StudyPlanFormInner
            key={plan?.id ?? "create-plan"}
            plan={plan}
            habits={habits}
            defaultColor={defaultColor}
            onSave={onSave}
            onArchive={onArchive}
            onExportPack={onExportPack}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface PhaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phase?: StudyPhaseItem | null;
  onSave: (data: { title: string; endsWithCheckpoint: boolean }) => Promise<void>;
  onDelete?: (phaseId: string) => Promise<void>;
}

function PhaseFormInner({
  phase,
  onSave,
  onDelete,
  onClose,
}: {
  phase?: StudyPhaseItem | null;
  onSave: (data: { title: string; endsWithCheckpoint: boolean }) => Promise<void>;
  onDelete?: (phaseId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(phase?.title ?? "");
  const [endsWithCheckpoint, setEndsWithCheckpoint] = useState(
    phase?.endsWithCheckpoint ?? true,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Phase title is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ title: title.trim(), endsWithCheckpoint });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save phase");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="phase-title">Phase title</Label>
        <Input
          id="phase-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Phase 1 · Indexing & Explain Plans"
          autoFocus={!phase}
          required
        />
      </div>

      <div
        className="flex items-center justify-between gap-3 rounded-xl p-3"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        <div>
          <p className="text-sm font-medium">Boss checkpoint at end</p>
          <p className="text-xs opacity-55">
            Requires manual pass (+100 XP) before unlocking next phase
          </p>
        </div>
        <ToggleSwitch
          checked={endsWithCheckpoint}
          onCheckedChange={setEndsWithCheckpoint}
          aria-label="Ends with checkpoint"
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-2">
        {phase && onDelete ? (
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onDelete(phase.id);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
            style={{ color: "var(--color-expense)" }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        ) : (
          <div />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
          >
            {saving ? "Saving..." : phase ? "Save" : "Add phase"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function StudyPhaseDialog({
  open,
  onOpenChange,
  phase,
  onSave,
  onDelete,
}: PhaseDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{phase ? "Edit phase" : "Add phase"}</DialogTitle>
        </DialogHeader>
        {open && (
          <PhaseFormInner
            key={phase?.id ?? "new-phase"}
            phase={phase}
            onSave={onSave}
            onDelete={onDelete}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface SessionFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session?: StudySessionItem | null;
  onSave: (data: {
    title: string;
    kind: StudySessionKind;
    details: string | null;
  }) => Promise<void>;
  onDelete?: (sessionId: string) => Promise<void>;
}

function SessionFormInner({
  session,
  onSave,
  onDelete,
  onClose,
}: {
  session?: StudySessionItem | null;
  onSave: (data: {
    title: string;
    kind: StudySessionKind;
    details: string | null;
  }) => Promise<void>;
  onDelete?: (sessionId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(session?.title ?? "");
  const [kind, setKind] = useState<StudySessionKind>(session?.kind ?? "build");
  const [details, setDetails] = useState(session?.details ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Session title is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: title.trim(),
        kind,
        details: details.trim() ? details.trim() : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save session");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="sess-title">Session title</Label>
        <Input
          id="sess-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Build a keyset-paginated query"
          autoFocus={!session}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label>Session kind</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STUDY_SESSION_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                "min-h-10 rounded-xl border px-3 py-1.5 text-xs font-medium capitalize transition-colors",
                kind === k ? "chip-active" : "btn-accent-outline opacity-70",
              )}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="sess-details">Details / prompt (Markdown optional)</Label>
        <textarea
          id="sess-details"
          rows={4}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="What specifically do you need to build, rebuild, or explain?"
          className="w-full rounded-xl border bg-transparent p-3 text-sm outline-none focus:ring-2"
          style={{ borderColor: "var(--color-border)" }}
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-2">
        {session && onDelete ? (
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onDelete(session.id);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
            style={{ color: "var(--color-expense)" }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
          >
            {saving ? "Saving..." : session ? "Save" : "Add session"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function StudySessionFormDialog({
  open,
  onOpenChange,
  session,
  onSave,
  onDelete,
}: SessionFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{session ? "Edit session" : "Add session"}</DialogTitle>
        </DialogHeader>
        {open && (
          <SessionFormInner
            key={session?.id ?? "new-session"}
            session={session}
            onSave={onSave}
            onDelete={onDelete}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export interface ActiveSessionTarget {
  id: string;
  title: string;
  kind: StudySessionKind;
  details: string | null;
  phaseTitle: string;
  planTitle: string;
  completedAt?: string | null;
  notes?: string | null;
  locked?: boolean;
}

interface SessionActionDialogProps {
  session: ActiveSessionTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete: (sessionId: string, notes: string | null) => Promise<void>;
  onEditRequest?: () => void;
}

function SessionActionInner({
  session,
  onComplete,
  onEditRequest,
  onClose,
}: {
  session: ActiveSessionTarget;
  onComplete: (sessionId: string, notes: string | null) => Promise<void>;
  onEditRequest?: () => void;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState(session.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCompleted = Boolean(session.completedAt);

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onComplete(session.id, notes.trim() ? notes.trim() : null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete session");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleComplete} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SessionKindBadge kind={session.kind} />
        <span className="text-xs opacity-55">
          {session.planTitle} · {session.phaseTitle}
        </span>
      </div>

      {session.details ? (
        <div
          className="rounded-xl p-3.5"
          style={{
            background: "var(--color-surface-subtle)",
            border: "1px solid var(--color-border)",
          }}
        >
          <MarkdownContent content={session.details} />
        </div>
      ) : (
        <p className="text-xs opacity-50">No extra prompt details for this session.</p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="complete-notes">
          {isCompleted ? "Session notes" : "Takeaways / notes (optional)"}
        </Label>
        <textarea
          id="complete-notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={session.locked}
          placeholder="What clicked? Any edge case to turn into a card?"
          className="w-full rounded-xl border bg-transparent p-3 text-sm outline-none focus:ring-2"
          style={{ borderColor: "var(--color-border)" }}
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        {onEditRequest ? (
          <button
            type="button"
            onClick={onEditRequest}
            className="btn-accent-outline min-h-10 rounded-xl px-3 text-xs"
          >
            Edit session
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
          >
            Close
          </button>
          {!session.locked && (
            <button
              type="submit"
              disabled={submitting}
              className="btn-accent inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium"
            >
              <Check className="h-4 w-4" strokeWidth={2.5} />
              {submitting
                ? "Saving..."
                : isCompleted
                  ? "Update notes"
                  : "Mark done (+20 XP)"}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

export function StudySessionActionDialog({
  session,
  open,
  onOpenChange,
  onComplete,
  onEditRequest,
}: SessionActionDialogProps) {
  return (
    <Dialog open={open && session !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="leading-snug">
            {session?.title ?? "Session"}
          </DialogTitle>
        </DialogHeader>
        {open && session && (
          <SessionActionInner
            key={session.id}
            session={session}
            onComplete={onComplete}
            onEditRequest={onEditRequest}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface DeckDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deck?: StudyDeckSummary | null;
  plans: StudyPlanItem[];
  habits?: Habit[];
  defaultPlanId?: string | null;
  onSave: (data: {
    title: string;
    planId: string | null;
    completionHabitId: string | null;
    newPerDay: number;
  }) => Promise<void>;
  onDelete?: (deckId: string) => Promise<void>;
}

function DeckFormInner({
  deck,
  plans,
  habits = [],
  defaultPlanId,
  onSave,
  onDelete,
  onClose,
}: {
  deck?: StudyDeckSummary | null;
  plans: StudyPlanItem[];
  habits?: Habit[];
  defaultPlanId?: string | null;
  onSave: (data: {
    title: string;
    planId: string | null;
    completionHabitId: string | null;
    newPerDay: number;
  }) => Promise<void>;
  onDelete?: (deckId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(deck?.title ?? "");
  const [planId, setPlanId] = useState(deck?.planId ?? defaultPlanId ?? "");
  const [completionHabitId, setCompletionHabitId] = useState(
    deck?.completionHabitId ?? "",
  );
  const [newPerDay, setNewPerDay] = useState(String(deck?.newPerDay ?? 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Deck title is required");
      return;
    }
    const parsedLimit = Math.max(0, Math.min(500, Number(newPerDay) || 0));
    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: title.trim(),
        planId: planId || null,
        completionHabitId: completionHabitId || null,
        newPerDay: parsedLimit,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save deck");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="deck-title">Deck title</Label>
        <Input
          id="deck-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Postgres Internals"
          autoFocus={!deck}
          required
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="deck-plan">Linked study plan (optional)</Label>
          <select
            id="deck-plan"
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
            style={{
              borderColor: "var(--color-border)",
              color: "var(--color-inverse)",
              background: "var(--color-surface)",
            }}
          >
            <option value="">Standalone deck</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="deck-new-limit">New cards / day</Label>
          <Input
            id="deck-new-limit"
            type="number"
            inputMode="numeric"
            min={0}
            max={500}
            value={newPerDay}
            onChange={(e) => setNewPerDay(e.target.value)}
            className="font-data"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="deck-completion-habit">
          Completion habit (marked done when daily queue is cleared)
        </Label>
        <select
          id="deck-completion-habit"
          value={completionHabitId}
          onChange={(e) => setCompletionHabitId(e.target.value)}
          className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
          style={{
            borderColor: "var(--color-border)",
            color: "var(--color-inverse)",
            background: "var(--color-surface)",
          }}
        >
          <option value="">None</option>
          {habits.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-2">
        {deck && onDelete ? (
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onDelete(deck.id);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
            style={{ color: "var(--color-expense)" }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete deck
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
          >
            {saving ? "Saving..." : deck ? "Save" : "Create deck"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function StudyDeckDialog({
  open,
  onOpenChange,
  deck,
  plans,
  habits,
  defaultPlanId,
  onSave,
  onDelete,
}: DeckDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{deck ? "Deck settings" : "New flashcard deck"}</DialogTitle>
        </DialogHeader>
        {open && (
          <DeckFormInner
            key={deck?.id ?? defaultPlanId ?? "new-deck"}
            deck={deck}
            plans={plans}
            habits={habits}
            defaultPlanId={defaultPlanId}
            onSave={onSave}
            onDelete={onDelete}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
