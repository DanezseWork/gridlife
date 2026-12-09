"use client";

import React, { useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Crown,
  Download,
  Layers,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { ProgressRing } from "@/components/study/progress-ring";
import { SessionEditorDialog } from "@/components/study/session-editor-dialog";
import { SessionContentImportDialog } from "@/components/study/session-import-dialog";
import {
  SessionSheet,
  type SessionSheetContext,
} from "@/components/study/session-sheet";
import {
  SessionKindBadge,
  StudyPhaseDialog,
} from "@/components/study/study-dialogs";
import {
  api,
  CHECKPOINT_SOLO_THRESHOLD,
  type StudyPhaseItem,
  type StudyPlanItem,
  type StudyProgression,
  type StudySessionItem,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

interface PhaseMapViewProps {
  plan: StudyPlanItem;
  onBack: () => void;
  onEditPlan: () => void;
  onExportPack: (planId: string) => Promise<void>;
  onStartReview: () => void;
  onStartSessionRunner: (sessionId: string) => void;
  onManageDeck: (deckId: string) => void;
  onNewDeckForPlan: () => void;
  onRefresh: (nextProgression?: StudyProgression) => Promise<void>;
}

export function buildSheetContextFromPlan(
  plan: StudyPlanItem,
  phase: StudyPhaseItem,
  session: StudySessionItem,
): SessionSheetContext {
  const idx = phase.sessions.findIndex((s) => s.id === session.id);
  const prev = idx > 0 ? phase.sessions[idx - 1] : null;
  const next =
    idx >= 0 && idx + 1 < phase.sessions.length
      ? phase.sessions[idx + 1]
      : null;

  const earlierSkills = Array.from(
    new Set(
      phase.sessions
        .slice(0, Math.max(0, idx))
        .flatMap((s) => s.content?.skills ?? []),
    ),
  );

  return {
    session,
    phaseTitle: phase.title,
    planTitle: plan.title,
    planGoal: plan.goal,
    locked: phase.status === "locked",
    previousSessionTitle: prev?.title ?? null,
    nextSessionTitle: next?.title ?? null,
    earlierPhaseSkills: earlierSkills,
  };
}

export function PhaseMapView({
  plan,
  onBack,
  onEditPlan,
  onExportPack,
  onStartReview,
  onStartSessionRunner,
  onManageDeck,
  onNewDeckForPlan,
  onRefresh,
}: PhaseMapViewProps) {
  const mode = useThemeStore((s) => s.mode);
  const planColor = getReadableItemColor(plan.color, mode);

  const [phaseDialogOpen, setPhaseDialogOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState<StudyPhaseItem | null>(null);

  const [editorPhaseId, setEditorPhaseId] = useState<string | null>(null);
  const [editingSession, setEditingSession] = useState<StudySessionItem | null>(
    null,
  );

  const [sheetSessionId, setSheetSessionId] = useState<string | null>(null);
  const [importSession, setImportSession] = useState<StudySessionItem | null>(
    null,
  );

  const [expandedDonePhases, setExpandedDonePhases] = useState<
    Record<string, boolean>
  >({});
  const [passingCheckpointId, setPassingCheckpointId] = useState<string | null>(
    null,
  );
  const [creatingFixPhaseId, setCreatingFixPhaseId] = useState<string | null>(
    null,
  );

  const activeSheetContext: SessionSheetContext | null = (() => {
    if (!sheetSessionId) return null;
    for (const ph of plan.phases) {
      const found = ph.sessions.find((s) => s.id === sheetSessionId);
      if (found) {
        return buildSheetContextFromPlan(plan, ph, found);
      }
    }
    return null;
  })();

  const editorPhaseSkills: string[] = (() => {
    const targetPhaseId = editingSession?.phaseId ?? editorPhaseId;
    const ph = plan.phases.find((p) => p.id === targetPhaseId);
    if (!ph) return [];
    return Array.from(
      new Set(
        ph.sessions
          .filter((s) => s.id !== editingSession?.id)
          .flatMap((s) => s.content?.skills ?? []),
      ),
    );
  })();

  async function handleSavePhase(data: {
    title: string;
    endsWithCheckpoint: boolean;
  }) {
    if (editingPhase) {
      await api.updateStudyPhase(editingPhase.id, data);
    } else {
      await api.createStudyPhase(plan.id, data);
    }
    await onRefresh();
  }

  async function handleDeletePhase(phaseId: string) {
    await api.deleteStudyPhase(phaseId);
    await onRefresh();
  }

  async function handleQuickComplete(sessionId: string, notes: string | null) {
    const res = await api.completeStudySession(sessionId, notes);
    await onRefresh(res.progression);
    return res;
  }

  async function handleAddStructure(sessionId: string) {
    await api.updateStudySession(sessionId, { applyTemplate: true });
    await onRefresh();
  }

  async function handlePassCheckpoint(phaseId: string) {
    setPassingCheckpointId(phaseId);
    try {
      const res = await api.passStudyCheckpoint(phaseId);
      await onRefresh(res.progression);
    } finally {
      setPassingCheckpointId(null);
    }
  }

  async function handleCreateFixSession(phaseId: string, weakSkills: string[]) {
    setCreatingFixPhaseId(phaseId);
    try {
      const created = await api.createStudyFixSession(phaseId, {
        skills: weakSkills,
      });
      await onRefresh();
      setSheetSessionId(created.id);
    } finally {
      setCreatingFixPhaseId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Study
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onExportPack(plan.id)}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs sm:text-sm"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
          <button
            type="button"
            onClick={onEditPlan}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs sm:text-sm"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit plan
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingPhase(null);
              setPhaseDialogOpen(true);
            }}
            className="btn-accent inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-medium sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            Phase
          </button>
        </div>
      </div>

      <HoloCard>
        <div className="flex items-start gap-4">
          <ProgressRing
            value={plan.completedSessions}
            max={Math.max(1, plan.totalSessions)}
            size={56}
            color={planColor}
          >
            {React.createElement(getHabitIconComponent(plan.icon), {
              className: "h-5 w-5",
              style: { color: planColor },
            })}
          </ProgressRing>

          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold leading-tight sm:text-xl">
              {plan.title}
            </h1>
            {plan.goal && (
              <p className="mt-1 text-xs opacity-65 sm:text-sm">{plan.goal}</p>
            )}

            <div className="font-data mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-70">
              <span>
                {plan.completedSessions}/{plan.totalSessions} sessions
              </span>
              <span>·</span>
              <span>
                {plan.completedPhases}/{plan.totalPhases} phases
              </span>
              {plan.nextScheduleLabel && (
                <>
                  <span>·</span>
                  <span>Next: {plan.nextScheduleLabel}</span>
                </>
              )}
              {plan.targetDate && (
                <>
                  <span>·</span>
                  <span>Target {plan.targetDate}</span>
                </>
              )}
              {plan.linkedHabit && (
                <>
                  <span>·</span>
                  <span>Habit: {plan.linkedHabit.name}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {plan.decks.length > 0 && (
            <button
              type="button"
              onClick={onStartReview}
              disabled={plan.cardsToReview === 0}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 text-xs font-medium sm:text-sm",
                plan.cardsToReview > 0
                  ? "btn-accent"
                  : "btn-accent-outline opacity-60",
              )}
            >
              <Layers className="h-4 w-4" />
              {plan.cardsToReview > 0
                ? `Review ${plan.cardsToReview} cards`
                : "All cards caught up"}
            </button>
          )}

          {plan.decks.map((deck) => (
            <button
              key={deck.id}
              type="button"
              onClick={() => onManageDeck(deck.id)}
              className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
            >
              <span>{deck.title}</span>
              <span className="font-data opacity-55">({deck.totalCards})</span>
            </button>
          ))}

          <button
            type="button"
            onClick={onNewDeckForPlan}
            className="btn-accent-ghost inline-flex min-h-10 items-center gap-1 rounded-xl px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Link deck
          </button>
        </div>
      </HoloCard>

      {plan.phases.length === 0 ? (
        <HoloCard className="py-10 text-center">
          <p className="text-sm opacity-65">
            No phases yet. Break this plan into ordered level phases.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingPhase(null);
              setPhaseDialogOpen(true);
            }}
            className="btn-accent mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium"
          >
            <Plus className="h-4 w-4" />
            Add Phase 1
          </button>
        </HoloCard>
      ) : (
        <div className="relative pl-5 sm:pl-7">
          <div
            className="absolute bottom-6 left-[15px] top-5 w-0.5 sm:left-[23px]"
            style={{ background: "var(--color-border)" }}
            aria-hidden
          />

          <div className="space-y-4">
            {plan.phases.map((phase, idx) => {
              const isDone = phase.status === "done";
              const isCurrent = phase.status === "current";
              const isLocked = phase.status === "locked";
              const isExpanded =
                isCurrent || Boolean(expandedDonePhases[phase.id]);
              const readiness = phase.checkpointReadiness;
              const hasFailedCp =
                readiness?.latestCheckpointPassedThreshold === false;

              return (
                <div key={phase.id} className="relative">
                  <div
                    className="font-data absolute -left-5 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold sm:-left-7"
                    style={{
                      background: isDone ? planColor : "var(--color-surface)",
                      borderColor:
                        isDone || isCurrent ? planColor : "var(--color-border)",
                      color: isDone
                        ? "#09090b"
                        : isCurrent
                          ? planColor
                          : "var(--color-inverse)",
                      opacity: isLocked ? 0.55 : 1,
                    }}
                  >
                    {isDone ? (
                      <Check className="h-4 w-4" strokeWidth={3} />
                    ) : isLocked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      idx + 1
                    )}
                  </div>

                  <HoloCard
                    className={cn(
                      "ml-4 transition-opacity sm:ml-5",
                      isLocked && "opacity-65",
                    )}
                    style={
                      isCurrent
                        ? {
                            borderColor: `color-mix(in srgb, ${planColor} 55%, var(--color-border))`,
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!isCurrent) {
                            setExpandedDonePhases((prev) => ({
                              ...prev,
                              [phase.id]: !prev[phase.id],
                            }));
                          }
                        }}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="font-data rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider"
                              style={{
                                background: isCurrent
                                  ? `color-mix(in srgb, ${planColor} 18%, transparent)`
                                  : "var(--color-surface-subtle)",
                                color: isCurrent
                                  ? planColor
                                  : "var(--color-inverse)",
                              }}
                            >
                              {isDone
                                ? "Cleared"
                                : isCurrent
                                  ? "Current Phase"
                                  : "Locked"}
                            </span>
                            <span className="font-data text-xs opacity-55">
                              {phase.completedSessions}/{phase.totalSessions}{" "}
                              sessions
                            </span>
                          </div>
                          <h2 className="mt-1.5 text-base font-semibold sm:text-lg">
                            {phase.title}
                          </h2>
                        </div>
                        {!isCurrent && (
                          <ChevronDown
                            className={cn(
                              "mt-1 h-4 w-4 shrink-0 opacity-50 transition-transform",
                              isExpanded && "rotate-180",
                            )}
                          />
                        )}
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit ${phase.title}`}
                          onClick={() => {
                            setEditingPhase(phase);
                            setPhaseDialogOpen(true);
                          }}
                          className="btn-accent-outline flex h-8 w-8 items-center justify-center rounded-lg"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-4 space-y-2">
                        {phase.sessions.length === 0 ? (
                          <p className="py-2 text-xs opacity-55">
                            No sessions on this phase ladder yet.
                          </p>
                        ) : (
                          phase.sessions.map((sess, sIdx) => {
                            const done = Boolean(sess.completedAt);
                            const firstObj = sess.content?.objectives?.[0];
                            return (
                              <button
                                key={sess.id}
                                type="button"
                                onClick={() => setSheetSessionId(sess.id)}
                                className="flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-[var(--color-surface-subtle)]"
                                style={{
                                  border: "1px solid var(--color-border)",
                                  background: done
                                    ? "var(--color-surface-subtle)"
                                    : "transparent",
                                }}
                              >
                                <div
                                  className="font-data flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs"
                                  style={{
                                    borderColor: done
                                      ? planColor
                                      : "var(--color-border)",
                                    background: done ? planColor : "transparent",
                                    color: done
                                      ? "#09090b"
                                      : "var(--color-inverse)",
                                  }}
                                >
                                  {done ? (
                                    <Check
                                      className="h-3.5 w-3.5"
                                      strokeWidth={3}
                                    />
                                  ) : (
                                    sIdx + 1
                                  )}
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={cn(
                                        "text-sm font-medium",
                                        done && "line-through opacity-65",
                                      )}
                                    >
                                      {sess.title}
                                    </span>
                                    {sess.inProgressAttemptId && (
                                      <span className="font-data rounded bg-[var(--color-accent-surface)] px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                                        In progress
                                      </span>
                                    )}
                                  </div>
                                  {firstObj ? (
                                    <p className="mt-0.5 truncate text-xs opacity-60">
                                      {firstObj}
                                    </p>
                                  ) : sess.notes ? (
                                    <p className="mt-0.5 truncate text-xs opacity-55">
                                      Note: {sess.notes}
                                    </p>
                                  ) : null}
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-data hidden items-center gap-1 text-xs opacity-55 sm:inline-flex">
                                    <Clock className="h-3 w-3" />
                                    {sess.minutes ?? 60}m
                                  </span>
                                  <SessionKindBadge kind={sess.kind} />
                                </div>
                              </button>
                            );
                          })
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setEditingSession(null);
                            setEditorPhaseId(phase.id);
                          }}
                          className="btn-accent-ghost flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add session to ladder
                        </button>
                      </div>
                    )}

                    {/* Boss Checkpoint Node */}
                    {phase.endsWithCheckpoint && (
                      <div
                        className="mt-4 space-y-3 rounded-xl p-3.5"
                        style={{
                          background: phase.checkpointPassedAt
                            ? `color-mix(in srgb, ${planColor} 12%, transparent)`
                            : "var(--color-surface-subtle)",
                          border: `1.5px ${
                            phase.awaitingCheckpoint ? "solid" : "dashed"
                          } ${
                            phase.checkpointPassedAt || phase.awaitingCheckpoint
                              ? planColor
                              : "var(--color-border)"
                          }`,
                        }}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex items-start gap-3">
                            <div
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                              style={{
                                background: `color-mix(in srgb, ${planColor} 18%, transparent)`,
                                color: planColor,
                              }}
                            >
                              {phase.checkpointPassedAt ? (
                                <ShieldCheck className="h-5 w-5" />
                              ) : (
                                <Crown className="h-5 w-5" />
                              )}
                            </div>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold">
                                  Boss Checkpoint
                                </p>
                                {readiness && readiness.totalSkillsCount > 0 && (
                                  <span
                                    className="font-data rounded-md px-2 py-0.5 text-[11px] font-semibold"
                                    style={{
                                      background: "var(--color-surface)",
                                      border: "1px solid var(--color-border)",
                                    }}
                                  >
                                    {readiness.soloSkillsCount}/
                                    {readiness.totalSkillsCount} skills Solo
                                  </span>
                                )}
                              </div>

                              <p className="mt-0.5 text-xs opacity-65">
                                {phase.checkpointPassedAt
                                  ? "Checkpoint passed · +100 XP earned"
                                  : phase.canPassCheckpoint
                                    ? "Checkpoint attempt passed threshold — mark passed to unlock next phase"
                                    : phase.awaitingCheckpoint
                                      ? `Finish a checkpoint attempt with ≥${Math.round(
                                          CHECKPOINT_SOLO_THRESHOLD * 100,
                                        )}% Solo and 0 Not yet`
                                      : "Clear all phase sessions to challenge checkpoint"}
                              </p>
                            </div>
                          </div>

                          {phase.awaitingCheckpoint && (
                            <button
                              type="button"
                              disabled={
                                !phase.canPassCheckpoint ||
                                passingCheckpointId === phase.id
                              }
                              onClick={() => handlePassCheckpoint(phase.id)}
                              className="btn-accent min-h-10 shrink-0 rounded-xl px-4 text-xs font-semibold sm:text-sm"
                            >
                              {passingCheckpointId === phase.id
                                ? "Passing..."
                                : "Mark passed (+100 XP)"}
                            </button>
                          )}
                        </div>

                        {hasFailedCp && !phase.checkpointPassedAt && (
                          <div
                            className="flex flex-col gap-2.5 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                            style={{
                              background: "var(--color-surface)",
                              border: "1px solid var(--color-border)",
                            }}
                          >
                            <div className="min-w-0">
                              <p
                                className="text-xs font-semibold"
                                style={{ color: "var(--color-expense)" }}
                              >
                                Latest checkpoint below threshold
                              </p>
                              {readiness.failedAttemptWeakSkills.length > 0 && (
                                <p className="font-data mt-0.5 text-[11px] opacity-75">
                                  Weak skills:{" "}
                                  {readiness.failedAttemptWeakSkills.join(", ")}
                                </p>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={creatingFixPhaseId === phase.id}
                              onClick={() =>
                                void handleCreateFixSession(
                                  phase.id,
                                  readiness.failedAttemptWeakSkills,
                                )
                              }
                              className="btn-accent-outline inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium"
                            >
                              <Wrench className="h-3.5 w-3.5" />
                              {creatingFixPhaseId === phase.id
                                ? "Creating..."
                                : "Create fix session"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </HoloCard>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <StudyPhaseDialog
        open={phaseDialogOpen}
        onOpenChange={(open) => {
          setPhaseDialogOpen(open);
          if (!open) setEditingPhase(null);
        }}
        phase={editingPhase}
        onSave={handleSavePhase}
        onDelete={handleDeletePhase}
      />

      <SessionSheet
        context={activeSheetContext}
        open={activeSheetContext !== null}
        onOpenChange={(open) => {
          if (!open) setSheetSessionId(null);
        }}
        onStartSession={(sess) => onStartSessionRunner(sess.id)}
        onQuickComplete={handleQuickComplete}
        onAddStructure={handleAddStructure}
        onEditSession={(sess) => {
          setSheetSessionId(null);
          setEditingSession(sess);
        }}
        onOpenImportContent={(sess) => {
          setSheetSessionId(null);
          setImportSession(sess);
        }}
      />

      <SessionEditorDialog
        open={editorPhaseId !== null || editingSession !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditorPhaseId(null);
            setEditingSession(null);
          }
        }}
        session={editingSession}
        phaseId={editorPhaseId}
        phaseSkills={editorPhaseSkills}
        onSaved={async () => {
          await onRefresh();
        }}
        onDeleted={async () => {
          await onRefresh();
        }}
      />

      <SessionContentImportDialog
        session={importSession}
        open={importSession !== null}
        onOpenChange={(open) => {
          if (!open) setImportSession(null);
        }}
        onImported={async (updated) => {
          await onRefresh();
          setSheetSessionId(updated.id);
        }}
      />
    </div>
  );
}
