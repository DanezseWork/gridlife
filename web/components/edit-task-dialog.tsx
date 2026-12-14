"use client";

import { useEffect, useState } from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  api,
  apiPaths,
  peekCached,
  TASK_KINDS,
  type Area,
  type Subtask,
  type TaskKind,
  type TaskStatus,
} from "@/lib/api";
import { cn } from "@/lib/utils";

export interface EditTaskForm {
  title: string;
  details: string;
  status: TaskStatus;
  kind: TaskKind;
  area: string | null;
  dropReason?: string;
}

interface EditTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTitle: string;
  initialDetails: string;
  initialStatus?: TaskStatus;
  initialKind?: TaskKind;
  initialArea?: string | null;
  subtasks?: Subtask[];
  onSave: (form: EditTaskForm) => Promise<void>;
  onDrop?: () => void;
  onDelete?: () => void;
  onCreateSubtask?: (title: string) => Promise<void>;
  onToggleSubtask?: (subtaskId: string) => Promise<void>;
  onDeleteSubtask?: (subtaskId: string) => Promise<void>;
}

function EditTaskFormBody({
  initialTitle,
  initialDetails,
  initialStatus = "todo",
  initialKind = "task",
  initialArea = null,
  subtasks = [],
  onSave,
  onDrop,
  onDelete,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onClose,
}: Omit<EditTaskDialogProps, "open" | "onOpenChange"> & {
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [details, setDetails] = useState(initialDetails);
  const [status, setStatus] = useState<"todo" | "doing">(
    initialStatus === "doing" ? "doing" : "todo",
  );
  const [kind, setKind] = useState<TaskKind>(initialKind);
  const [area, setArea] = useState<string | null>(initialArea);
  const [areas, setAreas] = useState<Area[]>(
    () => peekCached<Area[]>(apiPaths.areas) ?? [],
  );
  const [newSubtask, setNewSubtask] = useState("");
  const [addingSubtask, setAddingSubtask] = useState(false);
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    try {
      await onSave({
        title: title.trim(),
        details: details.trim(),
        status,
        kind,
        area,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddSubtask() {
    if (!newSubtask.trim() || !onCreateSubtask) return;
    setAddingSubtask(true);
    try {
      await onCreateSubtask(newSubtask.trim());
      setNewSubtask("");
    } finally {
      setAddingSubtask(false);
    }
  }

  const hasInitialArchived =
    initialArea && !areas.some((a) => a.slug === initialArea);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="edit-task-title">Title</Label>
        <Input
          id="edit-task-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What needs doing?"
          autoFocus
          className="min-h-11"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>Status</Label>
          <div className="flex gap-1.5">
            {(["todo", "doing"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setStatus(option)}
                className={cn(
                  "min-h-11 flex-1 rounded-xl border px-2 py-1 text-xs capitalize transition-colors",
                  status === option
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>Kind</Label>
          <div className="flex gap-1">
            {TASK_KINDS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setKind(option)}
                className={cn(
                  "min-h-11 flex-1 rounded-xl border px-1.5 py-1 text-xs capitalize transition-colors",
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
      </div>

      {(areas.length > 0 || hasInitialArchived) && (
        <div className="space-y-2">
          <Label>Area</Label>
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
            {hasInitialArchived && initialArea && (
              <button
                type="button"
                onClick={() => setArea(initialArea)}
                className={cn(
                  "min-h-11 rounded-xl border px-3 py-1 text-xs capitalize transition-colors",
                  area === initialArea
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-75 hover:opacity-100",
                )}
              >
                {initialArea.replace(/_/g, " ")} (archived)
              </button>
            )}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="edit-task-details">Details (optional)</Label>
        <Input
          id="edit-task-details"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Notes or context"
          className="min-h-11"
        />
      </div>

      {(onCreateSubtask || subtasks.length > 0) && (
        <div
          className="space-y-2 border-t pt-3"
          style={{ borderColor: "var(--color-border)" }}
        >
          <Label>Subtasks ({subtasks.filter((s) => s.completed).length}/{subtasks.length})</Label>
          {subtasks.length > 0 && (
            <ul className="space-y-1">
              {subtasks.map((sub) => (
                <li
                  key={sub.id}
                  className="flex items-center gap-2 rounded-xl px-2 py-1"
                  style={{ background: "var(--color-surface-subtle)" }}
                >
                  {onToggleSubtask && (
                    <button
                      type="button"
                      aria-label={
                        sub.completed
                          ? `Mark ${sub.title} incomplete`
                          : `Mark ${sub.title} complete`
                      }
                      onClick={() => void onToggleSubtask(sub.id)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center"
                    >
                      <span
                        className="flex h-5 w-5 items-center justify-center rounded border"
                        style={{
                          borderColor: sub.completed
                            ? "var(--color-accent)"
                            : "color-mix(in srgb, var(--color-inverse) 35%, transparent)",
                          background: sub.completed
                            ? "var(--color-accent)"
                            : "transparent",
                          color: "var(--color-on-accent)",
                        }}
                      >
                        {sub.completed && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                    </button>
                  )}
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-sm",
                      sub.completed && "line-through opacity-60",
                    )}
                  >
                    {sub.title}
                  </span>
                  {onDeleteSubtask && !sub.completed && (
                    <button
                      type="button"
                      aria-label={`Delete subtask ${sub.title}`}
                      onClick={() => void onDeleteSubtask(sub.id)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center opacity-55 hover:opacity-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {onCreateSubtask && (
            <div className="flex gap-2">
              <Input
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                placeholder="Add subtask…"
                className="min-h-11 flex-1"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddSubtask();
                  }
                }}
              />
              <button
                type="button"
                disabled={!newSubtask.trim() || addingSubtask}
                onClick={() => void handleAddSubtask()}
                aria-label="Add subtask"
                className="btn-accent-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      <button
        type="submit"
        disabled={!title.trim() || submitting}
        className="btn-accent min-h-11 w-full rounded-xl text-sm font-medium disabled:opacity-40"
      >
        {submitting ? "Saving…" : "Save changes"}
      </button>

      {(onDrop || onDelete) && (
        <div
          className="flex gap-2 border-t pt-3"
          style={{ borderColor: "var(--color-border)" }}
        >
          {onDrop && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                onClose();
                onDrop();
              }}
              className="btn-accent-outline min-h-11 flex-1 rounded-xl px-3 text-xs font-medium opacity-80 hover:opacity-100 sm:text-sm"
            >
              Drop task
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                onClose();
                onDelete();
              }}
              className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-opacity hover:opacity-85 sm:text-sm"
              style={{
                color: "var(--color-expense)",
                borderColor:
                  "color-mix(in srgb, var(--color-expense) 35%, transparent)",
              }}
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export function EditTaskDialog({
  open,
  onOpenChange,
  initialTitle,
  initialDetails,
  initialStatus,
  initialKind,
  initialArea,
  subtasks,
  onSave,
  onDrop,
  onDelete,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
}: EditTaskDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit task</DialogTitle>
        </DialogHeader>
        {open && (
          <EditTaskFormBody
            key={`${initialTitle}|${initialDetails}|${initialStatus ?? ""}|${initialKind ?? ""}|${initialArea ?? ""}`}
            initialTitle={initialTitle}
            initialDetails={initialDetails}
            initialStatus={initialStatus}
            initialKind={initialKind}
            initialArea={initialArea}
            subtasks={subtasks}
            onSave={onSave}
            onDrop={onDrop}
            onDelete={onDelete}
            onCreateSubtask={onCreateSubtask}
            onToggleSubtask={onToggleSubtask}
            onDeleteSubtask={onDeleteSubtask}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
