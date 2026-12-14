"use client";

import { createElement, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  EyeOff,
  GripVertical,
  Plus,
  X,
} from "lucide-react";
import {
  EditTaskDialog,
  type EditTaskForm,
} from "@/components/edit-task-dialog";
import { TaskMetaChips } from "@/components/task-meta-chips";
import type { Subtask, Task, TaskKind, TaskStatus } from "@/lib/api";
import { getOnAccentColor, getReadableItemColor } from "@/lib/color-utils";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

const fieldStyle = {
  background: "var(--color-surface-subtle)",
  border: "1px solid var(--color-border)",
};

interface TaskListItemProps {
  task: Task;
  canToggle: boolean;
  onToggle: (taskId: string) => void;
  onDelete?: (taskId: string) => void;
  onDrop?: (taskId: string) => void;
  onUntrack?: (taskId: string) => void;
  allowHabitUntrack?: boolean;
  onUpdate?: (
    taskId: string,
    data: {
      title: string;
      details?: string;
      status?: TaskStatus;
      kind?: TaskKind;
      area?: string | null;
      dropReason?: string;
    },
  ) => Promise<void>;
  onCreateSubtask?: (taskId: string, title: string) => Promise<void>;
  onToggleSubtask?: (taskId: string, subtaskId: string) => Promise<void>;
  onDeleteSubtask?: (taskId: string, subtaskId: string) => Promise<void>;
  onTransfer?: (taskId: string) => Promise<void>;
  transferring?: boolean;
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement>;
  isDragging?: boolean;
  readOnly?: boolean;
}

function SubtaskRow({
  subtask,
  accentColor,
  uncheckedBorderColor,
  checkTextColor,
  readOnly,
  onToggle,
  onDelete,
}: {
  subtask: Subtask;
  accentColor: string;
  uncheckedBorderColor: string;
  checkTextColor: string;
  readOnly?: boolean;
  onToggle?: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 py-0.5">
      {readOnly ? (
        <span
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center"
        >
          <span
            className="flex h-4 w-4 items-center justify-center rounded border"
            style={{
              borderColor: subtask.completed ? accentColor : uncheckedBorderColor,
              background: subtask.completed ? accentColor : "transparent",
              color: subtask.completed ? checkTextColor : accentColor,
            }}
          >
            {subtask.completed && <Check className="h-3 w-3" strokeWidth={3} />}
          </span>
        </span>
      ) : (
        <button
          type="button"
          aria-label={
            subtask.completed
              ? `Mark ${subtask.title} incomplete`
              : `Mark ${subtask.title} complete`
          }
          onClick={onToggle}
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg active:scale-95"
        >
          <span
            className="flex h-4 w-4 items-center justify-center rounded border"
            style={{
              borderColor: subtask.completed ? accentColor : uncheckedBorderColor,
              background: subtask.completed ? accentColor : "transparent",
              color: subtask.completed ? checkTextColor : accentColor,
            }}
          >
            {subtask.completed && <Check className="h-3 w-3" strokeWidth={3} />}
          </span>
        </button>
      )}

      <span
        className={cn(
          "min-w-0 flex-1 text-xs leading-snug sm:text-sm",
          subtask.completed && "line-through opacity-55",
        )}
      >
        {subtask.title}
      </span>

      {!readOnly && !subtask.completed && onDelete && (
        <button
          type="button"
          aria-label={`Delete subtask ${subtask.title}`}
          onClick={onDelete}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg opacity-45 transition-opacity hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function TaskListItem({
  task,
  canToggle,
  onToggle,
  onDelete,
  onDrop,
  onUntrack,
  allowHabitUntrack = false,
  onUpdate,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onTransfer,
  transferring = false,
  dragHandleProps,
  isDragging,
  readOnly = false,
}: TaskListItemProps) {
  const mode = useThemeStore((state) => state.mode);
  const habitColor = task.habit
    ? getReadableItemColor(task.habit.color, mode)
    : null;
  const accentColor = habitColor ?? "var(--color-accent)";
  const uncheckedBorderColor =
    habitColor ?? "color-mix(in srgb, var(--color-inverse) 35%, transparent)";
  const checkTextColor = habitColor
    ? getOnAccentColor(habitColor)
    : "var(--color-on-accent)";
  const habitCount = task.habit?.count ?? 0;
  const habitTarget = task.habit?.targetCount ?? 1;
  const isMultiTapHabit = Boolean(task.habit && habitTarget > 1);
  const habitRatio =
    habitTarget > 0 ? Math.min(habitCount / habitTarget, 1) : 0;
  const habitInProgress = Boolean(
    task.habit && !task.completed && habitCount > 0,
  );
  const canModifyTask = !readOnly && !task.habitId && !task.completed;
  const canUntrackHabit =
    !readOnly && Boolean(task.habitId) && allowHabitUntrack && Boolean(onUntrack);
  const canManageSubtasks =
    canModifyTask && onCreateSubtask && onToggleSubtask;
  const hasSubtasks = task.subtasks.length > 0;
  const completedSubtasks = task.subtasks.filter((s) => s.completed).length;
  const incompleteSubtasks = task.subtasks.length - completedSubtasks;

  const [subtasksOpen, setSubtasksOpen] = useState(false);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [submittingSubtask, setSubmittingSubtask] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  async function handleAddSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!subtaskTitle.trim() || !onCreateSubtask) return;

    setSubmittingSubtask(true);
    try {
      await onCreateSubtask(task.id, subtaskTitle.trim());
      setSubtaskTitle("");
      setAddingSubtask(false);
    } finally {
      setSubmittingSubtask(false);
    }
  }

  async function handleSaveTask(form: EditTaskForm) {
    if (!onUpdate) return;
    await onUpdate(task.id, {
      title: form.title,
      details: form.details,
      status: form.status,
      kind: form.kind,
      area: form.area,
      dropReason: form.dropReason,
    });
  }

  const isHabitRow = Boolean(task.habitId);
  const hasSecondaryChips =
    (!isHabitRow &&
      (task.status === "doing" ||
        task.kind !== "task" ||
        Boolean(task.area))) ||
    isMultiTapHabit ||
    Boolean(task.details);

  const titleNode = (
    <div className="flex flex-wrap items-center gap-1.5">
      {task.habit && habitColor && (
        <span
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
          style={{
            background: `color-mix(in srgb, ${habitColor} 14%, transparent)`,
            color: habitColor,
          }}
        >
          {createElement(getHabitIconComponent(task.habit.icon), {
            className: "h-3 w-3",
          })}
        </span>
      )}
      <span
        className={cn(
          "text-sm leading-snug break-words",
          isHabitRow ? "font-normal opacity-85" : "font-medium",
          task.completed && "line-through opacity-65",
        )}
      >
        {task.title}
      </span>
    </div>
  );

  return (
    <>
      <article
        className={cn(
          "px-2 py-1.5 transition-opacity sm:px-3",
          isHabitRow && "bg-[var(--color-surface-subtle)]/40",
          task.completed && "opacity-60",
          isDragging && "bg-[var(--color-surface)] shadow-lg",
        )}
      >
        <div className="flex items-start gap-1">
          {!task.completed && dragHandleProps && !readOnly && (
            <button
              type="button"
              aria-label={`Reorder ${task.title}`}
              className="flex h-11 w-7 shrink-0 cursor-grab items-center justify-center rounded-lg opacity-35 transition-opacity hover:opacity-75 active:cursor-grabbing"
              {...dragHandleProps}
            >
              <GripVertical className="h-4 w-4" />
            </button>
          )}

          {readOnly ? (
            <span
              aria-hidden
              className="flex h-11 w-10 shrink-0 items-center justify-center"
            >
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-md border-2",
                  task.habit && "relative overflow-hidden",
                )}
                style={{
                  borderColor: task.completed
                    ? accentColor
                    : uncheckedBorderColor,
                  background: task.completed ? accentColor : "transparent",
                  color: task.completed ? checkTextColor : accentColor,
                }}
              >
                {habitInProgress && (
                  <div
                    className="absolute inset-x-0 bottom-0"
                    style={{
                      height: `${habitRatio * 100}%`,
                      background: `color-mix(in srgb, ${accentColor} 35%, transparent)`,
                    }}
                  />
                )}
                {task.completed ? (
                  <Check className="relative h-3.5 w-3.5" strokeWidth={3} />
                ) : habitInProgress ? (
                  <span className="relative font-data text-[9px] font-semibold leading-none">
                    {habitCount}/{habitTarget}
                  </span>
                ) : isMultiTapHabit ? (
                  <span className="relative font-data text-[9px] font-semibold leading-none">
                    {habitTarget}×
                  </span>
                ) : null}
              </span>
            </span>
          ) : (
            <button
              type="button"
              aria-label={
                task.habit
                  ? task.completed
                    ? `Reset ${task.title} for today`
                    : habitInProgress
                      ? `Log progress for ${task.title} (${habitCount}/${habitTarget})`
                      : isMultiTapHabit
                        ? `Log progress for ${task.title} (${habitTarget} taps to complete)`
                        : `Log progress for ${task.title}`
                  : task.completed
                    ? `Mark ${task.title} incomplete`
                    : `Mark ${task.title} complete`
              }
              disabled={!canToggle}
              onClick={() => onToggle(task.id)}
              className={cn(
                "flex h-11 w-10 shrink-0 items-center justify-center rounded-xl transition-transform",
                canToggle && "active:scale-95",
                !canToggle && "cursor-default opacity-50",
              )}
              title={
                !canToggle && hasSubtasks && incompleteSubtasks > 0
                  ? "Complete all subtasks first"
                  : isMultiTapHabit && !task.completed && habitCount === 0
                    ? `${habitTarget} taps to complete`
                    : undefined
              }
            >
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-md border-2",
                  task.habit && "relative overflow-hidden",
                )}
                style={{
                  borderColor: task.completed
                    ? accentColor
                    : uncheckedBorderColor,
                  background: task.completed ? accentColor : "transparent",
                  color: task.completed ? checkTextColor : accentColor,
                }}
              >
                {habitInProgress && (
                  <div
                    className="absolute inset-x-0 bottom-0"
                    style={{
                      height: `${habitRatio * 100}%`,
                      background: `color-mix(in srgb, ${accentColor} 35%, transparent)`,
                    }}
                  />
                )}
                {task.completed ? (
                  <Check className="relative h-3.5 w-3.5" strokeWidth={3} />
                ) : habitInProgress ? (
                  <span className="relative font-data text-[9px] font-semibold leading-none">
                    {habitCount}/{habitTarget}
                  </span>
                ) : isMultiTapHabit ? (
                  <span className="relative font-data text-[9px] font-semibold leading-none">
                    {habitTarget}×
                  </span>
                ) : null}
              </span>
            </button>
          )}

          <div className="min-w-0 flex-1 py-2">
            {canModifyTask && onUpdate ? (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                aria-label={`Edit ${task.title}`}
                className="w-full text-left"
              >
                {titleNode}
              </button>
            ) : (
              titleNode
            )}

            {hasSecondaryChips && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {!isHabitRow && (
                  <TaskMetaChips
                    kind={task.kind}
                    area={task.area}
                    status={task.completed ? "done" : task.status}
                  />
                )}
                {isMultiTapHabit && (
                  <span
                    className="shrink-0 rounded-md px-1.5 py-0.5 font-data text-[10px] font-semibold"
                    style={{
                      background: `color-mix(in srgb, ${accentColor} 14%, transparent)`,
                      color: accentColor,
                    }}
                  >
                    {habitCount > 0
                      ? `${habitCount}/${habitTarget}`
                      : `${habitTarget}×`}
                  </span>
                )}
                {task.details && (
                  <span className="line-clamp-1 text-xs opacity-60">
                    {task.details}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center">
            {hasSubtasks && (
              <button
                type="button"
                aria-expanded={subtasksOpen}
                aria-label={`Toggle subtasks (${completedSubtasks} of ${task.subtasks.length} done)`}
                onClick={() => setSubtasksOpen((v) => !v)}
                className="font-data inline-flex min-h-11 items-center gap-1 rounded-xl px-2.5 text-xs font-medium opacity-75 transition-opacity hover:opacity-100"
              >
                <span
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  {completedSubtasks}/{task.subtasks.length}
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      "h-3 w-3 transition-transform",
                      subtasksOpen && "rotate-180",
                    )}
                  />
                </span>
              </button>
            )}

            {onTransfer && !task.habitId && !task.completed && (
              <button
                type="button"
                aria-label={`Move ${task.title} to today`}
                title="Move to today"
                disabled={transferring}
                onClick={() => onTransfer(task.id)}
                className="flex h-11 w-11 items-center justify-center rounded-xl opacity-65 transition-opacity hover:opacity-100 active:scale-95 disabled:opacity-30"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            )}

            {canUntrackHabit && (
              <button
                type="button"
                aria-label={`Remove ${task.title} from this day`}
                title="Remove from this day"
                onClick={() => onUntrack!(task.id)}
                className="flex h-11 w-11 items-center justify-center rounded-xl opacity-55 transition-opacity hover:opacity-100 active:scale-95"
              >
                <EyeOff className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {subtasksOpen && (hasSubtasks || addingSubtask) && (
          <div
            className="mt-1 ml-10 space-y-0.5 border-t pt-1.5 pb-1"
            style={{ borderColor: "var(--color-border)" }}
          >
            {task.subtasks.map((subtask) => (
              <SubtaskRow
                key={subtask.id}
                subtask={subtask}
                accentColor={accentColor}
                uncheckedBorderColor={uncheckedBorderColor}
                checkTextColor={checkTextColor}
                readOnly={readOnly}
                onToggle={
                  onToggleSubtask
                    ? () => onToggleSubtask(task.id, subtask.id)
                    : undefined
                }
                onDelete={
                  onDeleteSubtask && !subtask.completed
                    ? () => onDeleteSubtask(task.id, subtask.id)
                    : undefined
                }
              />
            ))}

            {addingSubtask && canManageSubtasks ? (
              <form onSubmit={handleAddSubtask} className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={subtaskTitle}
                  onChange={(e) => setSubtaskTitle(e.target.value)}
                  placeholder="Subtask title"
                  autoFocus
                  className="min-h-11 min-w-0 flex-1 rounded-xl px-2.5 py-1.5 text-sm"
                  style={fieldStyle}
                />
                <button
                  type="submit"
                  disabled={!subtaskTitle.trim() || submittingSubtask}
                  className="btn-accent min-h-11 rounded-xl px-3 text-xs font-medium disabled:opacity-40"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingSubtask(false);
                    setSubtaskTitle("");
                  }}
                  className="btn-accent-outline min-h-11 rounded-xl px-3 text-xs"
                >
                  Cancel
                </button>
              </form>
            ) : (
              canManageSubtasks && (
                <button
                  type="button"
                  onClick={() => setAddingSubtask(true)}
                  className="flex min-h-11 items-center gap-1 px-2 text-xs opacity-65 transition-opacity hover:opacity-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add subtask
                </button>
              )
            )}
          </div>
        )}
      </article>

      {onUpdate && (
        <EditTaskDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          initialTitle={task.title}
          initialDetails={task.details ?? ""}
          initialStatus={task.status}
          initialKind={task.kind}
          initialArea={task.area}
          subtasks={task.subtasks}
          onSave={handleSaveTask}
          onDrop={onDrop ? () => onDrop(task.id) : undefined}
          onDelete={onDelete ? () => onDelete(task.id) : undefined}
          onCreateSubtask={
            onCreateSubtask
              ? (title) => onCreateSubtask(task.id, title)
              : undefined
          }
          onToggleSubtask={
            onToggleSubtask
              ? (subtaskId) => onToggleSubtask(task.id, subtaskId)
              : undefined
          }
          onDeleteSubtask={
            onDeleteSubtask
              ? (subtaskId) => onDeleteSubtask(task.id, subtaskId)
              : undefined
          }
        />
      )}
    </>
  );
}
