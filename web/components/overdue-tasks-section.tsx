"use client";

import { useState } from "react";
import { AlertCircle, ArrowRight, Check, ChevronDown, X } from "lucide-react";
import type { Task } from "@/lib/api";
import { parseDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

function formatShortDueDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

interface OverdueTasksSectionProps {
  tasks: Task[];
  onDone: (task: Task) => void;
  onMoveToToday: (taskId: string) => Promise<void>;
  onMoveAllToToday: () => Promise<void>;
  onDrop: (task: Task) => void;
}

export function OverdueTasksSection({
  tasks,
  onDone,
  onMoveToToday,
  onMoveAllToToday,
  onDrop,
}: OverdueTasksSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [movingAll, setMovingAll] = useState(false);

  if (tasks.length === 0) {
    return null;
  }

  async function handleMoveOne(taskId: string) {
    setBusyId(taskId);
    try {
      await onMoveToToday(taskId);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMoveAll() {
    setMovingAll(true);
    try {
      await onMoveAllToToday();
    } finally {
      setMovingAll(false);
    }
  }

  return (
    <section
      className="app-card mb-4 overflow-hidden rounded-2xl"
      style={{
        borderColor:
          "color-mix(in srgb, var(--color-expense) 38%, var(--color-border))",
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
        >
          <AlertCircle
            aria-hidden
            className="h-4 w-4 shrink-0"
            style={{ color: "var(--color-expense)" }}
          />
          <span
            className="text-sm font-semibold"
            style={{ color: "var(--color-expense)" }}
          >
            {tasks.length} overdue
          </span>
          <ChevronDown
            aria-hidden
            className={cn(
              "h-4 w-4 shrink-0 opacity-60 transition-transform",
              expanded && "rotate-180",
            )}
          />
        </button>

        <button
          type="button"
          disabled={movingAll}
          onClick={() => void handleMoveAll()}
          className="btn-accent-outline min-h-11 shrink-0 rounded-xl px-3 text-xs font-medium transition-colors disabled:opacity-45"
        >
          {movingAll ? "Moving…" : "Move all to today"}
        </button>
      </div>

      {expanded && (
        <div
          className="divide-y divide-[var(--color-border)] border-t"
          style={{ borderColor: "var(--color-border)" }}
        >
          {tasks.map((task) => {
            const isBusy = busyId === task.id || movingAll;
            const metaParts = [
              `Overdue · ${formatShortDueDate(task.date)}`,
              task.area ? task.area.replace(/_/g, " ") : null,
              task.kind !== "task" ? task.kind : null,
            ].filter(Boolean);

            return (
              <div
                key={task.id}
                className="flex items-center gap-2 px-3.5 py-2 sm:px-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-snug break-words">
                    {task.title}
                  </p>
                  <p className="mt-0.5 text-xs opacity-65">
                    {metaParts.join(" · ")}
                  </p>
                </div>

                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={`Mark ${task.title} done`}
                    title="Done"
                    onClick={() => onDone(task)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl transition-transform hover:bg-[var(--color-surface-subtle)] active:scale-95 disabled:opacity-40"
                    style={{ color: "var(--color-income)" }}
                  >
                    <Check className="h-4 w-4" strokeWidth={2.5} />
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={`Move ${task.title} to today`}
                    title="Move to today"
                    onClick={() => void handleMoveOne(task.id)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl transition-transform hover:bg-[var(--color-surface-subtle)] active:scale-95 disabled:opacity-40"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={`Drop ${task.title}`}
                    title="Drop"
                    onClick={() => onDrop(task)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl opacity-75 transition-transform hover:bg-[var(--color-surface-subtle)] hover:opacity-100 active:scale-95 disabled:opacity-40"
                    style={{ color: "var(--color-expense)" }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
