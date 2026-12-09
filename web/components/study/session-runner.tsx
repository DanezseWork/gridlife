"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  Lightbulb,
  Lock,
  Plus,
  ShieldAlert,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { MarkdownContent } from "@/components/study/markdown-content";
import { SessionKindBadge } from "@/components/study/study-dialogs";
import { ToggleSwitch } from "@/components/toggle-switch";
import {
  api,
  type StudyAttemptRubricScore,
  type StudyAttemptStepState,
  type StudyCardItem,
  type StudyProgression,
  type StudySessionAttemptItem,
  type StudySessionContentV1,
  type StudySessionItem,
} from "@/lib/api";
import { extractUrlDomain } from "@/lib/study-content";
import { cn } from "@/lib/utils";

type RunnerStage =
  | { kind: "brief" }
  | { kind: "warmup" }
  | { kind: "step"; index: number }
  | { kind: "proof" }
  | { kind: "rubric" }
  | { kind: "reflection" }
  | { kind: "finish" };

function formatCountdown(targetMinutes: number, elapsedSeconds: number): {
  label: string;
  overrun: boolean;
} {
  const targetSec = targetMinutes * 60;
  const remaining = targetSec - elapsedSeconds;
  if (remaining >= 0) {
    const m = Math.floor(remaining / 60);
    const s = remaining % 60;
    return {
      label: `${m}:${String(s).padStart(2, "0")}`,
      overrun: false,
    };
  }
  const over = Math.abs(remaining);
  const m = Math.floor(over / 60);
  const s = over % 60;
  return {
    label: `+${m}:${String(s).padStart(2, "0")} overrun`,
    overrun: true,
  };
}

function buildStageOrder(
  session: StudySessionItem,
  content: StudySessionContentV1,
  warmupDeckCardsCount: number,
): RunnerStage[] {
  const stages: RunnerStage[] = [{ kind: "brief" }];
  const isCheckpoint = session.kind === "checkpoint";

  const hasWarmup =
    !isCheckpoint &&
    Boolean(
      content.warmup &&
        (content.warmup.prompts.length > 0 || warmupDeckCardsCount > 0),
    );
  if (hasWarmup) {
    stages.push({ kind: "warmup" });
  }

  content.steps.forEach((_, index) => {
    stages.push({ kind: "step", index });
  });

  const hasProof =
    (content.deliverable && content.deliverable.type !== "none") ||
    Boolean(content.reference);
  if (hasProof) {
    stages.push({ kind: "proof" });
  }

  stages.push({ kind: "rubric" });
  stages.push({ kind: "reflection" });
  stages.push({ kind: "finish" });
  return stages;
}

function inferInitialStageIndex(
  stages: RunnerStage[],
  attempt: StudySessionAttemptItem,
): number {
  if (attempt.status === "finished") {
    return stages.length - 1;
  }

  for (let i = 0; i < stages.length; i += 1) {
    const st = stages[i];
    if (st.kind === "brief" && attempt.confidenceBefore == null) return i;
    if (
      st.kind === "warmup" &&
      !(attempt.warmupResults && attempt.warmupResults.completed === true)
    ) {
      return i;
    }
    if (st.kind === "step") {
      const entry = attempt.stepState[st.index];
      if (!entry?.done) return i;
    }
    if (st.kind === "proof" && !attempt.deliverableSubmitted) {
      // If rubric already started, user skipped proof earlier
      if (!attempt.rubricScores && attempt.confidenceAfter == null) {
        return i;
      }
    }
    if (st.kind === "rubric" && attempt.confidenceAfter == null) {
      return i;
    }
    if (st.kind === "reflection") {
      return i;
    }
  }
  return 0;
}

function StepCountdownPanel({
  stepIndex,
  targetMinutes,
  initialMinutesSpent,
  onTickElapsedSeconds,
}: {
  stepIndex: number;
  targetMinutes: number;
  initialMinutesSpent: number;
  onTickElapsedSeconds: (sec: number) => void;
}) {
  const [elapsed, setElapsed] = useState(
    Math.max(0, initialMinutesSpent * 60),
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsed((prev) => {
        const next = prev + 1;
        onTickElapsedSeconds(next);
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stepIndex, onTickElapsedSeconds]);

  const timer = formatCountdown(targetMinutes, elapsed);

  return (
    <div
      className="font-data inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
      style={{
        background: timer.overrun
          ? "color-mix(in srgb, #f59e0b 16%, transparent)"
          : "var(--color-surface-subtle)",
        border: "1px solid var(--color-border)",
        color: timer.overrun ? "#f59e0b" : "var(--color-inverse)",
      }}
    >
      <Clock className="h-3.5 w-3.5" />
      <span>{timer.label}</span>
    </div>
  );
}

function SessionRunnerStages({
  session,
  content,
  initialAttempt,
  initialWarmupDeckCards,
  onExit,
}: {
  session: StudySessionItem;
  content: StudySessionContentV1;
  initialAttempt: StudySessionAttemptItem;
  initialWarmupDeckCards: StudyCardItem[];
  onExit: (latestProgression?: StudyProgression) => void;
}) {
  const isCheckpoint = session.kind === "checkpoint";
  const materials = session.materials ?? [];

  const stages = useMemo(
    () => buildStageOrder(session, content, initialWarmupDeckCards.length),
    [session, content, initialWarmupDeckCards.length],
  );

  const [stageIdx, setStageIdx] = useState(() =>
    inferInitialStageIndex(stages, initialAttempt),
  );
  const currentStage = stages[stageIdx] ?? stages[0];

  const [confidenceBefore, setConfidenceBefore] = useState<number>(
    initialAttempt.confidenceBefore ?? 3,
  );
  const [confidenceAfter, setConfidenceAfter] = useState<number>(
    initialAttempt.confidenceAfter ?? 3,
  );

  // Warmup state
  const prompts = useMemo(
    () => content.warmup?.prompts ?? [],
    [content.warmup],
  );
  const [promptCursor, setPromptCursor] = useState(0);
  const [promptRevealed, setPromptRevealed] = useState(false);
  const [promptOutcomes, setPromptOutcomes] = useState<
    Array<"got_it" | "missed">
  >(() => {
    const saved = initialAttempt.warmupResults?.promptOutcomes;
    return Array.isArray(saved) ? (saved as Array<"got_it" | "missed">) : [];
  });
  const [deckQueue, setDeckQueue] = useState<StudyCardItem[]>(
    initialWarmupDeckCards,
  );
  const [deckCardRevealed, setDeckCardRevealed] = useState(false);
  const [reviewedCardIds, setReviewedCardIds] = useState<string[]>([]);
  const [latestProgression, setLatestProgression] = useState<
    StudyProgression | undefined
  >(undefined);

  // Steps state
  const [stepState, setStepState] = useState<StudyAttemptStepState[]>(() =>
    content.steps.map((_, idx) => ({
      done: initialAttempt.stepState[idx]?.done ?? false,
      minutes: initialAttempt.stepState[idx]?.minutes ?? 0,
      hintShown: initialAttempt.stepState[idx]?.hintShown ?? false,
    })),
  );
  const [activeStepSeconds, setActiveStepSeconds] = useState(0);
  const [primerOpen, setPrimerOpen] = useState(false);
  const [aiUsed, setAiUsed] = useState(initialAttempt.aiUsed);

  // Proof & reference state
  const delivType = content.deliverable?.type ?? "none";
  const [deliverableUrl, setDeliverableUrl] = useState(
    initialAttempt.deliverable?.url ?? "",
  );
  const [deliverableText, setDeliverableText] = useState(
    initialAttempt.deliverable?.text ?? "",
  );
  const [proofUnlocked, setProofUnlocked] = useState(
    initialAttempt.deliverableSubmitted || delivType === "none",
  );
  const [proofSkipped, setProofSkipped] = useState(false);

  // Rubric state
  const rubricItems = useMemo(() => content.rubric ?? [], [content.rubric]);
  const [rubricScores, setRubricScores] = useState<
    Record<number, 0 | 1 | 2>
  >(() => {
    const map: Record<number, 0 | 1 | 2> = {};
    rubricItems.forEach((r, idx) => {
      const saved = initialAttempt.rubricScores?.find(
        (s) => s.criterion === r.criterion,
      );
      if (saved) map[idx] = saved.score;
    });
    return map;
  });

  // Reflection & cards state
  const [reflection, setReflection] = useState(
    initialAttempt.reflection ?? "",
  );
  const [cardsCreated, setCardsCreated] = useState(initialAttempt.cardsCreated);
  const [seedsAdded, setSeedsAdded] = useState(false);
  const [quickFront, setQuickFront] = useState("");
  const [quickBack, setQuickBack] = useState("");
  const [cardFeedback, setCardFeedback] = useState<string | null>(null);

  // Finish summary
  const [finishSummary, setFinishSummary] = useState<{
    minutesSpent: number;
    xpEarned: number;
    habitCompleted: string | null;
  } | null>(
    initialAttempt.status === "finished"
      ? {
          minutesSpent: initialAttempt.minutesSpent ?? session.minutes,
          xpEarned: initialAttempt.deliverableSubmitted ? 25 : 20,
          habitCompleted: null,
        }
      : null,
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const progressPct = Math.round(((stageIdx + 1) / stages.length) * 100);

  async function patchAttempt(
    patch: Parameters<typeof api.updateStudyAttempt>[1],
  ) {
    setSaving(true);
    setError(null);
    try {
      await api.updateStudyAttempt(initialAttempt.id, patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save progress");
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function handleBriefContinue() {
    await patchAttempt({ confidenceBefore });
    setStageIdx((i) => Math.min(stages.length - 1, i + 1));
  }

  async function handlePromptRate(outcome: "got_it" | "missed") {
    const nextOutcomes = [...promptOutcomes, outcome];
    setPromptOutcomes(nextOutcomes);
    setPromptRevealed(false);
    if (promptCursor + 1 < prompts.length) {
      setPromptCursor((c) => c + 1);
    } else {
      setPromptCursor(prompts.length);
      if (deckQueue.length === 0) {
        await patchAttempt({
          warmupResults: {
            completed: true,
            promptOutcomes: nextOutcomes,
            reviewedCardIds,
          },
        });
        setStageIdx((i) => Math.min(stages.length - 1, i + 1));
      }
    }
  }

  async function handleRateWarmupCard(rating: 1 | 2 | 3 | 4) {
    const currentCard = deckQueue[0];
    if (!currentCard) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.reviewStudyCard(currentCard.id, rating);
      setLatestProgression(res.progression);
      const nextIds = [...reviewedCardIds, currentCard.id];
      setReviewedCardIds(nextIds);
      const remaining = deckQueue.slice(1);
      setDeckQueue(remaining);
      setDeckCardRevealed(false);

      if (remaining.length === 0) {
        await api.updateStudyAttempt(initialAttempt.id, {
          warmupResults: {
            completed: true,
            promptOutcomes,
            reviewedCardIds: nextIds,
          },
        });
        setStageIdx((i) => Math.min(stages.length - 1, i + 1));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit review");
    } finally {
      setSaving(false);
    }
  }

  async function handleRevealHint(stepIndex: number) {
    const next = stepState.map((st, idx) =>
      idx === stepIndex ? { ...st, hintShown: true } : st,
    );
    setStepState(next);
    await patchAttempt({ stepState: next });
  }

  async function handleToggleAi(checked: boolean) {
    setAiUsed(checked);
    await patchAttempt({ aiUsed: checked });
  }

  async function handleCompleteStep(stepIndex: number) {
    const spentMin = Math.max(
      1,
      stepState[stepIndex]?.minutes || Math.round(activeStepSeconds / 60) || 1,
    );
    const next = stepState.map((st, idx) =>
      idx === stepIndex ? { ...st, done: true, minutes: spentMin } : st,
    );
    setStepState(next);
    setActiveStepSeconds(0);
    await patchAttempt({ stepState: next });
    setStageIdx((i) => Math.min(stages.length - 1, i + 1));
  }

  async function handleSubmitProof() {
    const cleanUrl = deliverableUrl.trim();
    const cleanText = deliverableText.trim();
    if (delivType === "link" && !cleanUrl) {
      setError("Enter a link to your deliverable, or skip proof.");
      return;
    }
    if (delivType === "text" && !cleanText) {
      setError("Enter your solution/proof text, or skip proof.");
      return;
    }

    await patchAttempt({
      deliverable: {
        ...(cleanUrl ? { url: cleanUrl } : {}),
        ...(cleanText ? { text: cleanText } : {}),
      },
    });
    setProofSkipped(false);
    setProofUnlocked(true);
    if (!content.reference) {
      setStageIdx((i) => Math.min(stages.length - 1, i + 1));
    }
  }

  async function handleSkipProof() {
    await patchAttempt({ deliverable: null });
    setProofSkipped(true);
    setProofUnlocked(true);
    if (!content.reference) {
      setStageIdx((i) => Math.min(stages.length - 1, i + 1));
    }
  }

  async function handleSaveRubric() {
    if (
      rubricItems.length > 0 &&
      Object.keys(rubricScores).length < rubricItems.length
    ) {
      setError("Rate every rubric criterion before continuing.");
      return;
    }
    const serialized: StudyAttemptRubricScore[] = rubricItems.map((r, idx) => ({
      criterion: r.criterion,
      ...(r.skill ? { skill: r.skill } : {}),
      score: rubricScores[idx] ?? 1,
    }));
    await patchAttempt({
      rubricScores: serialized,
      confidenceAfter,
    });
    setStageIdx((i) => Math.min(stages.length - 1, i + 1));
  }

  async function handleAddQuickCard(e: React.FormEvent) {
    e.preventDefault();
    if (!quickFront.trim() || !quickBack.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.addStudySessionCards(session.id, {
        attemptId: initialAttempt.id,
        cards: [{ front: quickFront.trim(), back: quickBack.trim() }],
      });
      if (res.cardsCreatedTotal != null) {
        setCardsCreated(res.cardsCreatedTotal);
      } else {
        setCardsCreated((c) => c + res.added);
      }
      setQuickFront("");
      setQuickBack("");
      setCardFeedback(
        res.added > 0
          ? `Added to "${res.deckTitle}"`
          : "Duplicate front skipped",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add card");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddSuggestedSeeds() {
    setSaving(true);
    setError(null);
    try {
      const res = await api.addStudySessionCards(session.id, {
        attemptId: initialAttempt.id,
        useCardSeeds: true,
      });
      setSeedsAdded(true);
      if (res.cardsCreatedTotal != null) {
        setCardsCreated(res.cardsCreatedTotal);
      } else {
        setCardsCreated((c) => c + res.added);
      }
      setCardFeedback(
        `Added ${res.added} card${res.added === 1 ? "" : "s"} to "${res.deckTitle}"` +
          (res.duplicatesSkipped > 0
            ? ` (${res.duplicatesSkipped} duplicate${res.duplicatesSkipped === 1 ? "" : "s"} skipped)`
            : ""),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add suggested cards");
    } finally {
      setSaving(false);
    }
  }

  async function handleFinishSession() {
    setSaving(true);
    setError(null);
    try {
      const serializedRubric: StudyAttemptRubricScore[] | undefined =
        rubricItems.length > 0
          ? rubricItems.map((r, idx) => ({
              criterion: r.criterion,
              ...(r.skill ? { skill: r.skill } : {}),
              score: rubricScores[idx] ?? 1,
            }))
          : undefined;

      const res = await api.finishStudyAttempt(initialAttempt.id, {
        reflection: reflection.trim() || null,
        stepState,
        aiUsed,
        confidenceBefore,
        confidenceAfter,
        ...(serializedRubric ? { rubricScores: serializedRubric } : {}),
      });

      setLatestProgression(res.progression);
      setFinishSummary({
        minutesSpent: res.attempt.minutesSpent ?? session.minutes,
        xpEarned: res.xpEarned,
        habitCompleted: res.habitCompleted,
      });
      setStageIdx(stages.length - 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to finish session");
    } finally {
      setSaving(false);
    }
  }

  const stageLabel =
    currentStage.kind === "brief"
      ? "Brief"
      : currentStage.kind === "warmup"
        ? "Warm-up"
        : currentStage.kind === "step"
          ? `Step ${currentStage.index + 1} of ${content.steps.length}`
          : currentStage.kind === "proof"
            ? "Proof & Reference"
            : currentStage.kind === "rubric"
              ? "Self-Assessment"
              : currentStage.kind === "reflection"
                ? "Reflection & Cards"
                : "Summary";

  const finalRubricSolo = Object.values(rubricScores).filter(
    (s) => s === 2,
  ).length;

  return (
    <div className="space-y-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
      {/* Top sticky runner bar */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onExit(latestProgression)}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-medium sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            {currentStage.kind === "finish" ? "Done" : "Save & exit"}
          </button>

          <div className="min-w-0 text-right">
            <span className="font-data block text-[11px] uppercase tracking-wider opacity-60">
              {stageLabel}
            </span>
            <p className="truncate text-xs font-semibold sm:text-sm">
              {session.title}
            </p>
          </div>
        </div>

        <div
          className="h-1.5 w-full overflow-hidden rounded-full"
          style={{ background: "var(--color-surface-subtle)" }}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${progressPct}%`,
              background: "var(--color-accent)",
            }}
          />
        </div>
      </div>

      {isCheckpoint && currentStage.kind !== "finish" && (
        <div
          className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs"
          style={{
            background: "color-mix(in srgb, var(--color-expense) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--color-expense) 35%, var(--color-border))",
          }}
        >
          <ShieldAlert
            className="h-4 w-4 shrink-0"
            style={{ color: "var(--color-expense)" }}
          />
          <span className="font-medium">
            Checkpoint mode: materials hidden · keep AI off
          </span>
        </div>
      )}

      {/* STAGE A: BRIEF */}
      {currentStage.kind === "brief" && (
        <HoloCard className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <SessionKindBadge kind={session.kind} />
            <span className="font-data text-xs opacity-65">
              {session.minutes}m target
            </span>
            {session.phaseTitle && (
              <span className="text-xs opacity-55">· {session.phaseTitle}</span>
            )}
          </div>

          <section className="space-y-1.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider opacity-60">
              You&apos;ll be able to
            </h2>
            <ul className="space-y-1.5">
              {content.objectives.map((o, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <span className="font-data opacity-50">•</span>
                  <span>{o}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider opacity-60">
              Done when
            </h2>
            <ul className="space-y-1.5">
              {content.doneWhen.map((d, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs sm:text-sm"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px solid var(--color-border)",
                  }}
                >
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-65" />
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </section>

          {!isCheckpoint && materials.length > 0 && (
            <section className="space-y-1.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider opacity-60">
                Materials
              </h2>
              <div className="space-y-1.5">
                {materials.map((m) => {
                  const domain = extractUrlDomain(m.url);
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{m.title}</p>
                        <p className="font-data text-[11px] opacity-55">
                          {[m.role, m.scope, domain]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      {m.url && (
                        <a
                          href={m.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-accent-outline inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs"
                        >
                          Open
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider opacity-60">
                Confidence before starting
              </span>
              <span className="font-data text-xs opacity-60">
                {confidenceBefore}/5
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setConfidenceBefore(n)}
                  className={cn(
                    "font-data min-h-11 rounded-xl border text-sm font-semibold transition-colors",
                    confidenceBefore === n
                      ? "chip-active"
                      : "btn-accent-outline opacity-70",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </section>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleBriefContinue()}
            className="btn-accent min-h-11 w-full rounded-xl text-sm font-semibold"
          >
            {saving ? "Saving..." : "Begin"}
          </button>
        </HoloCard>
      )}

      {/* STAGE B: WARM-UP */}
      {currentStage.kind === "warmup" && (
        <HoloCard className="space-y-5">
          {promptCursor < prompts.length ? (
            <>
              <div className="flex items-center justify-between">
                <span className="font-data text-xs uppercase tracking-wider opacity-60">
                  Retrieval Prompt {promptCursor + 1}/{prompts.length}
                </span>
                <span className="font-data text-xs opacity-55">
                  {content.warmup?.minutes ?? 5}m warm-up
                </span>
              </div>

              <div className="py-2">
                <MarkdownContent content={prompts[promptCursor].q} />
              </div>

              {!promptRevealed ? (
                <div className="space-y-2">
                  <p className="text-center text-xs opacity-55">
                    Answer out loud or on scratch paper before revealing.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPromptRevealed(true)}
                    className="btn-accent inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold"
                  >
                    <Eye className="h-4 w-4" />
                    Reveal answer
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    className="rounded-xl p-3.5"
                    style={{
                      background: "var(--color-surface-subtle)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    <span className="font-data mb-1.5 block text-[10px] uppercase tracking-wider opacity-50">
                      Expected recall
                    </span>
                    <MarkdownContent content={prompts[promptCursor].a} />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handlePromptRate("missed")}
                      className="btn-accent-outline min-h-11 rounded-xl text-sm font-medium"
                      style={{ color: "var(--color-expense)" }}
                    >
                      Missed
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handlePromptRate("got_it")}
                      className="btn-accent min-h-11 rounded-xl text-sm font-semibold"
                    >
                      Got it
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : deckQueue[0] ? (
            <>
              <div className="flex items-center justify-between">
                <span className="font-data text-xs uppercase tracking-wider opacity-60">
                  Interleaved Deck Card ({deckQueue.length} left)
                </span>
                {deckQueue[0].deckTitle && (
                  <span className="text-xs opacity-55">
                    {deckQueue[0].deckTitle}
                  </span>
                )}
              </div>

              <div className="py-2">
                <MarkdownContent content={deckQueue[0].front} />
              </div>

              {!deckCardRevealed ? (
                <button
                  type="button"
                  onClick={() => setDeckCardRevealed(true)}
                  className="btn-accent inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold"
                >
                  <Eye className="h-4 w-4" />
                  Reveal card back
                </button>
              ) : (
                <div className="space-y-4">
                  <div
                    className="rounded-xl p-3.5"
                    style={{
                      background: "var(--color-surface-subtle)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    <MarkdownContent content={deckQueue[0].back} />
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { r: 1 as const, label: "Again", iv: deckQueue[0].intervals?.again },
                        { r: 2 as const, label: "Hard", iv: deckQueue[0].intervals?.hard },
                        { r: 3 as const, label: "Good", iv: deckQueue[0].intervals?.good },
                        { r: 4 as const, label: "Easy", iv: deckQueue[0].intervals?.easy },
                      ]
                    ).map((btn) => (
                      <button
                        key={btn.r}
                        type="button"
                        disabled={saving}
                        onClick={() => void handleRateWarmupCard(btn.r)}
                        className="btn-accent-outline flex min-h-12 flex-col items-center justify-center rounded-xl px-2 py-1.5"
                      >
                        <span className="text-xs font-semibold">{btn.label}</span>
                        {btn.iv && (
                          <span className="font-data text-[10px] opacity-55">
                            {btn.iv}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </HoloCard>
      )}

      {/* STAGE C: STEP */}
      {currentStage.kind === "step" &&
        (() => {
          const stepIdx = currentStage.index;
          const step = content.steps[stepIdx];
          if (!step) return null;
          const stState = stepState[stepIdx] ?? {
            done: false,
            minutes: 0,
            hintShown: false,
          };
          const linkedMats = !isCheckpoint
            ? (step.materials ?? [])
                .map((mIdx) => materials[mIdx])
                .filter(Boolean)
            : [];

          return (
            <HoloCard className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="font-data rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase"
                    style={{ background: "var(--color-accent-surface)" }}
                  >
                    {step.mode}
                  </span>
                  <span className="font-data text-xs opacity-55">
                    {step.minutes}m budget
                  </span>
                </div>

                <StepCountdownPanel
                  key={stepIdx}
                  stepIndex={stepIdx}
                  targetMinutes={step.minutes}
                  initialMinutesSpent={stState.minutes}
                  onTickElapsedSeconds={setActiveStepSeconds}
                />
              </div>

              <h2 className="text-lg font-bold leading-snug">{step.title}</h2>

              {!isCheckpoint && content.primer && (
                <div>
                  <button
                    type="button"
                    onClick={() => setPrimerOpen((v) => !v)}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium"
                    style={{
                      background: "var(--color-surface-subtle)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 opacity-70" />
                      Primer &amp; worked example
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        primerOpen && "rotate-180",
                      )}
                    />
                  </button>
                  {primerOpen && (
                    <div
                      className="mt-2 rounded-xl p-3.5"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <MarkdownContent content={content.primer} />
                    </div>
                  )}
                </div>
              )}

              <MarkdownContent content={step.body} />

              {linkedMats.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider opacity-55">
                    Step materials
                  </span>
                  {linkedMats.map((m) => (
                    <a
                      key={m.id}
                      href={m.url ?? undefined}
                      target={m.url ? "_blank" : undefined}
                      rel={m.url ? "noopener noreferrer" : undefined}
                      className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs transition-colors hover:bg-[var(--color-accent-surface)]"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{m.title}</p>
                        <p className="font-data text-[11px] opacity-55">
                          {[m.scope, extractUrlDomain(m.url)]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      {m.url && <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60" />}
                    </a>
                  ))}
                </div>
              )}

              {step.hint && (
                <div>
                  {!stState.hintShown ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleRevealHint(stepIdx)}
                      className="btn-accent-outline inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium"
                    >
                      <Lightbulb className="h-3.5 w-3.5" />
                      Show hint (recorded)
                    </button>
                  ) : (
                    <div
                      className="rounded-xl p-3"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <span className="font-data mb-1 block text-[10px] uppercase tracking-wider opacity-55">
                        Hint
                      </span>
                      <MarkdownContent content={step.hint} className="text-xs sm:text-sm" />
                    </div>
                  )}
                </div>
              )}

              <div
                className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                style={{
                  background: "var(--color-surface-subtle)",
                  border: "1px solid var(--color-border)",
                }}
              >
                <div>
                  <p className="text-xs font-medium">I used AI for this</p>
                  <p className="text-[11px] opacity-55">
                    Logged honestly on the attempt; never changes XP
                  </p>
                </div>
                <ToggleSwitch
                  checked={aiUsed}
                  onCheckedChange={(v) => void handleToggleAi(v)}
                  aria-label="I used AI for this"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                {stepIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => setStageIdx((i) => Math.max(0, i - 1))}
                    className="btn-accent-outline min-h-11 rounded-xl px-4 text-sm"
                  >
                    Back
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCompleteStep(stepIdx)}
                  className="btn-accent inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold"
                >
                  <Check className="h-4 w-4" />
                  {saving ? "Saving..." : "Done"}
                </button>
              </div>
            </HoloCard>
          );
        })()}

      {/* STAGE D: PROOF & REFERENCE */}
      {currentStage.kind === "proof" && (
        <HoloCard className="space-y-4">
          <h2 className="text-base font-bold">Proof of work</h2>

          {delivType !== "none" && content.deliverable && (
            <div className="space-y-3">
              <p className="text-sm opacity-80">{content.deliverable.prompt}</p>

              {delivType === "link" ? (
                <input
                  type="url"
                  value={deliverableUrl}
                  onChange={(e) => setDeliverableUrl(e.target.value)}
                  placeholder="https://github.com/... or gist/artifact link"
                  className="font-data h-10 w-full rounded-xl border bg-transparent px-3 text-sm outline-none focus:ring-2"
                  style={{ borderColor: "var(--color-border)" }}
                />
              ) : (
                <textarea
                  rows={6}
                  value={deliverableText}
                  onChange={(e) => setDeliverableText(e.target.value)}
                  placeholder="Paste your query, code, or written deliverable..."
                  className="font-data w-full rounded-xl border bg-transparent p-3 text-xs leading-relaxed outline-none focus:ring-2 sm:text-sm"
                  style={{ borderColor: "var(--color-border)" }}
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSubmitProof()}
                  className="btn-accent min-h-10 flex-1 rounded-xl px-4 text-sm font-semibold"
                >
                  {saving ? "Saving..." : "Submit proof (+5 XP)"}
                </button>
                {!proofUnlocked && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSkipProof()}
                    className="btn-accent-outline min-h-10 rounded-xl px-3.5 text-xs font-medium"
                  >
                    Skip proof
                  </button>
                )}
              </div>
            </div>
          )}

          {content.reference && (
            <div className="pt-2">
              {!proofUnlocked ? (
                <div
                  className="flex items-center gap-2.5 rounded-xl p-3.5 text-xs opacity-65"
                  style={{
                    background: "var(--color-surface-subtle)",
                    border: "1px dashed var(--color-border)",
                  }}
                >
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>
                    Reference model answer unlocks after you submit or skip
                    proof.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className="rounded-xl p-3.5"
                    style={{
                      background: "var(--color-surface-subtle)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-data text-[11px] font-semibold uppercase tracking-wider opacity-65">
                        Reference Answer
                      </span>
                      {proofSkipped && (
                        <span className="font-data text-[10px] opacity-55">
                          Proof skipped
                        </span>
                      )}
                    </div>
                    <MarkdownContent content={content.reference} />
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setStageIdx((i) => Math.min(stages.length - 1, i + 1))
                    }
                    className="btn-accent min-h-11 w-full rounded-xl text-sm font-semibold"
                  >
                    Continue to self-assessment
                  </button>
                </div>
              )}
            </div>
          )}
        </HoloCard>
      )}

      {/* STAGE E: SELF-ASSESSMENT */}
      {currentStage.kind === "rubric" && (
        <HoloCard className="space-y-5">
          <div>
            <h2 className="text-base font-bold">Self-assessment</h2>
            <p className="mt-0.5 text-xs opacity-60">
              Self-ratings calibrate readiness and never change XP.{" "}
              <strong>Solo</strong> = no notes, hints, or AI.
            </p>
          </div>

          {rubricItems.length > 0 && (
            <div className="space-y-3.5">
              {rubricItems.map((item, idx) => {
                const selected = rubricScores[idx];
                return (
                  <div
                    key={idx}
                    className="space-y-2.5 rounded-xl p-3"
                    style={{
                      background: "var(--color-surface-subtle)",
                      border: "1px solid var(--color-border)",
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <p className="text-sm font-medium">{item.criterion}</p>
                      {item.skill && (
                        <span className="font-data rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[10px] opacity-65">
                          {item.skill}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          {
                            score: 0 as const,
                            label: "Not yet",
                            desc: "Incomplete or major gaps",
                          },
                          {
                            score: 1 as const,
                            label: "With help",
                            desc: "Used notes, hints, or AI",
                          },
                          {
                            score: 2 as const,
                            label: "Solo",
                            desc: "No notes, hints, or AI",
                          },
                        ]
                      ).map((opt) => (
                        <button
                          key={opt.score}
                          type="button"
                          onClick={() =>
                            setRubricScores((prev) => ({
                              ...prev,
                              [idx]: opt.score,
                            }))
                          }
                          className={cn(
                            "flex flex-col items-start rounded-lg border p-2 text-left transition-colors",
                            selected === opt.score
                              ? "chip-active"
                              : "border-[var(--color-border)] opacity-70 hover:opacity-100",
                          )}
                        >
                          <span className="text-xs font-semibold">
                            {opt.label}
                          </span>
                          <span className="mt-0.5 text-[10px] leading-tight opacity-65">
                            {opt.desc}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider opacity-60">
                Confidence after
              </span>
              <span className="font-data text-xs opacity-60">
                {confidenceAfter}/5
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setConfidenceAfter(n)}
                  className={cn(
                    "font-data min-h-11 rounded-xl border text-sm font-semibold transition-colors",
                    confidenceAfter === n
                      ? "chip-active"
                      : "btn-accent-outline opacity-70",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveRubric()}
            className="btn-accent min-h-11 w-full rounded-xl text-sm font-semibold"
          >
            {saving ? "Saving..." : "Continue to reflection"}
          </button>
        </HoloCard>
      )}

      {/* STAGE F: REFLECTION & CARDS */}
      {currentStage.kind === "reflection" && (
        <HoloCard className="space-y-5">
          <div>
            <h2 className="text-base font-bold">Reflection &amp; flashcards</h2>
            {content.reflection && content.reflection.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs opacity-75">
                {content.reflection.map((prompt, idx) => (
                  <li key={idx}>{prompt}</li>
                ))}
              </ul>
            )}
          </div>

          <textarea
            rows={4}
            value={reflection}
            onChange={(e) => setReflection(e.target.value)}
            placeholder="Write a brief takeaway: what clicked, what broke, what to revisit..."
            className="w-full rounded-xl border bg-transparent p-3 text-sm outline-none focus:ring-2"
            style={{ borderColor: "var(--color-border)" }}
          />

          {/* Suggested card seeds */}
          {content.cardSeeds && content.cardSeeds.length > 0 && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <div>
                <p className="text-xs font-semibold">
                  {content.cardSeeds.length} suggested flashcard
                  {content.cardSeeds.length === 1 ? "" : "s"}
                </p>
                <p className="text-[11px] opacity-60">
                  Tagged <code className="font-data">s:{session.id.slice(0, 8)}</code>
                  {content.skills.length > 0
                    ? ` + ${content.skills.join(", ")}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={saving || seedsAdded}
                onClick={() => void handleAddSuggestedSeeds()}
                className="btn-accent-outline inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                {seedsAdded
                  ? "Suggested cards added"
                  : `Add the ${content.cardSeeds.length} suggested cards`}
              </button>
            </div>
          )}

          {/* Quick-add card */}
          <form
            onSubmit={handleAddQuickCard}
            className="space-y-2.5 rounded-xl p-3"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">+ Card quick-add</span>
              {cardsCreated > 0 && (
                <span className="font-data text-[11px] opacity-65">
                  {cardsCreated} added this session
                </span>
              )}
            </div>
            <input
              type="text"
              value={quickFront}
              onChange={(e) => setQuickFront(e.target.value)}
              placeholder="Front (question or prompt)"
              className="h-9 w-full rounded-lg border bg-transparent px-2.5 text-xs outline-none focus:ring-2 sm:text-sm"
              style={{ borderColor: "var(--color-border)" }}
            />
            <textarea
              rows={2}
              value={quickBack}
              onChange={(e) => setQuickBack(e.target.value)}
              placeholder="Back (concise answer)"
              className="w-full rounded-lg border bg-transparent p-2.5 text-xs outline-none focus:ring-2 sm:text-sm"
              style={{ borderColor: "var(--color-border)" }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] opacity-65">
                {cardFeedback ?? ""}
              </span>
              <button
                type="submit"
                disabled={saving || !quickFront.trim() || !quickBack.trim()}
                className="btn-accent-outline inline-flex min-h-9 items-center gap-1 rounded-lg px-3 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Add card
              </button>
            </div>
          </form>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleFinishSession()}
            className="btn-accent min-h-11 w-full rounded-xl text-sm font-semibold"
          >
            {saving ? "Finishing..." : "Finish session"}
          </button>
        </HoloCard>
      )}

      {/* STAGE G: FINISH SUMMARY */}
      {currentStage.kind === "finish" && (
        <HoloCard className="space-y-5">
          <div>
            <span className="font-data text-[11px] uppercase tracking-wider opacity-55">
              Session complete
            </span>
            <h2 className="mt-1 text-lg font-bold">{session.title}</h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <span className="block text-[11px] opacity-55">Duration</span>
              <p className="font-data mt-1 text-sm font-semibold">
                {finishSummary?.minutesSpent ?? session.minutes}m /{" "}
                {session.minutes}m
              </p>
            </div>

            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <span className="block text-[11px] opacity-55">Rubric</span>
              <p className="font-data mt-1 text-sm font-semibold">
                {rubricItems.length > 0
                  ? `${finalRubricSolo}/${rubricItems.length} Solo`
                  : "—"}
              </p>
            </div>

            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <span className="block text-[11px] opacity-55">Cards added</span>
              <p className="font-data mt-1 text-sm font-semibold">
                {cardsCreated}
              </p>
            </div>

            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <span className="block text-[11px] opacity-55">XP earned</span>
              <p
                className="font-data mt-1 text-sm font-semibold"
                style={{ color: "var(--color-income)" }}
              >
                +{finishSummary?.xpEarned ?? 20} XP
              </p>
            </div>
          </div>

          <p className="font-data text-xs opacity-65">
            Confidence: {confidenceBefore}/5 → {confidenceAfter}/5
            {finishSummary?.habitCompleted
              ? ` · Habit "${finishSummary.habitCompleted}" marked done`
              : ""}
          </p>

          <button
            type="button"
            onClick={() => onExit(latestProgression)}
            className="btn-accent min-h-11 w-full rounded-xl text-sm font-semibold"
          >
            Back to Study
          </button>
        </HoloCard>
      )}

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}
    </div>
  );
}

export function SessionRunner({
  sessionId,
  onExit,
}: {
  sessionId: string;
  onExit: (latestProgression?: StudyProgression) => void;
}) {
  const [loaded, setLoaded] = useState<{
    attempt: StudySessionAttemptItem;
    warmupDeckCards: StudyCardItem[];
    session: StudySessionItem;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .startOrResumeStudyAttempt(sessionId)
      .then((res) => {
        if (!active) return;
        setLoaded(res);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Failed to start session",
        );
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  if (loadError) {
    return (
      <HoloCard className="space-y-4">
        <p className="text-sm" style={{ color: "var(--color-expense)" }}>
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => onExit()}
          className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
        >
          Back
        </button>
      </HoloCard>
    );
  }

  if (!loaded || !loaded.session.content) {
    return (
      <div className="space-y-4">
        <ScanlineSkeleton className="h-12 rounded-xl" />
        <ScanlineSkeleton className="h-72 rounded-2xl" />
      </div>
    );
  }

  return (
    <SessionRunnerStages
      key={loaded.attempt.id}
      session={loaded.session}
      content={loaded.session.content}
      initialAttempt={loaded.attempt}
      initialWarmupDeckCards={loaded.warmupDeckCards}
      onExit={onExit}
    />
  );
}
