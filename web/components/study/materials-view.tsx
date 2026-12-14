"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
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
  STUDY_MATERIAL_KINDS,
  type StudyMaterialItem,
  type StudyMaterialKind,
} from "@/lib/api";
import { extractUrlDomain } from "@/lib/study-content";
import { cn } from "@/lib/utils";

function MaterialFormDialog({
  open,
  onOpenChange,
  material,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  material: StudyMaterialItem | null;
  onSaved: () => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {material ? "Edit material" : "Add study material"}
          </DialogTitle>
        </DialogHeader>
        {open && (
          <MaterialFormInner
            key={material?.id ?? "new-material"}
            material={material}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function MaterialFormInner({
  material,
  onClose,
  onSaved,
}: {
  material: StudyMaterialItem | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(material?.title ?? "");
  const [url, setUrl] = useState(material?.url ?? "");
  const [kind, setKind] = useState<StudyMaterialKind>(material?.kind ?? "docs");
  const [source, setSource] = useState(material?.source ?? "");
  const [minutes, setMinutes] = useState(
    material?.minutes != null ? String(material.minutes) : "",
  );
  const [notes, setNotes] = useState(material?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title: title.trim(),
        url: url.trim() || null,
        kind,
        source: source.trim() || null,
        minutes: minutes.trim() ? Number(minutes.trim()) : null,
        notes: notes.trim() || null,
      };
      if (material) {
        await api.updateStudyMaterial(material.id, payload);
      } else {
        await api.createStudyMaterial(payload);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save material");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!material) return;
    setSaving(true);
    try {
      await api.deleteStudyMaterial(material.id);
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete material");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="space-y-1.5">
        <Label htmlFor="mat-title">Title</Label>
        <Input
          id="mat-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. PostgreSQL Docs — Joins Between Tables"
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mat-url">URL (optional)</Label>
        <Input
          id="mat-url"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          className="font-data"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="mat-kind">Kind</Label>
          <select
            id="mat-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as StudyMaterialKind)}
            className="h-9 w-full rounded-md border bg-transparent px-3 text-sm capitalize"
            style={{
              borderColor: "var(--color-border)",
              color: "var(--color-inverse)",
              background: "var(--color-surface)",
            }}
          >
            {STUDY_MATERIAL_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mat-min">Est. minutes (optional)</Label>
          <Input
            id="mat-min"
            type="number"
            min={1}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            placeholder="20"
            className="font-data"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mat-source">Source / author (optional)</Label>
        <Input
          id="mat-source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="e.g. PostgreSQL Global Development Group"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mat-notes">Notes (Markdown optional)</Label>
        <textarea
          id="mat-notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Key chapters or why this material is worth keeping..."
          className="w-full rounded-xl border bg-transparent p-2.5 text-sm outline-none focus:ring-2"
          style={{ borderColor: "var(--color-border)" }}
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-2">
        {material ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDelete()}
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
            {saving ? "Saving..." : material ? "Save" : "Add"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function MaterialsView({
  onBack,
  onOpenSession,
  onChanged,
}: {
  onBack: () => void;
  onOpenSession?: (sessionId: string) => void;
  onChanged?: () => void;
}) {
  const [materials, setMaterials] = useState<StudyMaterialItem[]>(
    () => peekCached<StudyMaterialItem[]>(apiPaths.studyMaterials) ?? [],
  );
  const [loading, setLoading] = useState(
    () => peekCached(apiPaths.studyMaterials) === undefined,
  );
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [showArchived, setShowArchived] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<StudyMaterialItem | null>(null);

  const load = useCallback(async () => {
    const data = await api.getStudyMaterials({
      includeArchived: showArchived,
    });
    setMaterials(data);
    setLoading(false);
  }, [showArchived]);

  useEffect(() => {
    let active = true;
    api
      .getStudyMaterials({ includeArchived: showArchived })
      .then((data) => {
        if (!active) return;
        setMaterials(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showArchived]);

  const filtered = materials.filter((m) => {
    if (kindFilter !== "all" && m.kind !== kindFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      m.title.toLowerCase().includes(q) ||
      (m.url?.toLowerCase().includes(q) ?? false) ||
      (m.source?.toLowerCase().includes(q) ?? false) ||
      (m.notes?.toLowerCase().includes(q) ?? false)
    );
  });

  async function handleToggleArchive(item: StudyMaterialItem) {
    await api.updateStudyMaterial(item.id, {
      archived: item.archivedAt === null,
    });
    await load();
    onChanged?.();
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Study
        </button>

        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
          className="btn-accent inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          Add material
        </button>
      </div>

      <HoloCard className="space-y-3">
        <div>
          <h1 className="text-lg font-bold sm:text-xl">Materials Library</h1>
          <p className="mt-0.5 text-xs opacity-60">
            Free docs, courses, articles, and exercises shared across your study
            sessions.
          </p>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 opacity-45" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, URL, source, or notes..."
            className="h-9 w-full rounded-xl border bg-transparent pl-9 pr-3 text-sm outline-none focus:ring-2"
            style={{ borderColor: "var(--color-border)" }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {["all", ...STUDY_MATERIAL_KINDS].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={cn(
                "rounded-lg border px-2.5 py-1 text-xs capitalize",
                kindFilter === k
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-65 hover:opacity-100",
              )}
            >
              {k}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={cn(
              "ml-auto rounded-lg border px-2.5 py-1 text-xs",
              showArchived
                ? "chip-active"
                : "border-[var(--color-border)] opacity-65",
            )}
          >
            {showArchived ? "Showing archived" : "Show archived"}
          </button>
        </div>
      </HoloCard>

      {loading ? (
        <div className="space-y-2.5">
          <ScanlineSkeleton className="h-24 rounded-2xl" />
          <ScanlineSkeleton className="h-24 rounded-2xl" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={
            materials.length === 0
              ? "No materials in your library yet"
              : "No materials match your filter"
          }
          actionLabel={materials.length === 0 ? "Add material" : undefined}
          onAction={
            materials.length === 0
              ? () => {
                  setEditing(null);
                  setDialogOpen(true);
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((mat) => {
            const domain = extractUrlDomain(mat.url);
            return (
              <HoloCard
                key={mat.id}
                className={cn(
                  "space-y-2.5 p-4",
                  mat.archivedAt && "opacity-60",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="font-data rounded px-1.5 py-0.5 text-[10px] uppercase"
                        style={{ background: "var(--color-surface-subtle)" }}
                      >
                        {mat.kind}
                      </span>
                      {domain && (
                        <span className="font-data text-xs opacity-55">
                          {domain}
                        </span>
                      )}
                      {mat.minutes != null && (
                        <span className="font-data text-xs opacity-55">
                          · {mat.minutes}m
                        </span>
                      )}
                      {mat.archivedAt && (
                        <span className="font-data rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[10px] uppercase">
                          Archived
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 text-sm font-semibold sm:text-base">
                      {mat.title}
                    </h2>
                    {mat.source && (
                      <p className="text-xs opacity-60">{mat.source}</p>
                    )}
                    {mat.notes && (
                      <p className="mt-1 text-xs opacity-70">{mat.notes}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {mat.url && (
                      <a
                        href={mat.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${mat.title}`}
                        className="btn-accent-outline flex h-8 w-8 items-center justify-center rounded-lg"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      aria-label={`Edit ${mat.title}`}
                      onClick={() => {
                        setEditing(mat);
                        setDialogOpen(true);
                      }}
                      className="btn-accent-outline flex h-8 w-8 items-center justify-center rounded-lg"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={
                        mat.archivedAt ? `Unarchive ${mat.title}` : `Archive ${mat.title}`
                      }
                      onClick={() => void handleToggleArchive(mat)}
                      className="btn-accent-outline flex h-8 w-8 items-center justify-center rounded-lg"
                    >
                      {mat.archivedAt ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {mat.usedInSessions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--color-border)] pt-2">
                    <span className="text-[11px] opacity-55">Used in:</span>
                    {mat.usedInSessions.map((u) => (
                      <button
                        key={`${u.sessionId}:${u.role}`}
                        type="button"
                        onClick={() => onOpenSession?.(u.sessionId)}
                        className="rounded-md border border-[var(--color-border)] px-2 py-0.5 text-[11px] hover:bg-[var(--color-surface-subtle)]"
                      >
                        {u.sessionTitle}
                        {u.scope ? ` (${u.scope})` : ""}
                      </button>
                    ))}
                  </div>
                )}
              </HoloCard>
            );
          })}
        </div>
      )}

      <MaterialFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        material={editing}
        onSaved={async () => {
          await load();
          onChanged?.();
        }}
      />
    </div>
  );
}
