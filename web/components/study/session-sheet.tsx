"use client";

import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  FileJson,
  Pencil,
  Play,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { MarkdownContent } from "@/components/study/markdown-content";
import { SessionKindBadge } from "@/components/study/study-dialogs";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  StudyProgression,
  StudySessionAttemptItem,
  StudySessionContentV1,
  StudySessionItem,
  StudySessionKind,
  StudySessionMaterialLink,
} from "@/lib/api";
import {
  buildSessionAiPrompt,
  extractUrlDomain,
} from "@/lib/study-content";
import { cn } from "@/lib/utils";
import { showToast } from "@/store/toast";

export interface SessionSheetContext {
  session: StudySessionItem;
  phaseTitle: string;
  planTitle: string;
  planGoal?: string;
  locked?: boolean;
  previousSessionTitle?: string | null;
  nextSessionTitle?: string | null;
  earlierPhaseSkills?: string[];
}

export function SessionStructuredPreview({
  kind,
  content,
  materials = [],
  attempts = [],
  sessionMinutes,
}: {
  kind: StudySessionKind;
  content: StudySessionContentV1;
  materials?: Array<
    Pick<
      StudySessionMaterialLink,
      "title" | "url" | "kind" | "role" | "scope" | "minutes"
    >
  >;
  attempts?: StudySessionAttemptItem[];
  sessionMinutes: number;
}) {
  const [outOfScopeOpen, setOutOfScopeOpen] = useState(false);
  const isCheckpoint = kind === "checkpoint";

  const sortedMaterials = [...materials].sort((a, b) => {
    if (a.role === b.role) return 0;
    return a.role === "required" ? -1 : 1;
  });

  const finishedOrActiveAttempts = attempts.filter(
    (a) => a.status === "finished" || a.status === "in_progress",
  );

  return (
    <div className="space-y-4">
      {isCheckpoint && (
        <div
          className="flex items-start gap-2.5 rounded-xl p-3 text-xs"
          style={{
            background: "color-mix(in srgb, var(--color-expense) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--color-expense) 35%, var(--color-border))",
          }}
        >
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0"
            style={{ color: "var(--color-expense)" }}
          />
          <div>
            <p className="font-semibold">Closed-book checkpoint · AI off</p>
            <p className="mt-0.5 opacity-75">
              Materials are hidden. Complete the timed task without notes, hints,
              or AI assistance.
            </p>
          </div>
        </div>
      )}

      {/* You'll be able to */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider opacity-60">
          You&apos;ll be able to
        </h3>
        <ul className="space-y-1.5">
          {content.objectives.map((obj, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 text-sm leading-snug"
            >
              <span className="font-data mt-0.5 text-xs opacity-50">•</span>
              <span>{obj}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Done when */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider opacity-60">
          Done when
        </h3>
        <ul className="space-y-1.5">
          {content.doneWhen.map((crit, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
              <span>{crit}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Skills tags */}
      {content.skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {content.skills.map((sk) => (
            <span
              key={sk}
              className="font-data rounded-md px-2 py-0.5 text-[11px] opacity-75"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              {sk}
            </span>
          ))}
        </div>
      )}

      {/* Materials (hidden on checkpoint) */}
      {!isCheckpoint && sortedMaterials.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider opacity-60">
            Materials
          </h3>
          <div className="space-y-1.5">
            {sortedMaterials.map((mat, idx) => {
              const domain = extractUrlDomain(mat.url);
              const inner = (
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "font-data rounded px-1.5 py-0.5 text-[10px] uppercase",
                          mat.role === "required"
                            ? "bg-[var(--color-accent-surface)] font-semibold"
                            : "opacity-55",
                        )}
                      >
                        {mat.role}
                      </span>
                      <span className="font-data text-[10px] uppercase opacity-50">
                        {mat.kind}
                      </span>
                      {mat.scope && (
                        <span className="font-data rounded bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[11px] opacity-80">
                          {mat.scope}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-medium leading-snug">
                      {mat.title}
                    </p>
                    {(domain || mat.minutes) && (
                      <p className="font-data mt-0.5 text-[11px] opacity-55">
                        {[domain, mat.minutes ? `${mat.minutes}m` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                  {mat.url && (
                    <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 opacity-50" />
                  )}
                </div>
              );

              if (mat.url) {
                return (
                  <a
                    key={idx}
                    href={mat.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-xl p-2.5 transition-colors hover:bg-[var(--color-accent-surface)]"
                    style={{
                      background: "var(--color-surface-subtle)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    {inner}
                  </a>
                );
              }

              return (
                <div
                  key={idx}
                  className="rounded-xl p-2.5"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  {inner}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Plan (Warm-up + Steps) */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider opacity-60">
            Plan
          </h3>
          <span className="font-data text-[11px] opacity-55">
            {(content.warmup?.minutes ?? 0) +
              content.steps.reduce((s, st) => s + st.minutes, 0)}
            m / {sessionMinutes}m
          </span>
        </div>

        <div
          className="divide-y rounded-xl"
          style={{
            border: "1px solid var(--color-border)",
            borderColor: "var(--color-border)",
          }}
        >
          {!isCheckpoint && content.warmup && (
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm"
              style={{ borderColor: "var(--color-border)" }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-data rounded px-1.5 py-0.5 text-[10px] uppercase opacity-60">
                  warmup
                </span>
                <span className="truncate">
                  Retrieval warm-up
                  {content.warmup.prompts.length > 0
                    ? ` (${content.warmup.prompts.length} prompt${
                        content.warmup.prompts.length === 1 ? "" : "s"
                      })`
                    : ""}
                </span>
              </div>
              <span className="font-data shrink-0 text-xs opacity-60">
                {content.warmup.minutes}m
              </span>
            </div>
          )}

          {content.steps.map((step, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm"
              style={{ borderColor: "var(--color-border)" }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-data w-4 shrink-0 text-xs opacity-45">
                  {idx + 1}.
                </span>
                <span
                  className="font-data shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase opacity-75"
                  style={{ background: "var(--color-surface-subtle)" }}
                >
                  {step.mode}
                </span>
                <span className="truncate font-medium">{step.title}</span>
              </div>
              <span className="font-data shrink-0 text-xs opacity-60">
                {step.minutes}m
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Out of scope (collapsed) */}
      {content.outOfScope && content.outOfScope.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setOutOfScopeOpen((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium opacity-70 hover:opacity-100"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <span>Out of scope ({content.outOfScope.length})</span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                outOfScopeOpen && "rotate-180",
              )}
            />
          </button>
          {outOfScopeOpen && (
            <ul className="mt-1.5 space-y-1 pl-4 text-xs opacity-70">
              {content.outOfScope.map((item, idx) => (
                <li key={idx} className="list-disc">
                  {item}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Past attempts */}
      {finishedOrActiveAttempts.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider opacity-60">
            Attempts ({finishedOrActiveAttempts.length})
          </h3>
          <div className="space-y-1.5">
            {finishedOrActiveAttempts.map((att) => {
              const dateStr = (att.finishedAt ?? att.startedAt).slice(0, 10);
              return (
                <div
                  key={att.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-data opacity-75">{dateStr}</span>
                    {att.status === "in_progress" ? (
                      <span className="font-data rounded bg-[var(--color-accent-surface)] px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                        In progress
                      </span>
                    ) : att.minutesSpent != null ? (
                      <span className="font-data opacity-60">
                        {att.minutesSpent}m
                      </span>
                    ) : (
                      <span className="opacity-55">Quick complete</span>
                    )}
                    {att.aiUsed && (
                      <span className="font-data rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[10px] opacity-65">
                        AI used
                      </span>
                    )}
                  </div>

                  {att.rubricSummary && (
                    <span className="font-data text-[11px] font-medium">
                      {att.rubricSummary.solo}/{att.rubricSummary.total} Solo
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

interface SessionSheetProps {
  context: SessionSheetContext | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStartSession: (session: StudySessionItem) => void;
  onQuickComplete: (
    sessionId: string,
    notes: string | null,
  ) => Promise<{ progression?: StudyProgression } | void>;
  onAddStructure: (sessionId: string) => Promise<void>;
  onEditSession: (session: StudySessionItem) => void;
  onOpenImportContent: (session: StudySessionItem) => void;
}

function SessionSheetInner({
  context,
  onClose,
  onStartSession,
  onQuickComplete,
  onAddStructure,
  onEditSession,
  onOpenImportContent,
}: {
  context: SessionSheetContext;
  onClose: () => void;
  onStartSession: (session: StudySessionItem) => void;
  onQuickComplete: SessionSheetProps["onQuickComplete"];
  onAddStructure: (sessionId: string) => Promise<void>;
  onEditSession: (session: StudySessionItem) => void;
  onOpenImportContent: (session: StudySessionItem) => void;
}) {
  const { session } = context;
  const [quickOpen, setQuickOpen] = useState(false);
  const [notes, setNotes] = useState(session.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasContent = session.content !== null && session.content !== undefined;
  const isResumable = Boolean(session.inProgressAttemptId);
  const isCompleted = Boolean(session.completedAt);

  async function handleCopyPrompt() {
    const prompt = buildSessionAiPrompt({
      planTitle: context.planTitle,
      planGoal: context.planGoal,
      phaseTitle: context.phaseTitle,
      sessionTitle: session.title,
      kind: session.kind,
      details: session.details,
      minutes: session.minutes ?? 60,
      previousSessionTitle: context.previousSessionTitle,
      nextSessionTitle: context.nextSessionTitle,
      earlierSkills: context.earlierPhaseSkills,
    });
    await navigator.clipboard.writeText(prompt);
    setCopiedPrompt(true);
    showToast({ message: "AI prompt copied" });
    window.setTimeout(() => setCopiedPrompt(false), 2000);
  }

  async function handleApplyTemplate() {
    setBusy(true);
    setError(null);
    try {
      await onAddStructure(session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add structure");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitQuick(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onQuickComplete(session.id, notes.trim() ? notes.trim() : null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete session");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex max-h-[88dvh] flex-col">
      <SheetHeader className="border-b px-4 pb-3 pt-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <SessionKindBadge kind={session.kind} />
          <span className="font-data inline-flex items-center gap-1 text-xs opacity-65">
            <Clock className="h-3.5 w-3.5" />
            {session.minutes ?? 60}m
          </span>
          {session.content?.draft && (
            <span className="font-data rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[10px] uppercase opacity-65">
              Draft
            </span>
          )}
        </div>
        <SheetTitle className="mt-1 text-left text-base font-bold leading-snug sm:text-lg">
          {session.title}
        </SheetTitle>
        <SheetDescription className="text-left text-xs">
          {context.planTitle} · {context.phaseTitle}
        </SheetDescription>

        {/* Authoring helper bar */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="btn-accent-outline inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium"
          >
            {copiedPrompt ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Copied prompt
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy AI prompt
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onOpenImportContent(session)}
            className="btn-accent-outline inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium"
          >
            <FileJson className="h-3.5 w-3.5" />
            Import content
          </button>
          <button
            type="button"
            onClick={() => onEditSession(session)}
            className="btn-accent-outline inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </button>
        </div>
      </SheetHeader>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {session.details && (
          <div
            className="rounded-xl p-3"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <MarkdownContent content={session.details} className="text-xs sm:text-sm" />
          </div>
        )}

        {hasContent && session.content ? (
          <SessionStructuredPreview
            kind={session.kind}
            content={session.content}
            materials={session.materials ?? []}
            attempts={session.attempts ?? []}
            sessionMinutes={session.minutes ?? 60}
          />
        ) : (
          <div
            className="rounded-xl p-4 text-center"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px dashed var(--color-border)",
            }}
          >
            <p className="text-xs opacity-65 sm:text-sm">
              This session has no structured plan yet. Apply the{" "}
              <strong className="capitalize">{session.kind}</strong> template or
              import JSON generated from the AI prompt.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplyTemplate()}
              className="btn-accent mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-medium sm:text-sm"
            >
              <Sparkles className="h-4 w-4" />
              {busy ? "Adding..." : "Add structure"}
            </button>
          </div>
        )}

        {quickOpen && !context.locked && (
          <form
            onSubmit={handleSubmitQuick}
            className="space-y-2.5 rounded-xl p-3"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <label
              htmlFor="quick-complete-notes"
              className="block text-xs font-medium opacity-75"
            >
              {isCompleted ? "Update session notes" : "Quick complete notes (optional)"}
            </label>
            <textarea
              id="quick-complete-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Key takeaway or note..."
              className="w-full rounded-lg border bg-transparent p-2.5 text-sm outline-none focus:ring-2"
              style={{ borderColor: "var(--color-border)" }}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickOpen(false)}
                className="btn-accent-outline min-h-9 rounded-lg px-3 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="btn-accent inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium"
              >
                <Check className="h-3.5 w-3.5" />
                {busy
                  ? "Saving..."
                  : isCompleted
                    ? "Save notes"
                    : "Mark done (+20 XP)"}
              </button>
            </div>
          </form>
        )}

        {error && (
          <p className="text-xs" style={{ color: "var(--color-expense)" }}>
            {error}
          </p>
        )}
      </div>

      {/* Sticky Footer */}
      <div
        className="border-t px-4 pt-3 pb-[calc(0.9rem+env(safe-area-inset-bottom,0px))] sm:px-5"
        style={{ borderColor: "var(--color-border)" }}
      >
        {context.locked ? (
          <p className="py-1 text-center text-xs opacity-60">
            Complete the previous phase to unlock this session.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {hasContent && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartSession(session);
                }}
                className="btn-accent inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
              >
                <Play className="h-4 w-4" />
                {isResumable ? "Resume session" : "Start session"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setQuickOpen((v) => !v)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:text-sm",
                hasContent ? "btn-accent-outline" : "btn-accent flex-1",
              )}
            >
              <Check className="h-4 w-4" />
              {isCompleted ? "Notes" : "Quick complete"}
            </button>
            <button
              type="button"
              onClick={() => onEditSession(session)}
              className="btn-accent-outline inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:text-sm"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function SessionSheet({
  context,
  open,
  onOpenChange,
  onStartSession,
  onQuickComplete,
  onAddStructure,
  onEditSession,
  onOpenImportContent,
}: SessionSheetProps) {
  return (
    <Sheet open={open && context !== null} onOpenChange={onOpenChange}>
      <SheetContent
        side="responsive"
        size="lg"
        className="max-h-[92dvh] gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        {open && context && (
          <SessionSheetInner
            key={`${context.session.id}:${context.session.content ? "v1" : "empty"}:${context.session.minutes}`}
            context={context}
            onClose={() => onOpenChange(false)}
            onStartSession={onStartSession}
            onQuickComplete={onQuickComplete}
            onAddStructure={onAddStructure}
            onEditSession={onEditSession}
            onOpenImportContent={onOpenImportContent}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
