"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import {
  api,
  apiPaths,
  peekCached,
  TASK_KINDS,
  type Area,
  type AvailableHabit,
  type TaskKind,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

export interface NewTaskForm {
  title: string;
  details: string;
  kind: TaskKind;
  area: string | null;
}

type AddMode = "task" | "habit";

interface AddTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  areas?: Area[];
  onCreateTask: (form: NewTaskForm) => Promise<void>;
  onCreateHabit: (habitId: string) => Promise<void>;
}

function HabitOptionRow({
  habit,
  selected,
  onSelect,
}: {
  habit: AvailableHabit;
  selected: boolean;
  onSelect: () => void;
}) {
  const modeTheme = useThemeStore((state) => state.mode);
  const habitColor = getReadableItemColor(habit.color, modeTheme);
  const Icon = getHabitIconComponent(habit.icon);

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-transform active:scale-[0.99]"
        style={{
          background: selected
            ? `color-mix(in srgb, ${habitColor} 14%, var(--color-popover))`
            : "var(--color-surface-subtle)",
          border: selected
            ? `1px solid color-mix(in srgb, ${habitColor} 45%, transparent)`
            : "1px solid var(--color-border)",
        }}
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          style={{
            background: `color-mix(in srgb, ${habitColor} 16%, transparent)`,
            color: habitColor,
          }}
        >
          {/* eslint-disable-next-line react-hooks/static-components */}
          <Icon className="h-4 w-4" strokeWidth={2.5} />
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {habit.name}
          </span>
          <span className="block truncate text-xs opacity-50">
            {habit.scheduleSummary}
          </span>
        </span>

        {selected && (
          <Check
            className="h-4 w-4 shrink-0"
            style={{ color: habitColor }}
            strokeWidth={2.5}
          />
        )}
      </button>
    </li>
  );
}

function AddTaskDialogBody({
  date,
  initialAreas,
  onClose,
  onCreateTask,
  onCreateHabit,
}: {
  date: string;
  initialAreas?: Area[];
  onClose: () => void;
  onCreateTask: (form: NewTaskForm) => Promise<void>;
  onCreateHabit: (habitId: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<AddMode>("task");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [kind, setKind] = useState<TaskKind>("task");
  const [area, setArea] = useState<string | null>(null);
  const [areas, setAreas] = useState<Area[]>(
    () => initialAreas ?? peekCached<Area[]>(apiPaths.areas) ?? [],
  );
  const [habits, setHabits] = useState<AvailableHabit[]>([]);
  const [loadingHabits, setLoadingHabits] = useState(false);
  const [selectedHabitId, setSelectedHabitId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getAreas()
      .then((list) => {
        if (active) setAreas(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function handleSelectMode(nextMode: AddMode) {
    setMode(nextMode);
    if (nextMode === "habit") {
      setLoadingHabits(true);
      setSelectedHabitId(null);
      api
        .getAvailableHabits(date)
        .then((data) => setHabits(data))
        .finally(() => setLoadingHabits(false));
    }
  }

  async function handleSubmitTask(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    try {
      await onCreateTask({
        title: title.trim(),
        details: details.trim(),
        kind,
        area,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitHabit() {
    if (!selectedHabitId) return;

    setSubmitting(true);
    try {
      await onCreateHabit(selectedHabitId);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="grid grid-cols-2 gap-1 rounded-xl p-1"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        {(["task", "habit"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => handleSelectMode(option)}
            className={cn(
              "min-h-11 rounded-lg py-2 text-sm font-medium capitalize transition-colors",
              mode === option ? "btn-accent" : "opacity-65 hover:opacity-95",
            )}
          >
            {option}
          </button>
        ))}
      </div>

      {mode === "task" ? (
        <form onSubmit={handleSubmitTask} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="task-title">Title</Label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What needs doing?"
              autoFocus
              className="min-h-11"
            />
          </div>

          <div className="space-y-2">
            <Label>Kind</Label>
            <div className="flex flex-wrap gap-1.5">
              {TASK_KINDS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setKind(option)}
                  className={cn(
                    "min-h-11 flex-1 rounded-xl border px-2.5 py-1.5 text-xs capitalize transition-colors",
                    kind === option
                      ? "chip-active"
                      : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          {areas.length > 0 && (
            <div className="space-y-2">
              <Label>Area (optional)</Label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setArea(null)}
                  className={cn(
                    "min-h-11 rounded-xl border px-3 py-1 text-xs transition-colors",
                    area === null
                      ? "chip-active"
                      : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                  )}
                >
                  None
                </button>
                {areas.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setArea(item.slug)}
                    className={cn(
                      "min-h-11 rounded-xl border px-3 py-1 text-xs transition-colors",
                      area === item.slug
                        ? "chip-active"
                        : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                    )}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="task-details">Details (optional)</Label>
            <Input
              id="task-details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Notes or context"
              className="min-h-11"
            />
          </div>

          <button
            type="submit"
            disabled={!title.trim() || submitting}
            className="btn-accent min-h-11 w-full rounded-xl text-sm font-medium disabled:opacity-40"
          >
            {submitting ? "Adding…" : "Add task"}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          <p className="text-xs opacity-50">
            Only habits with tracking turned on that are not already on this
            day.
          </p>

          {loadingHabits ? (
            <div className="space-y-2">
              <ScanlineSkeleton className="h-14 rounded-xl" />
              <ScanlineSkeleton className="h-14 rounded-xl" />
            </div>
          ) : habits.length === 0 ? (
            <div
              className="rounded-xl px-4 py-6 text-center text-sm opacity-60"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              No habits available to add. Turn on tracking for a habit on the
              Habits page, or they may already be on this day.
            </div>
          ) : (
            <ul className="max-h-64 space-y-2 overflow-y-auto">
              {habits.map((habit) => (
                <HabitOptionRow
                  key={habit.id}
                  habit={habit}
                  selected={selectedHabitId === habit.id}
                  onSelect={() => setSelectedHabitId(habit.id)}
                />
              ))}
            </ul>
          )}

          <button
            type="button"
            disabled={!selectedHabitId || submitting || habits.length === 0}
            onClick={() => void handleSubmitHabit()}
            className="btn-accent min-h-11 w-full rounded-xl text-sm font-medium disabled:opacity-40"
          >
            {submitting ? "Adding…" : "Add habit"}
          </button>
        </div>
      )}
    </>
  );
}

export function AddTaskDialog({
  open,
  onOpenChange,
  date,
  areas,
  onCreateTask,
  onCreateHabit,
}: AddTaskDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add to day</DialogTitle>
        </DialogHeader>
        {open && (
          <AddTaskDialogBody
            key={date}
            date={date}
            initialAreas={areas}
            onClose={() => onOpenChange(false)}
            onCreateTask={onCreateTask}
            onCreateHabit={onCreateHabit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
