"use client";

import { useEffect, useState } from "react";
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
  onSave: (form: EditTaskForm) => Promise<void>;
}

function EditTaskFormBody({
  initialTitle,
  initialDetails,
  initialStatus = "todo",
  initialKind = "task",
  initialArea = null,
  onSave,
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
  const [dropping, setDropping] = useState(false);
  const [dropReason, setDropReason] = useState("");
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
    if (dropping && !dropReason.trim()) return;

    setSubmitting(true);
    try {
      await onSave({
        title: title.trim(),
        details: details.trim(),
        status: dropping ? "dropped" : status,
        kind,
        area,
        dropReason: dropping ? dropReason.trim() : undefined,
      });
      onClose();
    } finally {
      setSubmitting(false);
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
                onClick={() => {
                  setDropping(false);
                  setStatus(option);
                }}
                className={cn(
                  "min-h-8 flex-1 rounded-lg border px-2 py-1 text-xs capitalize transition-colors",
                  !dropping && status === option
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-70 hover:opacity-100",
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
                  "min-h-8 flex-1 rounded-lg border px-1.5 py-1 text-xs capitalize transition-colors",
                  kind === option
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-70 hover:opacity-100",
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
                "min-h-8 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                area === null
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-70 hover:opacity-100",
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
                  "min-h-8 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                  area === item.slug
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-70 hover:opacity-100",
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
                  "min-h-8 rounded-lg border px-2.5 py-1 text-xs capitalize transition-colors",
                  area === initialArea
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-70 hover:opacity-100",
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
        />
      </div>

      <div
        className="space-y-2 border-t pt-3"
        style={{ borderColor: "var(--color-border)" }}
      >
        <button
          type="button"
          onClick={() => setDropping((v) => !v)}
          className={cn(
            "text-xs font-medium transition-opacity",
            dropping ? "opacity-100" : "opacity-55 hover:opacity-90",
          )}
          style={dropping ? { color: "var(--color-expense)" } : undefined}
        >
          {dropping ? "Cancel dropping task" : "Drop this task instead…"}
        </button>

        {dropping && (
          <Input
            value={dropReason}
            onChange={(e) => setDropReason(e.target.value)}
            placeholder="One-line reason for dropping (required)"
            required
          />
        )}
      </div>

      <button
        type="submit"
        disabled={
          !title.trim() || (dropping && !dropReason.trim()) || submitting
        }
        className="btn-accent w-full rounded-lg py-2.5 text-sm font-medium disabled:opacity-40"
      >
        {submitting ? "Saving…" : dropping ? "Drop task" : "Save changes"}
      </button>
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
  onSave,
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
            onSave={onSave}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
