"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  BookOpen,
  CalendarClock,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  FolderOpen,
  Layers,
  Map as MapIcon,
  Plus,
  Shield,
  Sparkles,
  Upload,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { PageContainer } from "@/components/page-container";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { CardManagerView } from "@/components/study/card-manager-view";
import { MaterialsView } from "@/components/study/materials-view";
import {
  buildSheetContextFromPlan,
  PhaseMapView,
} from "@/components/study/phase-map-view";
import { ProgressRing } from "@/components/study/progress-ring";
import { ReviewScreen } from "@/components/study/review-screen";
import { SessionEditorDialog } from "@/components/study/session-editor-dialog";
import {
  SessionContentImportDialog,
  StudyPlanPackImportDialog,
} from "@/components/study/session-import-dialog";
import { SessionRunner } from "@/components/study/session-runner";
import {
  SessionSheet,
  type SessionSheetContext,
} from "@/components/study/session-sheet";
import {
  SessionKindBadge,
  StudyDeckDialog,
  StudyPlanDialog,
  type StudyPlanFormValues,
} from "@/components/study/study-dialogs";
import {
  api,
  apiPaths,
  peekCached,
  type Habit,
  type StudyDeckSummary,
  type StudyOverview,
  type StudyPlanItem,
  type StudyProgression,
  type StudySessionItem,
} from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { nextHabitColor } from "@/lib/habit-colors";
import { getHabitIconComponent } from "@/lib/habit-icons";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

type StudySubView =
  | { kind: "home" }
  | { kind: "phase-map"; planId: string }
  | { kind: "materials" }
  | { kind: "runner"; sessionId: string; returnTo?: StudySubView }
  | {
      kind: "review";
      title: string;
      deckId?: string;
      planId?: string;
      initialLevel: number;
    }
  | { kind: "deck-cards"; deckId: string };

export default function StudyPage() {
  const mode = useThemeStore((s) => s.mode);

  const [overview, setOverview] = useState<StudyOverview | null>(
    () => peekCached<StudyOverview>(apiPaths.studyOverview) ?? null,
  );
  const [habits, setHabits] = useState<Habit[]>(
    () => peekCached<Habit[]>(apiPaths.habits) ?? [],
  );
  const [loading, setLoading] = useState(
    () => peekCached(apiPaths.studyOverview) === undefined,
  );

  const [view, setView] = useState<StudySubView>({ kind: "home" });

  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<StudyPlanItem | null>(null);
  const [packImportOpen, setPackImportOpen] = useState(false);

  const [deckDialogOpen, setDeckDialogOpen] = useState(false);
  const [editingDeck, setEditingDeck] = useState<StudyDeckSummary | null>(null);
  const [deckDefaultPlanId, setDeckDefaultPlanId] = useState<string | null>(
    null,
  );

  // Home-level Session Sheet / Editor / Import
  const [homeSheetSessionId, setHomeSheetSessionId] = useState<string | null>(
    null,
  );
  const [homeEditingSession, setHomeEditingSession] =
    useState<StudySessionItem | null>(null);
  const [homeImportSession, setHomeImportSession] =
    useState<StudySessionItem | null>(null);

  const prevLevelRef = useRef<number | null>(
    overview?.progression.level ?? null,
  );
  const [levelUpPulse, setLevelUpPulse] = useState(false);

  const triggerLevelCheck = useCallback((nextLevel: number) => {
    if (prevLevelRef.current !== null && nextLevel > prevLevelRef.current) {
      setLevelUpPulse(true);
      window.setTimeout(() => setLevelUpPulse(false), 2600);
    }
    prevLevelRef.current = nextLevel;
  }, []);

  const loadData = useCallback(
    async (options?: {
      silent?: boolean;
      nextProgression?: StudyProgression;
    }) => {
      if (options?.nextProgression) {
        triggerLevelCheck(options.nextProgression.level);
      }
      const showSkeleton =
        !options?.silent && peekCached(apiPaths.studyOverview) === undefined;
      if (showSkeleton) setLoading(true);
      try {
        const [ov, hb] = await Promise.all([
          api.getStudyOverview(),
          api.getHabits().catch(() => [] as Habit[]),
        ]);
        triggerLevelCheck(ov.progression.level);
        setOverview(ov);
        if (hb.length > 0) setHabits(hb);
      } finally {
        if (showSkeleton) setLoading(false);
      }
    },
    [triggerLevelCheck],
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getStudyOverview(),
      api.getHabits().catch(() => [] as Habit[]),
    ])
      .then(([ov, hb]) => {
        if (!active) return;
        triggerLevelCheck(ov.progression.level);
        setOverview(ov);
        if (hb.length > 0) setHabits(hb);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [triggerLevelCheck]);

  async function handleSavePlan(values: StudyPlanFormValues) {
    const payload = {
      title: values.title,
      goal: values.goal,
      targetDate: values.targetDate || null,
      color: values.color,
      icon: values.icon,
      linkedHabitId: values.linkedHabitId || null,
      schedule: values.schedule,
    };
    if (editingPlan) {
      await api.updateStudyPlan(editingPlan.id, payload);
    } else {
      await api.createStudyPlan(payload);
    }
    await loadData({ silent: true });
  }

  async function handleExportPlanPack(planId: string) {
    const pack = await api.exportStudyPlanPack(planId);
    const planTitle =
      ((pack.plan as { title?: string } | undefined)?.title ?? "study-plan")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "study-plan";
    const blob = new Blob([JSON.stringify(pack, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${planTitle}-pack.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleArchivePlan(planId: string) {
    await api.updateStudyPlan(planId, { archive: true });
    if (view.kind === "phase-map" && view.planId === planId) {
      setView({ kind: "home" });
    }
    await loadData({ silent: true });
  }

  async function handleSaveDeck(data: {
    title: string;
    planId: string | null;
    completionHabitId: string | null;
    newPerDay: number;
  }) {
    if (editingDeck) {
      await api.updateStudyDeck(editingDeck.id, data);
    } else {
      await api.createStudyDeck(data);
    }
    await loadData({ silent: true });
  }

  async function handleDeleteDeck(deckId: string) {
    await api.deleteStudyDeck(deckId);
    if (view.kind === "deck-cards" && view.deckId === deckId) {
      setView({ kind: "home" });
    }
    await loadData({ silent: true });
  }

  function findSheetContextById(sessionId: string): SessionSheetContext | null {
    if (!overview) return null;
    for (const pl of overview.plans) {
      for (const ph of pl.phases) {
        const found = ph.sessions.find((s) => s.id === sessionId);
        if (found) {
          return buildSheetContextFromPlan(pl, ph, found);
        }
      }
    }
    return null;
  }

  const homeSheetContext = homeSheetSessionId
    ? findSheetContextById(homeSheetSessionId)
    : null;

  if (view.kind === "runner") {
    const returnTarget = view.returnTo ?? { kind: "home" };
    return (
      <PageContainer className="pb-8 lg:max-w-3xl">
        <SessionRunner
          sessionId={view.sessionId}
          onExit={(latestProg) => {
            setView(returnTarget);
            void loadData({ silent: true, nextProgression: latestProg });
          }}
        />
      </PageContainer>
    );
  }

  if (view.kind === "materials") {
    return (
      <PageContainer className="pb-8 lg:max-w-4xl">
        <MaterialsView
          onBack={() => setView({ kind: "home" })}
          onChanged={() => void loadData({ silent: true })}
          onOpenSession={(sessionId) => {
            setView({ kind: "home" });
            setHomeSheetSessionId(sessionId);
          }}
        />
      </PageContainer>
    );
  }

  if (view.kind === "review") {
    return (
      <PageContainer className="pb-8 lg:max-w-4xl">
        <ReviewScreen
          title={view.title}
          deckId={view.deckId}
          planId={view.planId}
          initialLevel={view.initialLevel}
          onExit={(latestProg) => {
            setView({ kind: "home" });
            void loadData({ silent: true, nextProgression: latestProg });
          }}
        />
      </PageContainer>
    );
  }

  const activePlan =
    view.kind === "phase-map"
      ? (overview?.plans.find((p) => p.id === view.planId) ?? null)
      : null;

  const activeDeck =
    view.kind === "deck-cards"
      ? (overview?.decks.find((d) => d.id === view.deckId) ?? null)
      : null;

  if (view.kind === "phase-map" && activePlan) {
    return (
      <PageContainer className="pb-8 lg:max-w-4xl">
        <PhaseMapView
          plan={activePlan}
          onBack={() => setView({ kind: "home" })}
          onEditPlan={() => {
            setEditingPlan(activePlan);
            setPlanDialogOpen(true);
          }}
          onExportPack={handleExportPlanPack}
          onStartReview={() =>
            setView({
              kind: "review",
              title: activePlan.title,
              planId: activePlan.id,
              initialLevel: overview?.progression.level ?? 1,
            })
          }
          onStartSessionRunner={(sessionId) =>
            setView({
              kind: "runner",
              sessionId,
              returnTo: { kind: "phase-map", planId: activePlan.id },
            })
          }
          onManageDeck={(deckId) => setView({ kind: "deck-cards", deckId })}
          onNewDeckForPlan={() => {
            setEditingDeck(null);
            setDeckDefaultPlanId(activePlan.id);
            setDeckDialogOpen(true);
          }}
          onRefresh={(nextProg) =>
            loadData({ silent: true, nextProgression: nextProg })
          }
        />

        <StudyPlanDialog
          open={planDialogOpen}
          onOpenChange={(o) => {
            setPlanDialogOpen(o);
            if (!o) setEditingPlan(null);
          }}
          plan={editingPlan}
          habits={habits}
          defaultColor={nextHabitColor(overview?.plans.length ?? 0)}
          onSave={handleSavePlan}
          onArchive={handleArchivePlan}
          onExportPack={handleExportPlanPack}
        />

        <StudyDeckDialog
          open={deckDialogOpen}
          onOpenChange={(o) => {
            setDeckDialogOpen(o);
            if (!o) {
              setEditingDeck(null);
              setDeckDefaultPlanId(null);
            }
          }}
          deck={editingDeck}
          plans={overview?.plans ?? []}
          defaultPlanId={deckDefaultPlanId}
          onSave={handleSaveDeck}
          onDelete={handleDeleteDeck}
        />
      </PageContainer>
    );
  }

  if (view.kind === "deck-cards" && activeDeck) {
    return (
      <PageContainer className="pb-8 lg:max-w-4xl">
        <CardManagerView
          deck={activeDeck}
          onBack={() => setView({ kind: "home" })}
          onEditDeck={() => {
            setEditingDeck(activeDeck);
            setDeckDialogOpen(true);
          }}
          onStartReview={() =>
            setView({
              kind: "review",
              title: activeDeck.title,
              deckId: activeDeck.id,
              initialLevel: overview?.progression.level ?? 1,
            })
          }
          onCardsChanged={() => loadData({ silent: true })}
        />

        <StudyDeckDialog
          open={deckDialogOpen}
          onOpenChange={(o) => {
            setDeckDialogOpen(o);
            if (!o) setEditingDeck(null);
          }}
          deck={editingDeck}
          plans={overview?.plans ?? []}
          onSave={handleSaveDeck}
          onDelete={handleDeleteDeck}
        />
      </PageContainer>
    );
  }

  const prog = overview?.progression;
  const xpPct =
    prog && prog.nextLevelXp > 0
      ? Math.min(
          100,
          Math.round((prog.currentLevelXp / prog.nextLevelXp) * 100),
        )
      : 0;
  const totalCardsToReview =
    overview?.decks.reduce((sum, d) => sum + d.cardsToReview, 0) ?? 0;

  return (
    <PageContainer className="pb-8 lg:max-w-5xl">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        {/* Header */}
        <header className="mb-5 flex items-center justify-between gap-3 sm:mb-6">
          <button
            type="button"
            aria-label="Open Materials library"
            onClick={() => setView({ kind: "materials" })}
            className="btn-accent-outline inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium"
          >
            <BookOpen className="h-4 w-4" />
            <span className="hidden sm:inline">Materials</span>
            {overview && overview.materialsCount > 0 && (
              <span className="font-data opacity-65">
                {overview.materialsCount}
              </span>
            )}
          </button>

          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Study
            </h1>
            {!loading && overview && (
              <p className="mt-0.5 text-xs opacity-50 sm:text-sm">
                {totalCardsToReview > 0
                  ? `${totalCardsToReview} card${
                      totalCardsToReview === 1 ? "" : "s"
                    } ready today`
                  : "Flashcards caught up today"}
              </p>
            )}
          </div>

          <button
            type="button"
            aria-label="New study plan"
            onClick={() => {
              setEditingPlan(null);
              setPlanDialogOpen(true);
            }}
            className="btn-accent flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-95"
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} />
          </button>
        </header>

        {loading || !overview || !prog ? (
          <div className="space-y-4">
            <ScanlineSkeleton className="h-24 rounded-2xl" />
            <ScanlineSkeleton className="h-44 rounded-2xl" />
            <ScanlineSkeleton className="h-36 rounded-2xl" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Progression Bar */}
            <motion.div
              animate={
                levelUpPulse ? { scale: [1, 1.018, 1] } : { scale: 1 }
              }
              transition={{ duration: 0.55, ease: "easeOut" }}
            >
              <HoloCard
                style={
                  levelUpPulse
                    ? { borderColor: "var(--color-income)" }
                    : undefined
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="font-data flex h-11 min-w-14 items-center justify-center rounded-xl bg-[var(--color-accent)] px-3 text-sm font-bold text-[var(--color-on-accent)]">
                      LVL {prog.level}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-data text-sm font-semibold">
                          {prog.totalXp} XP
                        </span>
                        {levelUpPulse && (
                          <span
                            className="inline-flex items-center gap-1 text-xs font-semibold"
                            style={{ color: "var(--color-income)" }}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Level up
                          </span>
                        )}
                      </div>
                      <p className="font-data text-xs opacity-55">
                        {prog.currentLevelXp}/{prog.nextLevelXp} XP to level{" "}
                        {prog.level + 1}
                        {prog.todayXp > 0 ? ` · +${prog.todayXp} today` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      className="font-data inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                      style={{
                        background: "var(--color-surface-subtle)",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <Flame
                        className="h-4 w-4"
                        style={{
                          color: prog.studiedToday
                            ? "#f59e0b"
                            : "var(--color-inverse)",
                          opacity: prog.studiedToday ? 1 : 0.45,
                        }}
                      />
                      <span>{prog.streak}d streak</span>
                      {prog.floorDayToday && (
                        <span title="Floor day active — streak protected">
                          <Shield className="h-3.5 w-3.5 opacity-70" />
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  className="mt-3.5 h-2 w-full overflow-hidden rounded-full"
                  style={{ background: "var(--color-surface-subtle)" }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-500 ease-out"
                    style={{
                      width: `${xpPct}%`,
                      background: levelUpPulse
                        ? "var(--color-income)"
                        : "var(--color-accent)",
                    }}
                  />
                </div>
              </HoloCard>
            </motion.div>

            {/* Study Plans Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold uppercase tracking-wider opacity-60">
                  Study Plans
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPackImportOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium opacity-70 hover:opacity-100"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import pack
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlan(null);
                      setPlanDialogOpen(true);
                    }}
                    className="text-xs font-medium opacity-70 hover:opacity-100"
                  >
                    + New plan
                  </button>
                </div>
              </div>

              {overview.plans.length === 0 ? (
                <HoloCard className="p-7 text-center">
                  <p className="text-sm opacity-65">
                    No active study plans yet. Create a plan or import a plan
                    pack JSON.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlan(null);
                        setPlanDialogOpen(true);
                      }}
                      className="btn-accent inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium"
                    >
                      <Plus className="h-4 w-4" />
                      Create study plan
                    </button>
                    <button
                      type="button"
                      onClick={() => setPackImportOpen(true)}
                      className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium"
                    >
                      <Upload className="h-4 w-4" />
                      Import plan pack
                    </button>
                  </div>
                </HoloCard>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                  {overview.plans.map((plan) => {
                    const planColor = getReadableItemColor(plan.color, mode);

                    return (
                      <HoloCard key={plan.id} className="flex flex-col gap-3.5">
                        {/* Top row: Progress ring + Title + Phase map button */}
                        <div className="flex items-start gap-3.5">
                          <ProgressRing
                            value={plan.completedSessions}
                            max={Math.max(1, plan.totalSessions)}
                            size={52}
                            color={planColor}
                          >
                            {React.createElement(
                              getHabitIconComponent(plan.icon),
                              {
                                className: "h-5 w-5",
                                style: { color: planColor },
                              },
                            )}
                          </ProgressRing>

                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() =>
                                setView({ kind: "phase-map", planId: plan.id })
                              }
                              className="group flex w-full items-center justify-between gap-2 text-left"
                            >
                              <h3 className="truncate text-base font-bold sm:text-lg">
                                {plan.title}
                              </h3>
                              <ChevronRight className="h-4 w-4 shrink-0 opacity-45 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
                            </button>

                            <p className="mt-0.5 truncate text-xs opacity-65">
                              {plan.currentPhase
                                ? `Phase ${plan.currentPhase.order} · ${plan.currentPhase.title}`
                                : plan.totalPhases > 0
                                  ? "All phases cleared"
                                  : "No phases added yet"}
                            </p>

                            <p className="font-data mt-1 text-[11px] opacity-50">
                              {plan.completedSessions}/{plan.totalSessions} done ·{" "}
                              {plan.sessionsDone14d} in 14d
                            </p>
                          </div>
                        </div>

                        {/* Next Session Card: title, minutes, first objective, schedule slot */}
                        {plan.nextSession ? (
                          <button
                            type="button"
                            onClick={() =>
                              setHomeSheetSessionId(plan.nextSession!.id)
                            }
                            className="flex w-full flex-col gap-1.5 rounded-xl p-3 text-left transition-colors hover:bg-[var(--color-accent-surface)]"
                            style={{
                              background: "var(--color-surface-subtle)",
                              border: "1px solid var(--color-border)",
                            }}
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-data text-[10px] uppercase tracking-wider opacity-55">
                                  {plan.nextSession.inProgressAttemptId
                                    ? "Resume session"
                                    : "Next session"}
                                </span>
                                <span className="font-data inline-flex items-center gap-1 text-[11px] opacity-65">
                                  <Clock className="h-3 w-3" />
                                  {plan.nextSession.minutes}m
                                </span>
                                {plan.nextScheduleLabel && (
                                  <span className="font-data inline-flex items-center gap-1 rounded bg-[var(--color-surface)] px-1.5 py-0.5 text-[10px] font-semibold">
                                    <CalendarClock className="h-3 w-3 opacity-70" />
                                    {plan.nextScheduleLabel}
                                  </span>
                                )}
                              </div>
                              <SessionKindBadge kind={plan.nextSession.kind} />
                            </div>

                            <p className="truncate text-sm font-semibold">
                              {plan.nextSession.title}
                            </p>

                            {(plan.nextSession.firstObjective ||
                              plan.nextSession.details) && (
                              <p className="line-clamp-2 text-xs opacity-65">
                                {plan.nextSession.firstObjective ??
                                  plan.nextSession.details}
                              </p>
                            )}
                          </button>
                        ) : plan.currentPhase?.awaitingCheckpoint ? (
                          <button
                            type="button"
                            onClick={() =>
                              setView({ kind: "phase-map", planId: plan.id })
                            }
                            className="flex w-full items-center justify-between gap-3 rounded-xl p-3 text-left"
                            style={{
                              background: `color-mix(in srgb, ${planColor} 12%, transparent)`,
                              border: `1px solid ${planColor}`,
                            }}
                          >
                            <div className="flex items-center gap-2.5">
                              <Crown
                                className="h-4 w-4 shrink-0"
                                style={{ color: planColor }}
                              />
                              <div>
                                <span className="font-data block text-[10px] uppercase tracking-wider opacity-70">
                                  Boss checkpoint
                                </span>
                                <p className="text-sm font-semibold">
                                  {plan.currentPhase.title} (+100 XP)
                                </p>
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 opacity-70" />
                          </button>
                        ) : null}

                        {/* Action buttons: Phase map + Review N cards */}
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setView({ kind: "phase-map", planId: plan.id })
                            }
                            className="btn-accent-outline inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium"
                          >
                            <MapIcon className="h-3.5 w-3.5" />
                            Phase map
                          </button>

                          <button
                            type="button"
                            disabled={plan.cardsToReview === 0}
                            onClick={() =>
                              setView({
                                kind: "review",
                                title: plan.title,
                                planId: plan.id,
                                initialLevel: prog.level,
                              })
                            }
                            className={cn(
                              "inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium",
                              plan.cardsToReview > 0
                                ? "btn-accent"
                                : "btn-accent-outline opacity-55",
                            )}
                          >
                            <Layers className="h-3.5 w-3.5" />
                            Review {plan.cardsToReview} cards
                          </button>
                        </div>
                      </HoloCard>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Flashcard Decks Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold uppercase tracking-wider opacity-60">
                  Flashcard Decks
                </h2>
                <div className="flex items-center gap-3">
                  {totalCardsToReview > 0 && overview.decks.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setView({
                          kind: "review",
                          title: "All Decks",
                          initialLevel: prog.level,
                        })
                      }
                      className="font-data text-xs font-semibold underline underline-offset-2"
                    >
                      Review all ({totalCardsToReview})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDeck(null);
                      setDeckDefaultPlanId(null);
                      setDeckDialogOpen(true);
                    }}
                    className="text-xs font-medium opacity-70 hover:opacity-100"
                  >
                    + New deck
                  </button>
                </div>
              </div>

              {overview.decks.length === 0 ? (
                <HoloCard className="p-6 text-center">
                  <p className="text-sm opacity-65">
                    No flashcard decks yet. Create one or import your Anki
                    plain-text export.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDeck(null);
                      setDeckDefaultPlanId(null);
                      setDeckDialogOpen(true);
                    }}
                    className="btn-accent-outline mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create deck
                  </button>
                </HoloCard>
              ) : (
                <div className="space-y-2.5">
                  {overview.decks.map((deck) => (
                    <HoloCard
                      key={deck.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-semibold sm:text-base">
                            {deck.title}
                          </h3>
                          {deck.planTitle && (
                            <span className="rounded-md bg-[var(--color-surface-subtle)] px-2 py-0.5 text-[11px] opacity-65">
                              {deck.planTitle}
                            </span>
                          )}
                        </div>
                        <p className="font-data mt-1 text-xs opacity-60">
                          {deck.reviewsDue} due · {deck.newLeft} new today ·{" "}
                          {deck.totalCards} total
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setView({ kind: "deck-cards", deckId: deck.id })
                          }
                          className="btn-accent-outline inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs sm:flex-initial"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          Cards
                        </button>
                        <button
                          type="button"
                          disabled={deck.cardsToReview === 0}
                          onClick={() =>
                            setView({
                              kind: "review",
                              title: deck.title,
                              deckId: deck.id,
                              initialLevel: prog.level,
                            })
                          }
                          className={cn(
                            "inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:flex-initial",
                            deck.cardsToReview > 0
                              ? "btn-accent"
                              : "btn-accent-outline opacity-55",
                          )}
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Review {deck.cardsToReview}
                        </button>
                      </div>
                    </HoloCard>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </motion.div>

      <StudyPlanDialog
        open={planDialogOpen}
        onOpenChange={(o) => {
          setPlanDialogOpen(o);
          if (!o) setEditingPlan(null);
        }}
        plan={editingPlan}
        habits={habits}
        defaultColor={nextHabitColor(overview?.plans.length ?? 0)}
        onSave={handleSavePlan}
        onArchive={handleArchivePlan}
        onExportPack={handleExportPlanPack}
      />

      <StudyPlanPackImportDialog
        open={packImportOpen}
        onOpenChange={setPackImportOpen}
        onImported={async () => {
          await loadData({ silent: true });
        }}
      />

      <StudyDeckDialog
        open={deckDialogOpen}
        onOpenChange={(o) => {
          setDeckDialogOpen(o);
          if (!o) {
            setEditingDeck(null);
            setDeckDefaultPlanId(null);
          }
        }}
        deck={editingDeck}
        plans={overview?.plans ?? []}
        habits={habits}
        defaultPlanId={deckDefaultPlanId}
        onSave={handleSaveDeck}
        onDelete={handleDeleteDeck}
      />

      <SessionSheet
        context={homeSheetContext}
        open={homeSheetContext !== null}
        onOpenChange={(o) => {
          if (!o) setHomeSheetSessionId(null);
        }}
        onStartSession={(sess) =>
          setView({
            kind: "runner",
            sessionId: sess.id,
            returnTo: { kind: "home" },
          })
        }
        onQuickComplete={async (sessionId, notes) => {
          const res = await api.completeStudySession(sessionId, notes);
          await loadData({ silent: true, nextProgression: res.progression });
          return res;
        }}
        onAddStructure={async (sessionId) => {
          await api.updateStudySession(sessionId, { applyTemplate: true });
          await loadData({ silent: true });
        }}
        onEditSession={(sess) => {
          setHomeSheetSessionId(null);
          setHomeEditingSession(sess);
        }}
        onOpenImportContent={(sess) => {
          setHomeSheetSessionId(null);
          setHomeImportSession(sess);
        }}
      />

      <SessionEditorDialog
        open={homeEditingSession !== null}
        onOpenChange={(o) => {
          if (!o) setHomeEditingSession(null);
        }}
        session={homeEditingSession}
        phaseId={null}
        onSaved={async () => {
          await loadData({ silent: true });
        }}
        onDeleted={async () => {
          await loadData({ silent: true });
        }}
      />

      <SessionContentImportDialog
        session={homeImportSession}
        open={homeImportSession !== null}
        onOpenChange={(o) => {
          if (!o) setHomeImportSession(null);
        }}
        onImported={async (updated) => {
          await loadData({ silent: true });
          setHomeSheetSessionId(updated.id);
        }}
      />
    </PageContainer>
  );
}
