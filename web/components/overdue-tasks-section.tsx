"use client";

import { useState } from "react";
import { ArrowRight, Check, X } from "lucide-react";
import { TaskMetaChips } from "@/components/task-meta-chips";
import type { Task } from "@/lib/api";
import { parseDateKey } from "@/lib/dates";

const inputStyle = {
  background: "var(--color-surface-subtle)",
  border: "1px solid var(--color-border)",
};

function formatShortDueDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

interface OverdueTasksSectionProps {
  tasks: Task[];
  onDone: (taskId: string) => Promise<void>;
  onMoveToToday: (taskId: string) => Promise<void>;
  onDrop: (taskId: string, reason: string) => Promise<void>;
}

export function OverdueTasksSection({
  tasks,
  onDone,
  onMoveToToday,
  onDrop,
}: OverdueTasksSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [droppingId, setDroppingId] = useState<string | null>(null);
  const [dropReason, setDropReason] = useState("");

  if (tasks.length === 0) {
    return null;
  }

  async function handleAction(taskId: string, fn: () => Promise<void>) {
    setBusyId(taskId);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitDrop(e: React.FormEvent, taskId: string) {
    e.preventDefault();
    const reason = dropReason.trim();
    if (!reason) return;
    await handleAction(taskId, async () => {
      await onDrop(taskId, reason);
      setDroppingId(null);
      setDropReason("");
    });
  }

  return (
    <section className="mb-5 space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <h2
          className="text-xs font-semibold tracking-wide uppercase sm:text-sm"
          style={{ color: "var(--color-expense)" }}
        >
          Overdue ({tasks.length})
        </h2>
      </div>

      <div className="space-y-2.5">
        {tasks.map((task) => {
          const isBusy = busyId === task.id;
          const isDropping = droppingId === task.id;

          return (
            <article
              key={task.id}
              className="app-card space-y-2.5 rounded-2xl p-3.5 sm:p-4"
              style={{
                borderColor:
                  "color-mix(in srgb, var(--color-expense) 35%, var(--color-border))",
              }}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded-md px-1.5 py-0.5 font-data text-[10px] font-medium sm:text-[11px]"
                      style={{
                        color: "var(--color-expense)",
                        background:
                          "color-mix(in srgb, var(--color-expense) 13%, transparent)",
                      }}
                    >
                      Due {formatShortDueDate(task.date)}
                    </span>
                    <TaskMetaChips
                      kind={task.kind}
                      area={task.area}
                      status={task.status}
                    />
                  </div>
                  <h3 className="text-sm font-medium sm:text-base">
                    {task.title}
                  </h3>
                  {task.details && (
                    <p className="text-xs opacity-55">{task.details}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void handleAction(task.id, () => onDone(task.id))
                    }
                    className="btn-accent inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium active:scale-95 disabled:opacity-40"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    Done
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void handleAction(task.id, () => onMoveToToday(task.id))
                    }
                    className="btn-accent-outline inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium active:scale-95 disabled:opacity-40"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Move to today
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (isDropping) {
                        setDroppingId(null);
                        setDropReason("");
                      } else {
                        setDroppingId(task.id);
                        setDropReason("");
                      }
                    }}
                    className="btn-accent-outline inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs opacity-75 hover:opacity-100 active:scale-95 disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" />
                    Drop
                  </button>
                </div>
              </div>

              {isDropping && (
                <form
                  onSubmit={(e) => void handleSubmitDrop(e, task.id)}
                  className="flex flex-col gap-2 border-t pt-2.5 sm:flex-row"
                  style={{ borderColor: "var(--color-border)" }}
                >
                  <input
                    type="text"
                    autoFocus
                    required
                    value={dropReason}
                    onChange={(e) => setDropReason(e.target.value)}
                    placeholder="One-line reason for dropping…"
                    className="min-h-9 min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
                    style={inputStyle}
                  />
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="submit"
                      disabled={!dropReason.trim() || isBusy}
                      className="btn-accent min-h-9 flex-1 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40 sm:flex-none"
                    >
                      Confirm drop
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDroppingId(null);
                        setDropReason("");
                      }}
                      className="btn-accent-outline min-h-9 rounded-lg px-2.5 py-1.5 text-xs opacity-70"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
