"use client";

import React, { useMemo, useState } from "react";
import { Upload } from "lucide-react";
import { SessionStructuredPreview } from "@/components/study/session-sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  api,
  type StudyMaterialKind,
  type StudySessionItem,
  type StudySessionMaterialRole,
} from "@/lib/api";
import { validateSessionContentClient } from "@/lib/study-content";
import { cn } from "@/lib/utils";

function extractJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fence ? fence[1].trim() : trimmed;
}

interface SessionContentImportDialogProps {
  session: StudySessionItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (updated: StudySessionItem) => Promise<void> | void;
}

function SessionContentImportInner({
  session,
  onClose,
  onImported,
}: {
  session: StudySessionItem;
  onClose: () => void;
  onImported: (updated: StudySessionItem) => Promise<void> | void;
}) {
  const [rawJson, setRawJson] = useState("");
  const [mode, setMode] = useState<"replace" | "merge">("replace");
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const parsedPreview = useMemo(() => {
    const cleaned = extractJsonFence(rawJson);
    if (!cleaned) return null;
    try {
      const obj = JSON.parse(cleaned) as Record<string, unknown>;
      const hasWrapper =
        typeof obj.content === "object" &&
        obj.content !== null &&
        !Array.isArray(obj.content);
      const rawContent = hasWrapper
        ? { ...(obj.content as Record<string, unknown>) }
        : { ...obj };
      const rawMaterials =
        hasWrapper && Array.isArray(obj.materials)
          ? (obj.materials as Array<Record<string, unknown>>)
          : undefined;

      let effectiveMinutes =
        typeof obj.minutes === "number"
          ? obj.minutes
          : typeof rawContent.minutes === "number"
            ? rawContent.minutes
            : session.minutes;

      if (typeof rawContent.minutes === "number") {
        effectiveMinutes = rawContent.minutes;
        delete rawContent.minutes;
      }

      const candidate =
        mode === "merge" && session.content
          ? { ...session.content, ...rawContent, v: 1 }
          : { v: 1, ...rawContent };

      const matCount = rawMaterials
        ? rawMaterials.length
        : (session.materials?.length ?? 0);

      const validation = validateSessionContentClient(candidate, {
        sessionMinutes: effectiveMinutes,
        materialsCount: matCount,
      });

      return {
        rawContent,
        rawMaterials,
        effectiveMinutes,
        validation,
      };
    } catch (err) {
      return {
        parseError:
          err instanceof Error ? err.message : "Invalid JSON syntax",
      };
    }
  }, [rawJson, mode, session]);

  async function handleSave() {
    if (
      !parsedPreview ||
      "parseError" in parsedPreview ||
      !parsedPreview.validation.valid
    ) {
      return;
    }
    setSaving(true);
    setServerError(null);
    try {
      const res = await api.importStudySessionContent(session.id, {
        content: parsedPreview.rawContent,
        materials: parsedPreview.rawMaterials,
        minutes: parsedPreview.effectiveMinutes,
        mode,
      });
      await onImported(res.session);
      onClose();
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Failed to import content",
      );
    } finally {
      setSaving(false);
    }
  }

  const previewMaterials =
    parsedPreview &&
    !("parseError" in parsedPreview) &&
    parsedPreview.rawMaterials
      ? parsedPreview.rawMaterials.map((m) => ({
          title: typeof m.title === "string" ? m.title : "Untitled",
          url: typeof m.url === "string" ? m.url : null,
          kind: (typeof m.kind === "string" ? m.kind : "docs") as StudyMaterialKind,
          role: (m.role === "optional" ? "optional" : "required") as StudySessionMaterialRole,
          scope: typeof m.scope === "string" ? m.scope : null,
          minutes: typeof m.minutes === "number" ? m.minutes : null,
        }))
      : (session.materials ?? []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs opacity-65">
          Paste either a <code className="font-data">content</code> v1 JSON
          object or <code className="font-data">{"{ content, materials }"}</code>{" "}
          from your AI prompt.
        </p>
        <div className="flex shrink-0 rounded-lg border border-[var(--color-border)] p-0.5 text-xs">
          {(["replace", "merge"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn(
                "rounded-md px-2.5 py-1 capitalize",
                mode === m ? "chip-active" : "opacity-65",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <textarea
        rows={8}
        value={rawJson}
        onChange={(e) => setRawJson(e.target.value)}
        placeholder='{"v": 1, "objectives": ["..."], "doneWhen": ["..."], "skills": ["..."], "steps": [...]}'
        className="font-data w-full rounded-xl border bg-transparent p-3 text-xs outline-none focus:ring-2"
        style={{ borderColor: "var(--color-border)" }}
      />

      {parsedPreview && "parseError" in parsedPreview && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          JSON error: {parsedPreview.parseError}
        </p>
      )}

      {parsedPreview &&
        !("parseError" in parsedPreview) &&
        !parsedPreview.validation.valid && (
          <div
            className="space-y-1 rounded-xl p-3 text-xs"
            style={{
              background: "color-mix(in srgb, var(--color-expense) 10%, transparent)",
              color: "var(--color-expense)",
            }}
          >
            <p className="font-semibold">Validation errors:</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {parsedPreview.validation.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}

      {parsedPreview &&
        !("parseError" in parsedPreview) &&
        parsedPreview.validation.valid && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider opacity-60">
              Preview
            </p>
            <div
              className="max-h-72 overflow-y-auto rounded-xl p-3.5"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <SessionStructuredPreview
                kind={session.kind}
                content={parsedPreview.validation.content}
                materials={previewMaterials}
                sessionMinutes={parsedPreview.effectiveMinutes}
              />
            </div>
          </div>
        )}

      {serverError && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {serverError}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={
            saving ||
            !parsedPreview ||
            "parseError" in parsedPreview ||
            !parsedPreview.validation.valid
          }
          onClick={() => void handleSave()}
          className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
        >
          {saving ? "Saving..." : mode === "merge" ? "Merge & save" : "Replace & save"}
        </button>
      </div>
    </div>
  );
}

export function SessionContentImportDialog({
  session,
  open,
  onOpenChange,
  onImported,
}: SessionContentImportDialogProps) {
  return (
    <Dialog open={open && session !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import session content</DialogTitle>
        </DialogHeader>
        {open && session && (
          <SessionContentImportInner
            key={session.id}
            session={session}
            onClose={() => onOpenChange(false)}
            onImported={onImported}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function StudyPlanPackImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => Promise<void>;
}) {
  const [rawText, setRawText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => {
    const cleaned = extractJsonFence(rawText);
    if (!cleaned) return null;
    try {
      const pack = JSON.parse(cleaned) as Record<string, unknown>;
      const plan = pack.plan as Record<string, unknown> | undefined;
      if (pack.version !== 1 || !plan || typeof plan.title !== "string") {
        return { error: "Pack must be version 1 with a plan.title" };
      }
      const phases = Array.isArray(pack.phases) ? pack.phases : [];
      const sessionsCount = phases.reduce((sum: number, p) => {
        if (typeof p === "object" && p !== null && Array.isArray((p as { sessions?: unknown[] }).sessions)) {
          return sum + (p as { sessions: unknown[] }).sessions.length;
        }
        return sum;
      }, 0);
      const materialsCount = Array.isArray(pack.materials) ? pack.materials.length : 0;
      const cardsCount = Array.isArray(pack.decks)
        ? pack.decks.reduce((sum: number, d) => {
            if (typeof d === "object" && d !== null && Array.isArray((d as { cards?: unknown[] }).cards)) {
              return sum + (d as { cards: unknown[] }).cards.length;
            }
            return sum;
          }, 0)
        : 0;
      return {
        pack,
        title: plan.title,
        phasesCount: phases.length,
        sessionsCount,
        materialsCount,
        cardsCount,
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Invalid JSON" };
    }
  }, [rawText]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText(text);
  }

  async function handleImport() {
    if (!summary || "error" in summary) return;
    setSaving(true);
    setError(null);
    try {
      await api.importStudyPlanPack(summary.pack);
      await onImported();
      setRawText("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import plan pack");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import study plan pack</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs opacity-65">
              Load a <code className="font-data">.json</code> plan pack (like{" "}
              <code className="font-data">examples/study-packs/sql-fundamentals.json</code>).
            </p>
            <label className="btn-accent-outline inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-medium">
              <Upload className="h-3.5 w-3.5" />
              Choose JSON
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            rows={8}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder='{"version": 1, "plan": {"title": "..."}, "phases": [...]}'
            className="font-data w-full rounded-xl border bg-transparent p-3 text-xs outline-none focus:ring-2"
            style={{ borderColor: "var(--color-border)" }}
          />

          {summary && "error" in summary && (
            <p className="text-xs" style={{ color: "var(--color-expense)" }}>
              {summary.error}
            </p>
          )}

          {summary && !("error" in summary) && (
            <div
              className="rounded-xl p-3 text-xs"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <p className="text-sm font-semibold">{summary.title}</p>
              <p className="font-data mt-1 opacity-70">
                {summary.phasesCount} phase{summary.phasesCount === 1 ? "" : "s"} ·{" "}
                {summary.sessionsCount} session{summary.sessionsCount === 1 ? "" : "s"} ·{" "}
                {summary.materialsCount} material{summary.materialsCount === 1 ? "" : "s"} ·{" "}
                {summary.cardsCount} card{summary.cardsCount === 1 ? "" : "s"}
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs" style={{ color: "var(--color-expense)" }}>
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !summary || "error" in summary}
              onClick={() => void handleImport()}
              className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
            >
              {saving ? "Importing..." : "Import plan pack"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
