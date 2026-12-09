"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2 } from "lucide-react";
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
  api,
  STUDY_MATERIAL_KINDS,
  STUDY_SESSION_KINDS,
  STUDY_STEP_MODES,
  type StudyDeliverableType,
  type StudyMaterialItem,
  type StudyMaterialKind,
  type StudySessionCardSeed,
  type StudySessionContentV1,
  type StudySessionItem,
  type StudySessionKind,
  type StudySessionMaterialRole,
  type StudySessionRubricItem,
  type StudySessionStep,
  type StudySessionStepMode,
} from "@/lib/api";
import {
  buildClientKindTemplate,
  validateSessionContentClient,
} from "@/lib/study-content";
import { cn } from "@/lib/utils";

interface LinkedMaterialDraft {
  materialId: string;
  title: string;
  url: string | null;
  kind: StudyMaterialKind;
  role: StudySessionMaterialRole;
  scope: string;
}

interface SessionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: StudySessionItem | null;
  phaseId: string | null;
  phaseSkills?: string[];
  onSaved: (saved: StudySessionItem) => Promise<void> | void;
  onDeleted?: (sessionId: string) => Promise<void> | void;
}

function StringListEditor({
  label,
  items,
  onChange,
  placeholder,
  maxItems = 10,
}: {
  label: string;
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  maxItems?: number;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        {items.length < maxItems && (
          <button
            type="button"
            onClick={() => onChange([...items, ""])}
            className="text-xs font-medium opacity-75 hover:opacity-100"
          >
            + Add
          </button>
        )}
      </div>
      <div className="space-y-1.5">
        {items.map((val, idx) => (
          <div key={idx} className="flex items-center gap-1.5">
            <Input
              value={val}
              placeholder={placeholder}
              onChange={(e) => {
                const copy = [...items];
                copy[idx] = e.target.value;
                onChange(copy);
              }}
            />
            <button
              type="button"
              aria-label="Remove item"
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              className="btn-accent-outline flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function SessionEditorInner({
  session,
  phaseId,
  phaseSkills = [],
  onClose,
  onSaved,
  onDeleted,
}: {
  session: StudySessionItem | null;
  phaseId: string | null;
  phaseSkills?: string[];
  onClose: () => void;
  onSaved: (saved: StudySessionItem) => Promise<void> | void;
  onDeleted?: (sessionId: string) => Promise<void> | void;
}) {
  const initialTemplate = useMemo(
    () =>
      session?.content ??
      buildClientKindTemplate(session?.kind ?? "build", session?.minutes ?? 60, phaseSkills),
    [session, phaseSkills],
  );

  const [title, setTitle] = useState(session?.title ?? "");
  const [kind, setKind] = useState<StudySessionKind>(session?.kind ?? "build");
  const [minutes, setMinutes] = useState(session?.minutes ?? 60);
  const [details, setDetails] = useState(session?.details ?? "");
  const [structuredEnabled, setStructuredEnabled] = useState(
    session ? session.content !== null : true,
  );

  const [editorMode, setEditorMode] = useState<"form" | "json">("form");
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(initialTemplate, null, 2),
  );

  // Structured v1 state
  const [objectives, setObjectives] = useState<string[]>(
    initialTemplate.objectives.length > 0 ? initialTemplate.objectives : [""],
  );
  const [doneWhen, setDoneWhen] = useState<string[]>(
    initialTemplate.doneWhen.length > 0 ? initialTemplate.doneWhen : [""],
  );
  const [skillsText, setSkillsText] = useState(
    initialTemplate.skills.join(", "),
  );
  const [outOfScope, setOutOfScope] = useState<string[]>(
    initialTemplate.outOfScope ?? [],
  );

  const [warmupEnabled, setWarmupEnabled] = useState(
    Boolean(initialTemplate.warmup),
  );
  const [warmupMinutes, setWarmupMinutes] = useState(
    initialTemplate.warmup?.minutes ?? 5,
  );
  const [warmupPrompts, setWarmupPrompts] = useState<
    Array<{ q: string; a: string }>
  >(initialTemplate.warmup?.prompts ?? [{ q: "", a: "" }]);
  const [fromDeckEnabled, setFromDeckEnabled] = useState(
    Boolean(initialTemplate.warmup?.fromDeck),
  );
  const [fromDeckMax, setFromDeckMax] = useState(
    initialTemplate.warmup?.fromDeck?.max ?? 4,
  );
  const [fromDeckTagsText, setFromDeckTagsText] = useState(
    (initialTemplate.warmup?.fromDeck?.tags ?? []).join(", "),
  );

  const [primer, setPrimer] = useState(initialTemplate.primer ?? "");
  const [steps, setSteps] = useState<StudySessionStep[]>(
    initialTemplate.steps,
  );

  const [delivType, setDelivType] = useState<StudyDeliverableType>(
    initialTemplate.deliverable?.type ?? "text",
  );
  const [delivPrompt, setDelivPrompt] = useState(
    initialTemplate.deliverable?.prompt ?? "",
  );
  const [delivRequired, setDelivRequired] = useState(
    initialTemplate.deliverable?.required ?? true,
  );

  const [reference, setReference] = useState(initialTemplate.reference ?? "");
  const [rubric, setRubric] = useState<StudySessionRubricItem[]>(
    initialTemplate.rubric ?? [],
  );
  const [reflection, setReflection] = useState<string[]>(
    initialTemplate.reflection ?? [],
  );
  const [cardSeeds, setCardSeeds] = useState<StudySessionCardSeed[]>(
    initialTemplate.cardSeeds ?? [],
  );
  const [draft, setDraft] = useState(Boolean(initialTemplate.draft));

  // Session materials
  const [linkedMaterials, setLinkedMaterials] = useState<LinkedMaterialDraft[]>(
    () =>
      (session?.materials ?? []).map((m) => ({
        materialId: m.materialId,
        title: m.title,
        url: m.url,
        kind: m.kind,
        role: m.role,
        scope: m.scope ?? "",
      })),
  );
  const [libraryMaterials, setLibraryMaterials] = useState<StudyMaterialItem[]>(
    [],
  );
  const [selectedLibId, setSelectedLibId] = useState("");
  const [newMatOpen, setNewMatOpen] = useState(false);
  const [newMatTitle, setNewMatTitle] = useState("");
  const [newMatUrl, setNewMatUrl] = useState("");
  const [newMatKind, setNewMatKind] = useState<StudyMaterialKind>("docs");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getStudyMaterials()
      .then((list) => {
        if (active) setLibraryMaterials(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function applyContentObjectToForm(c: StudySessionContentV1) {
    setObjectives(c.objectives.length > 0 ? c.objectives : [""]);
    setDoneWhen(c.doneWhen.length > 0 ? c.doneWhen : [""]);
    setSkillsText(c.skills.join(", "));
    setOutOfScope(c.outOfScope ?? []);
    setWarmupEnabled(Boolean(c.warmup));
    setWarmupMinutes(c.warmup?.minutes ?? 5);
    setWarmupPrompts(c.warmup?.prompts ?? []);
    setFromDeckEnabled(Boolean(c.warmup?.fromDeck));
    setFromDeckMax(c.warmup?.fromDeck?.max ?? 4);
    setFromDeckTagsText((c.warmup?.fromDeck?.tags ?? []).join(", "));
    setPrimer(c.primer ?? "");
    setSteps(c.steps);
    setDelivType(c.deliverable?.type ?? "none");
    setDelivPrompt(c.deliverable?.prompt ?? "");
    setDelivRequired(c.deliverable?.required ?? false);
    setReference(c.reference ?? "");
    setRubric(c.rubric ?? []);
    setReflection(c.reflection ?? []);
    setCardSeeds(c.cardSeeds ?? []);
    setDraft(Boolean(c.draft));
    setJsonText(JSON.stringify(c, null, 2));
  }

  function buildFormContentCandidate(): Record<string, unknown> {
    const cleanList = (arr: string[]) =>
      arr.map((s) => s.trim()).filter(Boolean);
    const parsedSkills = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedDeckTags = fromDeckTagsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const out: Record<string, unknown> = {
      v: 1,
      objectives: cleanList(objectives),
      doneWhen: cleanList(doneWhen),
      skills: parsedSkills,
      steps: steps.map((st) => ({
        title: st.title.trim(),
        minutes: Number(st.minutes) || 1,
        mode: st.mode,
        body: st.body.trim(),
        ...(st.hint?.trim() ? { hint: st.hint.trim() } : {}),
        ...(st.materials && st.materials.length > 0
          ? {
              materials: st.materials.filter(
                (idx) => idx >= 0 && idx < linkedMaterials.length,
              ),
            }
          : {}),
      })),
      draft,
    };

    const cleanOut = cleanList(outOfScope);
    if (cleanOut.length > 0) out.outOfScope = cleanOut;

    if (warmupEnabled && kind !== "checkpoint") {
      out.warmup = {
        minutes: Number(warmupMinutes) || 0,
        prompts: warmupPrompts
          .filter((p) => p.q.trim() && p.a.trim())
          .map((p) => ({ q: p.q.trim(), a: p.a.trim() })),
        ...(fromDeckEnabled
          ? {
              fromDeck: {
                max: Number(fromDeckMax) || 4,
                ...(parsedDeckTags.length > 0 ? { tags: parsedDeckTags } : {}),
              },
            }
          : {}),
      };
    }

    if (primer.trim() && kind !== "checkpoint") {
      out.primer = primer.trim();
    }

    if (delivType !== "none" || delivPrompt.trim()) {
      out.deliverable = {
        type: delivType,
        prompt: delivPrompt.trim(),
        required: delivRequired,
      };
    }

    const cleanRubric = rubric
      .filter((r) => r.criterion.trim())
      .map((r) => ({
        criterion: r.criterion.trim(),
        ...(r.skill?.trim() ? { skill: r.skill.trim() } : {}),
      }));
    if (cleanRubric.length > 0) out.rubric = cleanRubric;

    const cleanRefl = cleanList(reflection);
    if (cleanRefl.length > 0) out.reflection = cleanRefl;

    if (reference.trim()) out.reference = reference.trim();

    const cleanSeeds = cardSeeds
      .filter((c) => c.front.trim() && c.back.trim())
      .map((c) => ({
        front: c.front.trim(),
        back: c.back.trim(),
        ...(c.tags && c.tags.length > 0 ? { tags: c.tags } : {}),
      }));
    if (cleanSeeds.length > 0) out.cardSeeds = cleanSeeds;

    return out;
  }

  const jsonValidation = useMemo(() => {
    if (!structuredEnabled || editorMode !== "json") return null;
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      return validateSessionContentClient(parsed, {
        sessionMinutes: minutes,
        materialsCount: linkedMaterials.length,
      });
    } catch (err) {
      return {
        valid: false as const,
        errors: [err instanceof Error ? err.message : "Invalid JSON"],
      };
    }
  }, [structuredEnabled, editorMode, jsonText, minutes, linkedMaterials.length]);

  const plannedTotalMinutes =
    (warmupEnabled && kind !== "checkpoint" ? Number(warmupMinutes) || 0 : 0) +
    steps.reduce((sum, st) => sum + (Number(st.minutes) || 0), 0);

  function handleSwitchMode(target: "form" | "json") {
    if (target === editorMode) return;
    if (target === "json") {
      setJsonText(JSON.stringify(buildFormContentCandidate(), null, 2));
      setEditorMode("json");
    } else {
      if (jsonValidation && jsonValidation.valid) {
        applyContentObjectToForm(jsonValidation.content);
        setEditorMode("form");
      } else {
        setError("Fix JSON errors before switching back to Form view.");
      }
    }
  }

  async function handleCreateInlineMaterial() {
    if (!newMatTitle.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.createStudyMaterial({
        title: newMatTitle.trim(),
        url: newMatUrl.trim() || null,
        kind: newMatKind,
      });
      setLibraryMaterials((prev) => [
        created,
        ...prev.filter((m) => m.id !== created.id),
      ]);
      if (!linkedMaterials.some((l) => l.materialId === created.id)) {
        setLinkedMaterials((prev) => [
          ...prev,
          {
            materialId: created.id,
            title: created.title,
            url: created.url,
            kind: created.kind,
            role: "required",
            scope: "",
          },
        ]);
      }
      setNewMatTitle("");
      setNewMatUrl("");
      setNewMatOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create material");
    } finally {
      setSaving(false);
    }
  }

  function handleLinkExistingMaterial() {
    const found = libraryMaterials.find((m) => m.id === selectedLibId);
    if (!found) return;
    if (!linkedMaterials.some((l) => l.materialId === found.id)) {
      setLinkedMaterials((prev) => [
        ...prev,
        {
          materialId: found.id,
          title: found.title,
          url: found.url,
          kind: found.kind,
          role: "required",
          scope: "",
        },
      ]);
    }
    setSelectedLibId("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Session title is required");
      return;
    }

    let finalContent: StudySessionContentV1 | null = null;
    if (structuredEnabled) {
      const rawCandidate =
        editorMode === "json"
          ? (() => {
              try {
                return JSON.parse(jsonText) as unknown;
              } catch {
                return null;
              }
            })()
          : buildFormContentCandidate();

      if (!rawCandidate) {
        setError("Invalid JSON syntax");
        return;
      }

      const check = validateSessionContentClient(rawCandidate, {
        sessionMinutes: minutes,
        materialsCount: linkedMaterials.length,
      });
      if (!check.valid) {
        setError(check.errors.join("; "));
        return;
      }
      finalContent = check.content;
    }

    const materialsPayload = linkedMaterials.map((m) => ({
      materialId: m.materialId,
      role: m.role,
      scope: m.scope.trim() || null,
    }));

    setSaving(true);
    setError(null);
    try {
      let saved: StudySessionItem;
      if (session) {
        saved = await api.updateStudySession(session.id, {
          title: title.trim(),
          kind,
          minutes,
          details: details.trim() || null,
          content: finalContent,
          materials: materialsPayload,
        });
      } else if (phaseId) {
        saved = await api.createStudySession(phaseId, {
          title: title.trim(),
          kind,
          minutes,
          details: details.trim() || null,
          content: finalContent,
          materials: materialsPayload,
        });
      } else {
        return;
      }
      await onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save session");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Core session metadata */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="se-title">Session title</Label>
          <Input
            id="se-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Build multi-table JOIN queries"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="se-minutes">Minutes</Label>
          <Input
            id="se-minutes"
            type="number"
            min={10}
            max={480}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value) || 60)}
            className="font-data"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>Kind</Label>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {STUDY_SESSION_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                "min-h-9 rounded-xl border px-3 py-1 text-xs font-medium capitalize",
                kind === k ? "chip-active" : "btn-accent-outline opacity-70",
              )}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="se-details">One-line summary (optional)</Label>
        <Input
          id="se-details"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Short description shown on compact cards"
        />
      </div>

      {/* Structure toggle & mode switcher */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <ToggleSwitch
            checked={structuredEnabled}
            onCheckedChange={setStructuredEnabled}
            aria-label="Enable structured session content"
          />
          <span className="text-xs font-medium">Structured v1 plan</span>
        </div>

        {structuredEnabled && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                applyContentObjectToForm(
                  buildClientKindTemplate(kind, minutes, phaseSkills),
                )
              }
              className="btn-accent-outline inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-[11px]"
            >
              <Sparkles className="h-3 w-3" />
              Reset to {kind} template
            </button>

            <div className="flex rounded-lg border border-[var(--color-border)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => handleSwitchMode("form")}
                className={cn(
                  "rounded-md px-2.5 py-1",
                  editorMode === "form" ? "chip-active" : "opacity-65",
                )}
              >
                Form
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("json")}
                className={cn(
                  "rounded-md px-2.5 py-1",
                  editorMode === "json" ? "chip-active" : "opacity-65",
                )}
              >
                Edit as JSON
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Linked Materials Picker */}
      {structuredEnabled && (
        <div
          className="space-y-2.5 rounded-xl p-3"
          style={{
            background: "var(--color-surface-subtle)",
            border: "1px solid var(--color-border)",
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider opacity-65">
              Session Materials ({linkedMaterials.length})
            </span>
            <button
              type="button"
              onClick={() => setNewMatOpen((v) => !v)}
              className="text-xs font-medium opacity-75 hover:opacity-100"
            >
              + New material
            </button>
          </div>

          {linkedMaterials.length > 0 && (
            <div className="space-y-1.5">
              {linkedMaterials.map((mat, idx) => (
                <div
                  key={mat.materialId}
                  className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--color-border)] p-2 text-xs"
                >
                  <span className="font-data opacity-50">#{idx}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {mat.title}
                  </span>
                  <select
                    value={mat.role}
                    onChange={(e) => {
                      const copy = [...linkedMaterials];
                      copy[idx] = {
                        ...mat,
                        role: e.target.value as StudySessionMaterialRole,
                      };
                      setLinkedMaterials(copy);
                    }}
                    className="h-7 rounded border bg-transparent px-1.5 text-[11px]"
                    style={{ borderColor: "var(--color-border)" }}
                  >
                    <option value="required">required</option>
                    <option value="optional">optional</option>
                  </select>
                  <input
                    type="text"
                    value={mat.scope}
                    onChange={(e) => {
                      const copy = [...linkedMaterials];
                      copy[idx] = { ...mat, scope: e.target.value };
                      setLinkedMaterials(copy);
                    }}
                    placeholder="Scope (e.g. Ch 1-3)"
                    className="h-7 w-28 rounded border bg-transparent px-2 text-[11px]"
                    style={{ borderColor: "var(--color-border)" }}
                  />
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      const copy = [...linkedMaterials];
                      [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                      setLinkedMaterials(copy);
                    }}
                    className="btn-accent-outline flex h-7 w-7 items-center justify-center rounded"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === linkedMaterials.length - 1}
                    onClick={() => {
                      const copy = [...linkedMaterials];
                      [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                      setLinkedMaterials(copy);
                    }}
                    className="btn-accent-outline flex h-7 w-7 items-center justify-center rounded"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLinkedMaterials(
                        linkedMaterials.filter((_, i) => i !== idx),
                      )
                    }
                    className="btn-accent-outline flex h-7 w-7 items-center justify-center rounded"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <select
              value={selectedLibId}
              onChange={(e) => setSelectedLibId(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border bg-transparent px-2.5 text-xs"
              style={{
                borderColor: "var(--color-border)",
                background: "var(--color-surface)",
              }}
            >
              <option value="">Pick from materials library...</option>
              {libraryMaterials
                .filter((m) => !linkedMaterials.some((l) => l.materialId === m.id))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    [{m.kind}] {m.title}
                  </option>
                ))}
            </select>
            <button
              type="button"
              disabled={!selectedLibId}
              onClick={handleLinkExistingMaterial}
              className="btn-accent-outline min-h-9 rounded-lg px-3 text-xs font-medium"
            >
              Link
            </button>
          </div>

          {newMatOpen && (
            <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Input
                  value={newMatTitle}
                  onChange={(e) => setNewMatTitle(e.target.value)}
                  placeholder="Material title"
                  className="sm:col-span-2"
                />
                <select
                  value={newMatKind}
                  onChange={(e) =>
                    setNewMatKind(e.target.value as StudyMaterialKind)
                  }
                  className="h-9 rounded-md border bg-transparent px-2 text-xs"
                  style={{
                    borderColor: "var(--color-border)",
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
              <div className="flex items-center gap-2">
                <Input
                  value={newMatUrl}
                  onChange={(e) => setNewMatUrl(e.target.value)}
                  placeholder="https://... (optional)"
                  className="font-data flex-1"
                />
                <button
                  type="button"
                  disabled={saving || !newMatTitle.trim()}
                  onClick={() => void handleCreateInlineMaterial()}
                  className="btn-accent min-h-9 rounded-lg px-3 text-xs font-medium"
                >
                  Create &amp; link
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* JSON MODE */}
      {structuredEnabled && editorMode === "json" && (
        <div className="space-y-2">
          <textarea
            rows={16}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            className="font-data w-full rounded-xl border bg-transparent p-3 text-xs leading-relaxed outline-none focus:ring-2"
            style={{ borderColor: "var(--color-border)" }}
          />
          {jsonValidation && !jsonValidation.valid && (
            <div
              className="rounded-xl p-3 text-xs"
              style={{
                background:
                  "color-mix(in srgb, var(--color-expense) 10%, transparent)",
                color: "var(--color-expense)",
              }}
            >
              <p className="font-semibold">Validation errors:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {jsonValidation.errors.map((errStr, idx) => (
                  <li key={idx}>{errStr}</li>
                ))}
              </ul>
            </div>
          )}
          {jsonValidation && jsonValidation.valid && (
            <p
              className="font-data text-xs"
              style={{ color: "var(--color-income)" }}
            >
              Valid content v1 JSON
            </p>
          )}
        </div>
      )}

      {/* FORM MODE */}
      {structuredEnabled && editorMode === "form" && (
        <div className="space-y-4">
          <StringListEditor
            label="Objectives — You'll be able to (1–5)"
            items={objectives}
            onChange={setObjectives}
            placeholder="Write a multi-table LEFT JOIN query..."
            maxItems={5}
          />

          <StringListEditor
            label="Done when (1–5)"
            items={doneWhen}
            onChange={setDoneWhen}
            placeholder="Query handles unmatched rows cleanly..."
            maxItems={5}
          />

          <div className="space-y-1.5">
            <Label htmlFor="se-skills">Skills (comma-separated keys)</Label>
            <Input
              id="se-skills"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="sql.joins, sql.null-filtering"
              className="font-data"
            />
          </div>

          <StringListEditor
            label="Out of scope (optional)"
            items={outOfScope}
            onChange={setOutOfScope}
            placeholder="Lateral joins (covered in Phase 2)"
            maxItems={10}
          />

          {/* Warm-up */}
          {kind !== "checkpoint" && (
            <div
              className="space-y-3 rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Warm-up</span>
                <ToggleSwitch
                  checked={warmupEnabled}
                  onCheckedChange={setWarmupEnabled}
                  aria-label="Enable warm-up"
                />
              </div>

              {warmupEnabled && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="se-wm-min" className="text-xs">
                      Warm-up minutes
                    </Label>
                    <Input
                      id="se-wm-min"
                      type="number"
                      min={0}
                      max={60}
                      value={warmupMinutes}
                      onChange={(e) =>
                        setWarmupMinutes(Number(e.target.value) || 0)
                      }
                      className="font-data h-8 w-20"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs opacity-70">Recall prompts</span>
                      <button
                        type="button"
                        onClick={() =>
                          setWarmupPrompts([
                            ...warmupPrompts,
                            { q: "", a: "" },
                          ])
                        }
                        className="text-xs font-medium"
                      >
                        + Prompt
                      </button>
                    </div>
                    {warmupPrompts.map((p, idx) => (
                      <div
                        key={idx}
                        className="space-y-1.5 rounded-lg border border-[var(--color-border)] p-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={p.q}
                            onChange={(e) => {
                              const copy = [...warmupPrompts];
                              copy[idx] = { ...p, q: e.target.value };
                              setWarmupPrompts(copy);
                            }}
                            placeholder="Question (from earlier session)"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setWarmupPrompts(
                                warmupPrompts.filter((_, i) => i !== idx),
                              )
                            }
                            className="btn-accent-outline flex h-8 w-8 shrink-0 items-center justify-center rounded"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <Input
                          value={p.a}
                          onChange={(e) => {
                            const copy = [...warmupPrompts];
                            copy[idx] = { ...p, a: e.target.value };
                            setWarmupPrompts(copy);
                          }}
                          placeholder="Expected recall answer"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <ToggleSwitch
                      checked={fromDeckEnabled}
                      onCheckedChange={setFromDeckEnabled}
                      aria-label="Include due cards from plan deck"
                    />
                    <span className="text-xs">Interleave plan deck cards</span>
                    {fromDeckEnabled && (
                      <>
                        <Input
                          type="number"
                          min={1}
                          max={50}
                          value={fromDeckMax}
                          onChange={(e) =>
                            setFromDeckMax(Number(e.target.value) || 4)
                          }
                          className="font-data h-8 w-16"
                        />
                        <Input
                          value={fromDeckTagsText}
                          onChange={(e) => setFromDeckTagsText(e.target.value)}
                          placeholder="Optional filter tags"
                          className="font-data h-8 flex-1"
                        />
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Primer */}
          {kind !== "checkpoint" && (
            <div className="space-y-1.5">
              <Label htmlFor="se-primer">Primer &amp; worked example (Markdown)</Label>
              <textarea
                id="se-primer"
                rows={3}
                value={primer}
                onChange={(e) => setPrimer(e.target.value)}
                placeholder="Short concept explanation + 1 worked example..."
                className="w-full rounded-xl border bg-transparent p-2.5 text-xs outline-none focus:ring-2 sm:text-sm"
                style={{ borderColor: "var(--color-border)" }}
              />
            </div>
          )}

          {/* Steps */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>
                Steps ({steps.length}/8) ·{" "}
                <span
                  className="font-data"
                  style={{
                    color:
                      plannedTotalMinutes > minutes + 5
                        ? "var(--color-expense)"
                        : undefined,
                  }}
                >
                  {plannedTotalMinutes}m / {minutes}m
                </span>
              </Label>
              {steps.length < 8 && (
                <button
                  type="button"
                  onClick={() =>
                    setSteps([
                      ...steps,
                      {
                        title: "",
                        minutes: 10,
                        mode: "do",
                        body: "",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add step
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {steps.map((st, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-xl border border-[var(--color-border)] p-3"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-data text-xs opacity-55">
                      #{idx + 1}
                    </span>
                    <Input
                      value={st.title}
                      onChange={(e) => {
                        const copy = [...steps];
                        copy[idx] = { ...st, title: e.target.value };
                        setSteps(copy);
                      }}
                      placeholder="Step title"
                      className="min-w-36 flex-1"
                    />
                    <select
                      value={st.mode}
                      onChange={(e) => {
                        const copy = [...steps];
                        copy[idx] = {
                          ...st,
                          mode: e.target.value as StudySessionStepMode,
                        };
                        setSteps(copy);
                      }}
                      className="h-9 rounded-md border bg-transparent px-2 text-xs"
                      style={{
                        borderColor: "var(--color-border)",
                        background: "var(--color-surface)",
                      }}
                    >
                      {STUDY_STEP_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <Input
                      type="number"
                      min={1}
                      max={240}
                      value={st.minutes}
                      onChange={(e) => {
                        const copy = [...steps];
                        copy[idx] = {
                          ...st,
                          minutes: Number(e.target.value) || 1,
                        };
                        setSteps(copy);
                      }}
                      className="font-data w-16"
                    />
                    <button
                      type="button"
                      disabled={steps.length <= 1}
                      onClick={() =>
                        setSteps(steps.filter((_, i) => i !== idx))
                      }
                      className="btn-accent-outline flex h-9 w-9 items-center justify-center rounded-lg"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={st.body}
                    onChange={(e) => {
                      const copy = [...steps];
                      copy[idx] = { ...st, body: e.target.value };
                      setSteps(copy);
                    }}
                    placeholder="Instructions (Markdown, no answers)"
                    className="w-full rounded-lg border bg-transparent p-2 text-xs outline-none focus:ring-2"
                    style={{ borderColor: "var(--color-border)" }}
                  />

                  <Input
                    value={st.hint ?? ""}
                    onChange={(e) => {
                      const copy = [...steps];
                      copy[idx] = { ...st, hint: e.target.value || undefined };
                      setSteps(copy);
                    }}
                    placeholder="Optional hint (revealed on request)"
                  />

                  {linkedMaterials.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[11px] opacity-55">Materials:</span>
                      {linkedMaterials.map((m, mIdx) => {
                        const checked = (st.materials ?? []).includes(mIdx);
                        return (
                          <button
                            key={m.materialId}
                            type="button"
                            onClick={() => {
                              const prev = st.materials ?? [];
                              const next = checked
                                ? prev.filter((x) => x !== mIdx)
                                : [...prev, mIdx].sort((a, b) => a - b);
                              const copy = [...steps];
                              copy[idx] = { ...st, materials: next };
                              setSteps(copy);
                            }}
                            className={cn(
                              "rounded border px-2 py-0.5 text-[11px]",
                              checked
                                ? "chip-active"
                                : "border-[var(--color-border)] opacity-60",
                            )}
                          >
                            #{mIdx} {m.title.slice(0, 22)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Deliverable & Reference */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Deliverable type</Label>
              <select
                value={delivType}
                onChange={(e) =>
                  setDelivType(e.target.value as StudyDeliverableType)
                }
                className="h-9 w-full rounded-md border bg-transparent px-2 text-xs"
                style={{
                  borderColor: "var(--color-border)",
                  background: "var(--color-surface)",
                }}
              >
                <option value="text">text</option>
                <option value="link">link</option>
                <option value="none">none</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Deliverable prompt</Label>
              <Input
                value={delivPrompt}
                onChange={(e) => setDelivPrompt(e.target.value)}
                placeholder="What concrete proof should be submitted?"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="se-ref">Reference answer (unlocked after proof)</Label>
            <textarea
              id="se-ref"
              rows={3}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Model solution in Markdown..."
              className="font-data w-full rounded-xl border bg-transparent p-2.5 text-xs outline-none focus:ring-2"
              style={{ borderColor: "var(--color-border)" }}
            />
          </div>

          {/* Rubric */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Rubric criteria</Label>
              <button
                type="button"
                onClick={() =>
                  setRubric([...rubric, { criterion: "", skill: "" }])
                }
                className="text-xs font-medium"
              >
                + Criterion
              </button>
            </div>
            <div className="space-y-1.5">
              {rubric.map((r, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <Input
                    value={r.criterion}
                    onChange={(e) => {
                      const copy = [...rubric];
                      copy[idx] = { ...r, criterion: e.target.value };
                      setRubric(copy);
                    }}
                    placeholder="Criterion (rated Not yet / With help / Solo)"
                    className="flex-1"
                  />
                  <Input
                    value={r.skill ?? ""}
                    onChange={(e) => {
                      const copy = [...rubric];
                      copy[idx] = { ...r, skill: e.target.value };
                      setRubric(copy);
                    }}
                    placeholder="skill key"
                    className="font-data w-28"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRubric(rubric.filter((_, i) => i !== idx))
                    }
                    className="btn-accent-outline flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <StringListEditor
            label="Reflection prompts"
            items={reflection}
            onChange={setReflection}
            placeholder="Where did you hesitate when starting from blank?"
            maxItems={6}
          />

          {/* Card seeds */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Suggested card seeds ({cardSeeds.length})</Label>
              <button
                type="button"
                onClick={() =>
                  setCardSeeds([...cardSeeds, { front: "", back: "" }])
                }
                className="text-xs font-medium"
              >
                + Card seed
              </button>
            </div>
            <div className="space-y-2">
              {cardSeeds.map((c, idx) => (
                <div
                  key={idx}
                  className="space-y-1.5 rounded-lg border border-[var(--color-border)] p-2"
                >
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={c.front}
                      onChange={(e) => {
                        const copy = [...cardSeeds];
                        copy[idx] = { ...c, front: e.target.value };
                        setCardSeeds(copy);
                      }}
                      placeholder="Front (question)"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCardSeeds(cardSeeds.filter((_, i) => i !== idx))
                      }
                      className="btn-accent-outline flex h-8 w-8 shrink-0 items-center justify-center rounded"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <Input
                    value={c.back}
                    onChange={(e) => {
                      const copy = [...cardSeeds];
                      copy[idx] = { ...c, back: e.target.value };
                      setCardSeeds(copy);
                    }}
                    placeholder="Back (answer)"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs opacity-75">Mark content as draft</span>
            <ToggleSwitch
              checked={draft}
              onCheckedChange={setDraft}
              aria-label="Mark as draft"
            />
          </div>
        </div>
      )}

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
        {session && onDeleted ? (
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await api.deleteStudySession(session.id);
                await onDeleted(session.id);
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
            {saving ? "Saving..." : session ? "Save session" : "Create session"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function SessionEditorDialog({
  open,
  onOpenChange,
  session,
  phaseId,
  phaseSkills,
  onSaved,
  onDeleted,
}: SessionEditorDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {session ? "Edit study session" : "New study session"}
          </DialogTitle>
        </DialogHeader>
        {open && (
          <SessionEditorInner
            key={session?.id ?? phaseId ?? "new-session"}
            session={session}
            phaseId={phaseId}
            phaseSkills={phaseSkills}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
            onDeleted={onDeleted}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
