import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Card as PrismaCard,
  Prisma,
  StudyMaterial,
  StudySessionAttempt,
} from '@prisma/client';
import { createEmptyCard, fsrs, Rating, type Card as FsrsCard } from 'ts-fsrs';
import {
  addDaysToDateKey,
  formatDateKeyUtc,
  parseDateKey,
} from '../common/date.utils';
import { PrismaService } from '../prisma.service';
import { exportCardsText, parseCardsImport } from './anki-format.utils';
import {
  AddSessionCardsDto,
  CompleteStudySessionDto,
  CreateCardDto,
  CreateDeckDto,
  CreateFixSessionDto,
  CreateStudyMaterialDto,
  CreateStudyPhaseDto,
  CreateStudyPlanDto,
  CreateStudySessionDto,
  FinishStudyAttemptDto,
  ImportCardsDto,
  ImportSessionContentDto,
  STUDY_SESSION_KINDS,
  type StudySessionKind,
  UpdateCardDto,
  UpdateDeckDto,
  UpdateStudyAttemptDto,
  UpdateStudyMaterialDto,
  UpdateStudyPhaseDto,
  UpdateStudyPlanDto,
  UpdateStudySessionDto,
} from './dto/study.dto';
import {
  mergeSessionContentV1,
  STUDY_MATERIAL_KINDS,
  STUDY_SESSION_MATERIAL_ROLES,
  type StudyMaterialKind,
  type StudyPlanSchedule,
  type StudySessionContentV1,
  type StudySessionMaterialRole,
  validatePlanSchedule,
  validateSessionContentSafe,
  validateSessionContentV1,
} from './session-content.validator';
import { buildKindTemplateContent } from './session-templates';
import {
  CHECKPOINT_SOLO_THRESHOLD,
  computeLevelProgress,
  computePhaseCheckpointReadiness,
  computeStudyStreak,
  computeStudyXp,
  DAILY_REVIEW_XP_CAP,
  evaluatePhases,
  formatFsrsInterval,
  formatNextPlanScheduleLabel,
  hasSubmittedDeliverable,
  parseRubricScores,
  XP_DELIVERABLE_BONUS,
  XP_PER_CHECKPOINT,
  XP_PER_REVIEW,
  XP_PER_SESSION,
} from './study-progression.utils';
import {
  dateKeyInTimezone,
  dayBoundsUtcForTimezone,
  normalizeTimezone,
} from './study-timezone.utils';

export interface CardIntervalLabels {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

interface NormalizedSessionMaterialInput {
  materialId?: string;
  title?: string;
  url?: string | null;
  kind?: StudyMaterialKind;
  source?: string | null;
  minutes?: number | null;
  notes?: string | null;
  role: StudySessionMaterialRole;
  scope: string | null;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

@Injectable()
export class StudyService {
  private readonly scheduler = fsrs();

  constructor(private readonly prisma: PrismaService) {}

  private async getUserTimezoneContext(userId: string, now = new Date()) {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { timezone: true },
    });
    const timezone = normalizeTimezone(settings?.timezone);
    const todayKey = dateKeyInTimezone(now, timezone);
    const { startUtc: todayStartUtc, endUtc: todayEndUtc } =
      dayBoundsUtcForTimezone(todayKey, timezone);

    return {
      timezone,
      todayKey,
      todayStartUtc,
      todayEndUtc,
    };
  }

  private parseStoredContent(raw: unknown): StudySessionContentV1 | null {
    if (raw === null || raw === undefined) return null;
    const res = validateSessionContentSafe(raw);
    if (res.valid) return res.content;
    return isPlainRecord(raw)
      ? (raw as unknown as StudySessionContentV1)
      : null;
  }

  private parseStoredSchedule(raw: unknown): StudyPlanSchedule | null {
    if (!isPlainRecord(raw)) return null;
    try {
      return validatePlanSchedule(raw);
    } catch {
      return null;
    }
  }

  private formatAttemptSummary(attempt: StudySessionAttempt) {
    const scores = parseRubricScores(attempt.rubricScores);
    const rubricSummary =
      scores.length > 0
        ? {
            solo: scores.filter((s) => s.score === 2).length,
            withHelp: scores.filter((s) => s.score === 1).length,
            notYet: scores.filter((s) => s.score === 0).length,
            total: scores.length,
          }
        : null;

    const stepState = Array.isArray(attempt.stepState) ? attempt.stepState : [];
    const hintsUsed = stepState.filter(
      (st) => isPlainRecord(st) && st.hintShown === true,
    ).length;

    return {
      id: attempt.id,
      sessionId: attempt.sessionId,
      startedAt: attempt.startedAt.toISOString(),
      finishedAt: attempt.finishedAt ? attempt.finishedAt.toISOString() : null,
      status: attempt.status,
      minutesSpent: attempt.minutesSpent,
      stepState,
      warmupResults: isPlainRecord(attempt.warmupResults)
        ? attempt.warmupResults
        : null,
      aiUsed: attempt.aiUsed,
      deliverable: isPlainRecord(attempt.deliverable)
        ? attempt.deliverable
        : null,
      deliverableSubmitted: hasSubmittedDeliverable(attempt.deliverable),
      rubricScores: scores.length > 0 ? scores : null,
      rubricSummary,
      hintsUsed,
      confidenceBefore: attempt.confidenceBefore,
      confidenceAfter: attempt.confidenceAfter,
      reflection: attempt.reflection,
      cardsCreated: attempt.cardsCreated,
    };
  }

  private formatSessionMaterialLink(link: {
    id: string;
    materialId: string;
    role: string;
    scope: string | null;
    order: number;
    material: StudyMaterial;
  }) {
    return {
      id: link.id,
      materialId: link.materialId,
      role: link.role as StudySessionMaterialRole,
      scope: link.scope,
      order: link.order,
      title: link.material.title,
      url: link.material.url,
      kind: link.material.kind as StudyMaterialKind,
      source: link.material.source,
      minutes: link.material.minutes,
      notes: link.material.notes,
      archivedAt: link.material.archivedAt
        ? link.material.archivedAt.toISOString()
        : null,
    };
  }

  private toFsrsCard(card: PrismaCard): FsrsCard {
    return {
      due: card.due,
      stability: card.stability,
      difficulty: card.difficulty,
      elapsed_days: card.elapsed_days,
      scheduled_days: card.scheduled_days,
      learning_steps: card.learning_steps,
      reps: card.reps,
      lapses: card.lapses,
      state: card.state,
      last_review: card.last_review ?? undefined,
    };
  }

  private computeIntervals(card: PrismaCard, now: Date): CardIntervalLabels {
    const record = this.scheduler.repeat(this.toFsrsCard(card), now);
    return {
      again: formatFsrsInterval(now, record[Rating.Again].card.due),
      hard: formatFsrsInterval(now, record[Rating.Hard].card.due),
      good: formatFsrsInterval(now, record[Rating.Good].card.due),
      easy: formatFsrsInterval(now, record[Rating.Easy].card.due),
    };
  }

  private formatCardResponse(
    card: PrismaCard,
    options?: { includeIntervalsAt?: Date; deckTitle?: string },
  ) {
    return {
      id: card.id,
      deckId: card.deckId,
      deckTitle: options?.deckTitle,
      front: card.front,
      back: card.back,
      tags: card.tags,
      due: card.due.toISOString(),
      stability: card.stability,
      difficulty: card.difficulty,
      elapsed_days: card.elapsed_days,
      scheduled_days: card.scheduled_days,
      learning_steps: card.learning_steps,
      reps: card.reps,
      lapses: card.lapses,
      state: card.state,
      last_review: card.last_review ? card.last_review.toISOString() : null,
      suspended: card.suspended,
      createdAt: card.createdAt.toISOString(),
      intervals: options?.includeIntervalsAt
        ? this.computeIntervals(card, options.includeIntervalsAt)
        : undefined,
    };
  }

  private async markHabitCompletedForDate(
    userId: string,
    habitId: string,
    todayKey: string,
  ): Promise<string | null> {
    const habit = await this.prisma.habit.findUnique({
      where: { id: habitId },
      select: {
        id: true,
        userId: true,
        name: true,
        targetCount: true,
        archivedAt: true,
      },
    });

    if (!habit || habit.userId !== userId || habit.archivedAt !== null) {
      return null;
    }

    const completedDate = parseDateKey(todayKey);
    const existing = await this.prisma.habitLog.findUnique({
      where: {
        habitId_completedDate: {
          habitId: habit.id,
          completedDate,
        },
      },
    });

    if (!existing) {
      await this.prisma.habitLog.create({
        data: {
          habitId: habit.id,
          completedDate,
          count: habit.targetCount,
        },
      });
    } else if (existing.count < habit.targetCount) {
      await this.prisma.habitLog.update({
        where: { id: existing.id },
        data: { count: habit.targetCount },
      });
    }

    await this.prisma.task.updateMany({
      where: {
        userId,
        habitId: habit.id,
        date: completedDate,
        completedAt: null,
      },
      data: {
        status: 'done',
        completedAt: new Date(),
      },
    });

    return habit.name;
  }

  async getProgression(userId: string, now = new Date()) {
    const { timezone, todayKey } = await this.getUserTimezoneContext(
      userId,
      now,
    );

    const [
      reviewLogs,
      finishedAttempts,
      legacyCompletedSessions,
      passedCheckpoints,
      floorCheckins,
    ] = await Promise.all([
      this.prisma.reviewLog.findMany({
        where: { card: { deck: { userId } } },
        select: { rating: true, reviewedAt: true },
      }),
      this.prisma.studySessionAttempt.findMany({
        where: {
          status: 'finished',
          finishedAt: { not: null },
          session: { phase: { plan: { userId } } },
        },
        select: { finishedAt: true, deliverable: true },
      }),
      this.prisma.studySession.findMany({
        where: {
          phase: { plan: { userId } },
          completedAt: { not: null },
          attempts: { none: { status: 'finished' } },
        },
        select: { completedAt: true },
      }),
      this.prisma.studyPhase.findMany({
        where: {
          plan: { userId },
          endsWithCheckpoint: true,
          checkpointPassedAt: { not: null },
        },
        select: { checkpointPassedAt: true },
      }),
      this.prisma.dailyCheckin.findMany({
        where: { userId, floorDay: true },
        select: { date: true },
      }),
    ]);

    const reviewsByDate = new Map<string, number>();
    const studiedDateKeys = new Set<string>();
    let todayReviews = 0;
    let todayPassedReviews = 0;

    for (const log of reviewLogs) {
      const dateKey = dateKeyInTimezone(log.reviewedAt, timezone);
      if (dateKey > todayKey) continue;
      reviewsByDate.set(dateKey, (reviewsByDate.get(dateKey) ?? 0) + 1);
      studiedDateKeys.add(dateKey);
      if (dateKey === todayKey) {
        todayReviews += 1;
        if (log.rating >= 2) {
          todayPassedReviews += 1;
        }
      }
    }

    let validFinishedAttempts = 0;
    let deliverableBonusesCount = 0;
    let todaySessionXp = 0;

    for (const att of finishedAttempts) {
      if (!att.finishedAt) continue;
      const dateKey = dateKeyInTimezone(att.finishedAt, timezone);
      if (dateKey > todayKey) continue;
      validFinishedAttempts += 1;
      const withDeliv = hasSubmittedDeliverable(att.deliverable);
      if (withDeliv) deliverableBonusesCount += 1;
      studiedDateKeys.add(dateKey);
      if (dateKey === todayKey) {
        todaySessionXp +=
          XP_PER_SESSION + (withDeliv ? XP_DELIVERABLE_BONUS : 0);
      }
    }

    let validLegacySessions = 0;
    for (const sess of legacyCompletedSessions) {
      if (!sess.completedAt) continue;
      const dateKey = dateKeyInTimezone(sess.completedAt, timezone);
      if (dateKey > todayKey) continue;
      validLegacySessions += 1;
      studiedDateKeys.add(dateKey);
      if (dateKey === todayKey) {
        todaySessionXp += XP_PER_SESSION;
      }
    }

    let validCheckpoints = 0;
    let todayCheckpoints = 0;
    for (const cp of passedCheckpoints) {
      if (!cp.checkpointPassedAt) continue;
      const dateKey = dateKeyInTimezone(cp.checkpointPassedAt, timezone);
      if (dateKey > todayKey) continue;
      validCheckpoints += 1;
      if (dateKey === todayKey) {
        todayCheckpoints += 1;
      }
    }

    const floorDateKeys = new Set(
      floorCheckins.map((c) => formatDateKeyUtc(c.date)),
    );

    const xpBreakdown = computeStudyXp({
      reviewsByDate,
      completedSessionsCount: validFinishedAttempts + validLegacySessions,
      deliverableBonusesCount,
      passedCheckpointsCount: validCheckpoints,
    });
    const levelInfo = computeLevelProgress(xpBreakdown.totalXp);
    const streak = computeStudyStreak({
      todayKey,
      studiedDateKeys,
      floorDateKeys,
    });

    const todayReviewXp = Math.min(
      todayReviews * XP_PER_REVIEW,
      DAILY_REVIEW_XP_CAP,
    );
    const todayXp =
      todayReviewXp + todaySessionXp + todayCheckpoints * XP_PER_CHECKPOINT;

    const todayRetention =
      todayReviews > 0
        ? Math.round((todayPassedReviews / todayReviews) * 100)
        : null;

    return {
      ...xpBreakdown,
      ...levelInfo,
      streak,
      todayReviews,
      todayRetention,
      todayReviewXp,
      todayXp,
      studiedToday: studiedDateKeys.has(todayKey),
      floorDayToday: floorDateKeys.has(todayKey),
    };
  }

  private async computeDeckSummaries(
    userId: string,
    todayStartUtc: Date,
    todayEndUtc: Date,
  ) {
    const [decks, cards, todayNewLogs] = await Promise.all([
      this.prisma.deck.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: {
          plan: { select: { id: true, title: true } },
          completionHabit: {
            select: {
              id: true,
              name: true,
              color: true,
              icon: true,
              archivedAt: true,
            },
          },
        },
      }),
      this.prisma.card.findMany({
        where: { deck: { userId } },
        select: {
          deckId: true,
          state: true,
          due: true,
          suspended: true,
        },
      }),
      this.prisma.reviewLog.findMany({
        where: {
          card: { deck: { userId } },
          state: 0,
          reviewedAt: { gte: todayStartUtc, lte: todayEndUtc },
        },
        select: {
          cardId: true,
          card: { select: { deckId: true } },
        },
      }),
    ]);

    const cardStatsByDeck = new Map<
      string,
      {
        totalCards: number;
        suspendedCards: number;
        reviewsDue: number;
        newAvailable: number;
      }
    >();

    for (const c of cards) {
      const cur = cardStatsByDeck.get(c.deckId) ?? {
        totalCards: 0,
        suspendedCards: 0,
        reviewsDue: 0,
        newAvailable: 0,
      };
      cur.totalCards += 1;
      if (c.suspended) {
        cur.suspendedCards += 1;
      } else if (c.state === 0) {
        cur.newAvailable += 1;
      } else if (c.due.getTime() <= todayEndUtc.getTime()) {
        cur.reviewsDue += 1;
      }
      cardStatsByDeck.set(c.deckId, cur);
    }

    const introducedByDeck = new Map<string, Set<string>>();
    for (const log of todayNewLogs) {
      const deckId = log.card.deckId;
      const set = introducedByDeck.get(deckId) ?? new Set<string>();
      set.add(log.cardId);
      introducedByDeck.set(deckId, set);
    }

    return decks.map((deck) => {
      const stats = cardStatsByDeck.get(deck.id) ?? {
        totalCards: 0,
        suspendedCards: 0,
        reviewsDue: 0,
        newAvailable: 0,
      };
      const introducedToday = introducedByDeck.get(deck.id)?.size ?? 0;
      const newLeft = Math.min(
        stats.newAvailable,
        Math.max(0, deck.newPerDay - introducedToday),
      );
      return {
        id: deck.id,
        title: deck.title,
        planId: deck.planId,
        planTitle: deck.plan?.title ?? null,
        completionHabitId:
          deck.completionHabit && deck.completionHabit.archivedAt === null
            ? deck.completionHabitId
            : null,
        completionHabit:
          deck.completionHabit && deck.completionHabit.archivedAt === null
            ? {
                id: deck.completionHabit.id,
                name: deck.completionHabit.name,
                color: deck.completionHabit.color,
                icon: deck.completionHabit.icon,
              }
            : null,
        newPerDay: deck.newPerDay,
        createdAt: deck.createdAt.toISOString(),
        totalCards: stats.totalCards,
        suspendedCards: stats.suspendedCards,
        reviewsDue: stats.reviewsDue,
        newAvailable: stats.newAvailable,
        newIntroducedToday: introducedToday,
        newLeft,
        cardsToReview: stats.reviewsDue + newLeft,
      };
    });
  }

  async getOverview(userId: string) {
    const now = new Date();
    const { timezone, todayKey, todayStartUtc, todayEndUtc } =
      await this.getUserTimezoneContext(userId, now);
    const windowStartKey = addDaysToDateKey(todayKey, -13);

    const [plans, progression, deckSummaries, materialsCount] =
      await Promise.all([
        this.prisma.studyPlan.findMany({
          where: { userId, archivedAt: null },
          orderBy: { createdAt: 'asc' },
          include: {
            linkedHabit: {
              select: { id: true, name: true, color: true, icon: true },
            },
            phases: {
              orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
              include: {
                sessions: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    materials: {
                      orderBy: { order: 'asc' },
                      include: { material: true },
                    },
                    attempts: {
                      orderBy: { startedAt: 'desc' },
                    },
                  },
                },
              },
            },
          },
        }),
        this.getProgression(userId, now),
        this.computeDeckSummaries(userId, todayStartUtc, todayEndUtc),
        this.prisma.studyMaterial.count({
          where: { userId, archivedAt: null },
        }),
      ]);

    const formattedPlans = plans.map((plan) => {
      const evaluated = evaluatePhases(plan.phases);
      const currentEval =
        evaluated.find((p) => p.unlocked && !p.isComplete) ?? null;

      let totalSessions = 0;
      let completedSessions = 0;
      let sessionsDone14d = 0;
      let completedPlanSessionToday = false;

      for (const ep of evaluated) {
        totalSessions += ep.totalSessions;
        completedSessions += ep.completedSessions;
        for (const sess of ep.phase.sessions) {
          if (sess.completedAt) {
            const completedKey = dateKeyInTimezone(sess.completedAt, timezone);
            if (completedKey >= windowStartKey && completedKey <= todayKey) {
              sessionsDone14d += 1;
            }
            if (completedKey === todayKey) {
              completedPlanSessionToday = true;
            }
          }
          for (const att of sess.attempts) {
            if (att.status === 'finished' && att.finishedAt) {
              if (dateKeyInTimezone(att.finishedAt, timezone) === todayKey) {
                completedPlanSessionToday = true;
              }
            }
          }
        }
      }

      const schedule = this.parseStoredSchedule(plan.schedule);
      const nextScheduleLabel = formatNextPlanScheduleLabel(
        schedule,
        now,
        timezone,
        completedPlanSessionToday,
      );

      let nextSession: {
        id: string;
        phaseId: string;
        phaseTitle: string;
        order: number;
        title: string;
        details: string | null;
        kind: string;
        minutes: number;
        firstObjective: string | null;
        inProgressAttemptId: string | null;
      } | null = null;

      if (currentEval) {
        const candidate = currentEval.phase.sessions.find(
          (s) => s.completedAt === null,
        );
        if (candidate) {
          const parsedContent = this.parseStoredContent(candidate.content);
          const inProg = candidate.attempts.find(
            (a) => a.status === 'in_progress',
          );
          nextSession = {
            id: candidate.id,
            phaseId: currentEval.phase.id,
            phaseTitle: currentEval.phase.title,
            order: candidate.order,
            title: candidate.title,
            details: candidate.details,
            kind: candidate.kind,
            minutes: candidate.minutes,
            firstObjective: parsedContent?.objectives?.[0] ?? null,
            inProgressAttemptId: inProg?.id ?? null,
          };
        }
      }

      const planDecks = deckSummaries.filter((d) => d.planId === plan.id);
      const reviewsDue = planDecks.reduce((sum, d) => sum + d.reviewsDue, 0);
      const newLeft = planDecks.reduce((sum, d) => sum + d.newLeft, 0);

      return {
        id: plan.id,
        title: plan.title,
        goal: plan.goal,
        targetDate: plan.targetDate ? formatDateKeyUtc(plan.targetDate) : null,
        color: plan.color,
        icon: plan.icon,
        schedule,
        nextScheduleLabel,
        linkedHabitId: plan.linkedHabitId,
        linkedHabit: plan.linkedHabit,
        createdAt: plan.createdAt.toISOString(),
        totalPhases: evaluated.length,
        completedPhases: evaluated.filter((e) => e.isComplete).length,
        totalSessions,
        completedSessions,
        sessionsDone14d,
        reviewsDue,
        newLeft,
        cardsToReview: reviewsDue + newLeft,
        currentPhase: currentEval
          ? {
              id: currentEval.phase.id,
              title: currentEval.phase.title,
              order: currentEval.phase.order,
              awaitingCheckpoint: currentEval.awaitingCheckpoint,
            }
          : null,
        nextSession,
        decks: planDecks,
        phases: evaluated.map((ep) => {
          const sessionsWithContent = ep.phase.sessions.map((s) => ({
            raw: s,
            content: this.parseStoredContent(s.content),
          }));

          const readiness = computePhaseCheckpointReadiness({
            sessions: sessionsWithContent.map((sc) => ({
              id: sc.raw.id,
              kind: sc.raw.kind,
              content: sc.content,
              attempts: sc.raw.attempts.map((a) => ({
                id: a.id,
                status: a.status,
                finishedAt: a.finishedAt,
                rubricScores: a.rubricScores,
              })),
            })),
            threshold: CHECKPOINT_SOLO_THRESHOLD,
          });

          const canPassCheckpoint =
            ep.awaitingCheckpoint && readiness.hasQualifyingCheckpointAttempt;

          return {
            id: ep.phase.id,
            planId: plan.id,
            title: ep.phase.title,
            order: ep.phase.order,
            endsWithCheckpoint: ep.phase.endsWithCheckpoint,
            checkpointPassedAt: ep.phase.checkpointPassedAt
              ? ep.phase.checkpointPassedAt.toISOString()
              : null,
            status: ep.status,
            unlocked: ep.unlocked,
            isComplete: ep.isComplete,
            awaitingCheckpoint: ep.awaitingCheckpoint,
            canPassCheckpoint,
            checkpointReadiness: readiness,
            totalSessions: ep.totalSessions,
            completedSessions: ep.completedSessions,
            sessions: sessionsWithContent.map(({ raw: s, content }) => {
              const inProg = s.attempts.find((a) => a.status === 'in_progress');
              return {
                id: s.id,
                phaseId: ep.phase.id,
                order: s.order,
                title: s.title,
                details: s.details,
                kind: s.kind,
                minutes: s.minutes,
                content,
                completedAt: s.completedAt ? s.completedAt.toISOString() : null,
                notes: s.notes,
                inProgressAttemptId: inProg?.id ?? null,
                materials: s.materials.map((m) =>
                  this.formatSessionMaterialLink(m),
                ),
                attempts: s.attempts.map((a) => this.formatAttemptSummary(a)),
              };
            }),
          };
        }),
      };
    });

    return {
      today: todayKey,
      timezone,
      progression,
      materialsCount,
      plans: formattedPlans,
      decks: deckSummaries,
    };
  }

  private async assertValidLinkedHabit(
    userId: string,
    linkedHabitId?: string | null,
  ) {
    if (!linkedHabitId) return;
    const habit = await this.prisma.habit.findUnique({
      where: { id: linkedHabitId },
      select: { userId: true },
    });
    if (!habit || habit.userId !== userId) {
      throw new BadRequestException('Invalid linked habit');
    }
  }

  async createPlan(userId: string, dto: CreateStudyPlanDto) {
    await this.assertValidLinkedHabit(userId, dto.linkedHabitId);
    const schedule =
      dto.schedule !== undefined ? validatePlanSchedule(dto.schedule) : null;

    const plan = await this.prisma.studyPlan.create({
      data: {
        userId,
        title: dto.title.trim(),
        goal: dto.goal?.trim() ?? '',
        targetDate: dto.targetDate ? parseDateKey(dto.targetDate) : null,
        color: dto.color ?? '#00ffff',
        icon: dto.icon ?? 'graduation-cap',
        linkedHabitId: dto.linkedHabitId ?? null,
        schedule:
          schedule === null
            ? Prisma.DbNull
            : (schedule as unknown as Prisma.InputJsonValue),
      },
    });
    return {
      ...plan,
      schedule,
      targetDate: plan.targetDate ? formatDateKeyUtc(plan.targetDate) : null,
      createdAt: plan.createdAt.toISOString(),
    };
  }

  async updatePlan(userId: string, planId: string, dto: UpdateStudyPlanDto) {
    const existing = await this.prisma.studyPlan.findUnique({
      where: { id: planId },
    });
    if (!existing) throw new NotFoundException('Study plan not found');
    if (existing.userId !== userId) throw new ForbiddenException();

    if (dto.linkedHabitId !== undefined) {
      await this.assertValidLinkedHabit(userId, dto.linkedHabitId);
    }

    const validatedSchedule =
      dto.schedule !== undefined
        ? validatePlanSchedule(dto.schedule)
        : undefined;

    const updated = await this.prisma.studyPlan.update({
      where: { id: planId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        goal: dto.goal !== undefined ? dto.goal.trim() : undefined,
        targetDate:
          dto.targetDate !== undefined
            ? dto.targetDate
              ? parseDateKey(dto.targetDate)
              : null
            : undefined,
        color: dto.color,
        icon: dto.icon,
        linkedHabitId:
          dto.linkedHabitId !== undefined ? dto.linkedHabitId : undefined,
        schedule:
          validatedSchedule !== undefined
            ? validatedSchedule === null
              ? Prisma.DbNull
              : (validatedSchedule as unknown as Prisma.InputJsonValue)
            : undefined,
        archivedAt:
          dto.archive !== undefined
            ? dto.archive
              ? new Date()
              : null
            : undefined,
      },
    });

    return {
      ...updated,
      schedule: this.parseStoredSchedule(updated.schedule),
      targetDate: updated.targetDate
        ? formatDateKeyUtc(updated.targetDate)
        : null,
      archivedAt: updated.archivedAt ? updated.archivedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async createPhase(userId: string, planId: string, dto: CreateStudyPhaseDto) {
    const plan = await this.prisma.studyPlan.findUnique({
      where: { id: planId },
      include: { phases: { select: { order: true } } },
    });
    if (!plan) throw new NotFoundException('Study plan not found');
    if (plan.userId !== userId) throw new ForbiddenException();

    const maxOrder = plan.phases.reduce(
      (max, p) => (p.order > max ? p.order : max),
      0,
    );
    const phase = await this.prisma.studyPhase.create({
      data: {
        planId,
        title: dto.title.trim(),
        order: dto.order ?? maxOrder + 1,
        endsWithCheckpoint: dto.endsWithCheckpoint ?? false,
      },
    });
    return phase;
  }

  async updatePhase(userId: string, phaseId: string, dto: UpdateStudyPhaseDto) {
    const phase = await this.prisma.studyPhase.findUnique({
      where: { id: phaseId },
      include: { plan: { select: { userId: true } } },
    });
    if (!phase) throw new NotFoundException('Phase not found');
    if (phase.plan.userId !== userId) throw new ForbiddenException();

    return this.prisma.studyPhase.update({
      where: { id: phaseId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        order: dto.order,
        endsWithCheckpoint: dto.endsWithCheckpoint,
        checkpointPassedAt: dto.endsWithCheckpoint === false ? null : undefined,
      },
    });
  }

  async deletePhase(userId: string, phaseId: string) {
    const phase = await this.prisma.studyPhase.findUnique({
      where: { id: phaseId },
      include: { plan: { select: { userId: true } } },
    });
    if (!phase) throw new NotFoundException('Phase not found');
    if (phase.plan.userId !== userId) throw new ForbiddenException();

    await this.prisma.studyPhase.delete({ where: { id: phaseId } });
  }

  async passCheckpoint(userId: string, phaseId: string) {
    const phase = await this.prisma.studyPhase.findUnique({
      where: { id: phaseId },
      include: {
        plan: {
          include: {
            phases: {
              orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
              include: {
                sessions: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    attempts: {
                      orderBy: { startedAt: 'desc' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!phase) throw new NotFoundException('Phase not found');
    if (phase.plan.userId !== userId) throw new ForbiddenException();
    if (!phase.endsWithCheckpoint) {
      throw new BadRequestException('This phase does not have a checkpoint');
    }

    const evaluated = evaluatePhases(phase.plan.phases);
    const targetEval = evaluated.find((e) => e.phase.id === phaseId);
    if (!targetEval || !targetEval.unlocked) {
      throw new BadRequestException(
        'Unlock this phase before passing its checkpoint',
      );
    }
    if (targetEval.completedSessions < targetEval.totalSessions) {
      throw new BadRequestException(
        'Complete all sessions in this phase before passing the checkpoint',
      );
    }

    const readiness = computePhaseCheckpointReadiness({
      sessions: targetEval.phase.sessions.map((s) => ({
        id: s.id,
        kind: s.kind,
        content: this.parseStoredContent(s.content),
        attempts: s.attempts.map((a) => ({
          id: a.id,
          status: a.status,
          finishedAt: a.finishedAt,
          rubricScores: a.rubricScores,
        })),
      })),
      threshold: CHECKPOINT_SOLO_THRESHOLD,
    });

    if (!readiness.hasQualifyingCheckpointAttempt) {
      throw new BadRequestException(
        `Checkpoint requires a finished checkpoint attempt with at least ${Math.round(CHECKPOINT_SOLO_THRESHOLD * 100)}% Solo criteria and none rated Not yet`,
      );
    }

    const now = new Date();
    const updated = phase.checkpointPassedAt
      ? phase
      : await this.prisma.studyPhase.update({
          where: { id: phaseId },
          data: { checkpointPassedAt: now },
        });

    const progression = await this.getProgression(userId, now);
    return {
      phase: {
        id: updated.id,
        checkpointPassedAt: updated.checkpointPassedAt?.toISOString() ?? null,
      },
      progression,
    };
  }

  async createFixSession(
    userId: string,
    phaseId: string,
    dto: CreateFixSessionDto,
  ) {
    const phase = await this.prisma.studyPhase.findUnique({
      where: { id: phaseId },
      include: {
        plan: { select: { userId: true } },
        sessions: {
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          include: { attempts: true },
        },
      },
    });
    if (!phase) throw new NotFoundException('Phase not found');
    if (phase.plan.userId !== userId) throw new ForbiddenException();

    let skills = Array.from(
      new Set((dto.skills ?? []).map((s) => s.trim()).filter(Boolean)),
    );
    if (skills.length === 0) {
      const readiness = computePhaseCheckpointReadiness({
        sessions: phase.sessions.map((s) => ({
          id: s.id,
          kind: s.kind,
          content: this.parseStoredContent(s.content),
          attempts: s.attempts.map((a) => ({
            id: a.id,
            status: a.status,
            finishedAt: a.finishedAt,
            rubricScores: a.rubricScores,
          })),
        })),
      });
      skills = readiness.failedAttemptWeakSkills;
    }

    const minutes = dto.minutes ?? 60;
    const content = buildKindTemplateContent('rebuild', {
      minutes,
      prefillSkills: skills,
    });

    const maxOrder = phase.sessions.reduce(
      (max, s) => (s.order > max ? s.order : max),
      0,
    );

    const defaultTitle =
      skills.length > 0
        ? `Rebuild: ${skills.slice(0, 3).join(', ')}`
        : 'Rebuild: Fix checkpoint gaps';

    const created = await this.prisma.studySession.create({
      data: {
        phaseId,
        order: maxOrder + 1,
        title: dto.title?.trim() ? dto.title.trim() : defaultTitle,
        kind: 'rebuild',
        minutes,
        details:
          skills.length > 0
            ? `Targeted rebuild for weak skills: ${skills.join(', ')}`
            : 'Targeted rebuild to close checkpoint gaps',
        content: content as unknown as Prisma.InputJsonValue,
      },
    });

    return this.getSessionDetail(userId, created.id);
  }

  private collectPhaseSkillsExcluding(
    sessions: ReadonlyArray<{ id: string; content: unknown }>,
    excludeSessionId?: string,
  ): string[] {
    const skills: string[] = [];
    const seen = new Set<string>();
    for (const s of sessions) {
      if (excludeSessionId && s.id === excludeSessionId) continue;
      const parsed = this.parseStoredContent(s.content);
      if (!parsed) continue;
      for (const sk of parsed.skills ?? []) {
        const clean = sk.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          skills.push(clean);
        }
      }
      for (const rb of parsed.rubric ?? []) {
        const clean = rb.skill?.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          skills.push(clean);
        }
      }
    }
    return skills;
  }

  private normalizeSessionMaterialsInput(
    rawList: ReadonlyArray<Record<string, unknown>>,
  ): NormalizedSessionMaterialInput[] {
    return rawList.map((item, idx) => {
      const roleRaw =
        typeof item.role === 'string'
          ? item.role.trim().toLowerCase()
          : 'required';
      if (
        !(STUDY_SESSION_MATERIAL_ROLES as readonly string[]).includes(roleRaw)
      ) {
        throw new BadRequestException(
          `materials[${idx}].role must be "required" or "optional"`,
        );
      }
      const scope =
        typeof item.scope === 'string' && item.scope.trim()
          ? item.scope.trim().slice(0, 200)
          : null;

      if (typeof item.materialId === 'string' && item.materialId.trim()) {
        return {
          materialId: item.materialId.trim(),
          role: roleRaw as StudySessionMaterialRole,
          scope,
        };
      }

      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const kind =
        typeof item.kind === 'string' ? item.kind.trim().toLowerCase() : '';
      if (!title || title.length > 300) {
        throw new BadRequestException(
          `materials[${idx}] requires materialId or a title (max 300 chars)`,
        );
      }
      if (!(STUDY_MATERIAL_KINDS as readonly string[]).includes(kind)) {
        throw new BadRequestException(
          `materials[${idx}].kind must be one of: ${STUDY_MATERIAL_KINDS.join(', ')}`,
        );
      }

      const url =
        typeof item.url === 'string' && item.url.trim()
          ? item.url.trim().slice(0, 2000)
          : null;
      const source =
        typeof item.source === 'string' && item.source.trim()
          ? item.source.trim().slice(0, 200)
          : null;
      const notes =
        typeof item.notes === 'string' && item.notes.trim()
          ? item.notes.trim().slice(0, 8000)
          : null;

      let minutes: number | null = null;
      if (item.minutes !== undefined && item.minutes !== null) {
        if (
          typeof item.minutes !== 'number' ||
          !Number.isInteger(item.minutes) ||
          item.minutes < 1 ||
          item.minutes > 6000
        ) {
          throw new BadRequestException(
            `materials[${idx}].minutes must be a positive integer`,
          );
        }
        minutes = item.minutes;
      }

      return {
        title,
        url,
        kind: kind as StudyMaterialKind,
        source,
        minutes,
        notes,
        role: roleRaw as StudySessionMaterialRole,
        scope,
      };
    });
  }

  private async upsertLibraryMaterialTx(
    tx: Prisma.TransactionClient,
    userId: string,
    input: {
      title: string;
      url?: string | null;
      kind: StudyMaterialKind;
      source?: string | null;
      minutes?: number | null;
      notes?: string | null;
    },
    matchByTitleWhenUrlNull = true,
  ): Promise<StudyMaterial> {
    const title = input.title.trim();
    const url = input.url?.trim() ? input.url.trim() : null;
    const source = input.source?.trim() ? input.source.trim() : null;
    const notes = input.notes?.trim() ? input.notes.trim() : null;
    const minutes = input.minutes ?? null;

    let existing: StudyMaterial | null = null;
    if (url) {
      existing = await tx.studyMaterial.findFirst({
        where: { userId, url },
      });
    } else if (matchByTitleWhenUrlNull) {
      existing = await tx.studyMaterial.findFirst({
        where: {
          userId,
          url: null,
          title: { equals: title, mode: 'insensitive' },
        },
        orderBy: { createdAt: 'asc' },
      });
    }

    if (existing) {
      return tx.studyMaterial.update({
        where: { id: existing.id },
        data: {
          title,
          kind: input.kind,
          ...(input.source !== undefined ? { source } : {}),
          ...(input.minutes !== undefined ? { minutes } : {}),
          ...(input.notes !== undefined ? { notes } : {}),
          archivedAt: null,
        },
      });
    }

    return tx.studyMaterial.create({
      data: {
        userId,
        title,
        url,
        kind: input.kind,
        source,
        minutes,
        notes,
      },
    });
  }

  private async replaceSessionMaterialsTx(
    tx: Prisma.TransactionClient,
    userId: string,
    sessionId: string,
    inputs: ReadonlyArray<NormalizedSessionMaterialInput>,
  ): Promise<number> {
    await tx.studySessionMaterial.deleteMany({ where: { sessionId } });

    const resolvedLinks: Array<{
      materialId: string;
      role: StudySessionMaterialRole;
      scope: string | null;
    }> = [];
    const seenIds = new Set<string>();

    for (const item of inputs) {
      let materialId = item.materialId;
      if (materialId) {
        const found = await tx.studyMaterial.findUnique({
          where: { id: materialId },
          select: { id: true, userId: true },
        });
        if (!found || found.userId !== userId) {
          throw new BadRequestException(`Material ${materialId} not found`);
        }
      } else {
        const mat = await this.upsertLibraryMaterialTx(tx, userId, {
          title: item.title!,
          url: item.url,
          kind: item.kind!,
          source: item.source,
          minutes: item.minutes,
          notes: item.notes,
        });
        materialId = mat.id;
      }

      if (seenIds.has(materialId)) {
        const existingIdx = resolvedLinks.findIndex(
          (l) => l.materialId === materialId,
        );
        if (existingIdx >= 0) {
          resolvedLinks[existingIdx] = {
            materialId,
            role: item.role,
            scope: item.scope,
          };
        }
        continue;
      }
      seenIds.add(materialId);
      resolvedLinks.push({
        materialId,
        role: item.role,
        scope: item.scope,
      });
    }

    if (resolvedLinks.length > 0) {
      await tx.studySessionMaterial.createMany({
        data: resolvedLinks.map((link, order) => ({
          sessionId,
          materialId: link.materialId,
          role: link.role,
          scope: link.scope,
          order,
        })),
      });
    }

    return resolvedLinks.length;
  }

  async getSessionDetail(userId: string, sessionId: string) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        materials: {
          orderBy: { order: 'asc' },
          include: { material: true },
        },
        attempts: {
          orderBy: { startedAt: 'desc' },
        },
        phase: {
          include: {
            plan: {
              include: {
                phases: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    sessions: {
                      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    const plan = session.phase.plan;
    if (plan.userId !== userId) throw new ForbiddenException();

    const evaluated = evaluatePhases(plan.phases);
    const phaseEval = evaluated.find((e) => e.phase.id === session.phaseId);
    const inProg = session.attempts.find((a) => a.status === 'in_progress');

    return {
      id: session.id,
      phaseId: session.phaseId,
      phaseTitle: session.phase.title,
      planId: plan.id,
      planTitle: plan.title,
      planGoal: plan.goal,
      unlocked: phaseEval?.unlocked ?? true,
      order: session.order,
      title: session.title,
      details: session.details,
      kind: session.kind,
      minutes: session.minutes,
      content: this.parseStoredContent(session.content),
      completedAt: session.completedAt
        ? session.completedAt.toISOString()
        : null,
      notes: session.notes,
      inProgressAttemptId: inProg?.id ?? null,
      materials: session.materials.map((m) =>
        this.formatSessionMaterialLink(m),
      ),
      attempts: session.attempts.map((a) => this.formatAttemptSummary(a)),
    };
  }

  async createSession(
    userId: string,
    phaseId: string,
    dto: CreateStudySessionDto,
  ) {
    const phase = await this.prisma.studyPhase.findUnique({
      where: { id: phaseId },
      include: {
        plan: { select: { userId: true } },
        sessions: { select: { id: true, order: true, content: true } },
      },
    });
    if (!phase) throw new NotFoundException('Phase not found');
    if (phase.plan.userId !== userId) throw new ForbiddenException();

    const maxOrder = phase.sessions.reduce(
      (max, s) => (s.order > max ? s.order : max),
      0,
    );
    const minutes = dto.minutes ?? 60;
    const normalizedMaterials = dto.materials
      ? this.normalizeSessionMaterialsInput(dto.materials)
      : undefined;

    const phaseSkills = this.collectPhaseSkillsExcluding(phase.sessions);

    const createdId = await this.prisma.$transaction(async (tx) => {
      const created = await tx.studySession.create({
        data: {
          phaseId,
          order: dto.order ?? maxOrder + 1,
          title: dto.title.trim(),
          kind: dto.kind,
          minutes,
          details: dto.details?.trim() ? dto.details.trim() : null,
        },
      });

      let matCount = 0;
      if (normalizedMaterials) {
        matCount = await this.replaceSessionMaterialsTx(
          tx,
          userId,
          created.id,
          normalizedMaterials,
        );
      }

      let finalContent: StudySessionContentV1 | null = null;
      if (dto.content === null) {
        finalContent = null;
      } else if (dto.content !== undefined) {
        finalContent = validateSessionContentV1(dto.content, {
          sessionMinutes: minutes,
          materialsCount: matCount,
        }).content;
      } else {
        finalContent = buildKindTemplateContent(dto.kind, {
          minutes,
          phaseSkills,
          prefillSkills: dto.prefillSkills,
        });
      }

      if (finalContent !== null) {
        await tx.studySession.update({
          where: { id: created.id },
          data: {
            content: finalContent as unknown as Prisma.InputJsonValue,
          },
        });
      }

      return created.id;
    });

    return this.getSessionDetail(userId, createdId);
  }

  async updateSession(
    userId: string,
    sessionId: string,
    dto: UpdateStudySessionDto,
  ) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        materials: { select: { id: true } },
        phase: {
          include: {
            plan: { select: { userId: true } },
            sessions: { select: { id: true, content: true } },
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.phase.plan.userId !== userId) throw new ForbiddenException();

    const finalMinutes = dto.minutes ?? session.minutes;
    const finalKind = (dto.kind ?? session.kind) as StudySessionKind;
    const normalizedMaterials = dto.materials
      ? this.normalizeSessionMaterialsInput(dto.materials)
      : undefined;

    await this.prisma.$transaction(async (tx) => {
      let matCount = session.materials.length;
      if (normalizedMaterials !== undefined) {
        matCount = await this.replaceSessionMaterialsTx(
          tx,
          userId,
          sessionId,
          normalizedMaterials,
        );
      }

      let contentToWrite:
        | Prisma.InputJsonValue
        | Prisma.NullableJsonNullValueInput
        | undefined = undefined;

      if (dto.content === null) {
        contentToWrite = Prisma.DbNull;
      } else if (dto.content !== undefined) {
        const validated = validateSessionContentV1(dto.content, {
          sessionMinutes: finalMinutes,
          materialsCount: matCount,
        }).content;
        contentToWrite = validated as unknown as Prisma.InputJsonValue;
      } else if (dto.applyTemplate) {
        const phaseSkills = this.collectPhaseSkillsExcluding(
          session.phase.sessions,
          sessionId,
        );
        const generated = buildKindTemplateContent(finalKind, {
          minutes: finalMinutes,
          phaseSkills,
        });
        contentToWrite = generated as unknown as Prisma.InputJsonValue;
      } else if (
        session.content !== null &&
        (dto.minutes !== undefined || normalizedMaterials !== undefined)
      ) {
        validateSessionContentV1(session.content, {
          sessionMinutes: finalMinutes,
          materialsCount: matCount,
        });
      }

      await tx.studySession.update({
        where: { id: sessionId },
        data: {
          title: dto.title !== undefined ? dto.title.trim() : undefined,
          kind: dto.kind,
          order: dto.order,
          minutes: dto.minutes,
          details:
            dto.details !== undefined
              ? dto.details?.trim()
                ? dto.details.trim()
                : null
              : undefined,
          notes:
            dto.notes !== undefined
              ? dto.notes?.trim()
                ? dto.notes.trim()
                : null
              : undefined,
          content: contentToWrite,
        },
      });
    });

    return this.getSessionDetail(userId, sessionId);
  }

  async importSessionContent(
    userId: string,
    sessionId: string,
    dto: ImportSessionContentDto,
  ) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        materials: { select: { id: true } },
        phase: { include: { plan: { select: { userId: true } } } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.phase.plan.userId !== userId) throw new ForbiddenException();

    const mode = dto.mode ?? 'replace';
    const rawIncoming = { ...dto.content };
    let finalMinutes = dto.minutes ?? session.minutes;

    if (rawIncoming.minutes !== undefined) {
      if (
        typeof rawIncoming.minutes !== 'number' ||
        !Number.isInteger(rawIncoming.minutes) ||
        rawIncoming.minutes < 1 ||
        rawIncoming.minutes > 480
      ) {
        throw new BadRequestException(
          'content.minutes must be an integer between 1 and 480',
        );
      }
      if (dto.minutes === undefined) {
        finalMinutes = rawIncoming.minutes;
      }
      delete rawIncoming.minutes;
    }

    const candidateContent =
      mode === 'merge' && session.content !== null
        ? mergeSessionContentV1(session.content, rawIncoming)
        : { v: 1, ...rawIncoming };

    const normalizedMaterials = dto.materials
      ? this.normalizeSessionMaterialsInput(dto.materials)
      : undefined;

    const warnings = await this.prisma.$transaction(async (tx) => {
      let matCount = session.materials.length;
      if (normalizedMaterials !== undefined) {
        matCount = await this.replaceSessionMaterialsTx(
          tx,
          userId,
          sessionId,
          normalizedMaterials,
        );
      }

      const validated = validateSessionContentV1(candidateContent, {
        sessionMinutes: finalMinutes,
        materialsCount: matCount,
      });

      await tx.studySession.update({
        where: { id: sessionId },
        data: {
          minutes: finalMinutes,
          content: validated.content as unknown as Prisma.InputJsonValue,
        },
      });

      return validated.warnings;
    });

    const detail = await this.getSessionDetail(userId, sessionId);
    return {
      session: detail,
      warnings,
    };
  }

  async deleteSession(userId: string, sessionId: string) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        phase: { include: { plan: { select: { userId: true } } } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.phase.plan.userId !== userId) throw new ForbiddenException();

    await this.prisma.studySession.delete({ where: { id: sessionId } });
  }

  async completeSession(
    userId: string,
    sessionId: string,
    dto: CompleteStudySessionDto,
  ) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        phase: {
          include: {
            plan: {
              include: {
                phases: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    sessions: {
                      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    const plan = session.phase.plan;
    if (plan.userId !== userId) throw new ForbiddenException();

    const evaluated = evaluatePhases(plan.phases);
    const phaseEval = evaluated.find((e) => e.phase.id === session.phaseId);
    if (!phaseEval || !phaseEval.unlocked) {
      throw new BadRequestException(
        'Complete the previous phase before starting this phase',
      );
    }

    const now = new Date();
    const { todayKey } = await this.getUserTimezoneContext(userId, now);
    const wasAlreadyCompleted = session.completedAt !== null;

    const nextNotes =
      dto.notes !== undefined
        ? dto.notes?.trim()
          ? dto.notes.trim()
          : null
        : session.notes;

    const { updated, attemptId } = await this.prisma.$transaction(
      async (tx) => {
        const upd = await tx.studySession.update({
          where: { id: sessionId },
          data: {
            completedAt: session.completedAt ?? now,
            notes: nextNotes,
          },
        });

        let createdAttemptId: string | null = null;
        if (!wasAlreadyCompleted) {
          await tx.studySessionAttempt.updateMany({
            where: { sessionId, status: 'in_progress' },
            data: { status: 'abandoned', finishedAt: now },
          });
          const att = await tx.studySessionAttempt.create({
            data: {
              sessionId,
              startedAt: now,
              finishedAt: now,
              status: 'finished',
              stepState: [],
              reflection: nextNotes,
            },
          });
          createdAttemptId = att.id;
        }

        return { updated: upd, attemptId: createdAttemptId };
      },
    );

    let habitCompleted: string | null = null;
    if (plan.linkedHabitId) {
      habitCompleted = await this.markHabitCompletedForDate(
        userId,
        plan.linkedHabitId,
        todayKey,
      );
    }

    const progression = await this.getProgression(userId, now);
    return {
      session: {
        id: updated.id,
        phaseId: updated.phaseId,
        order: updated.order,
        title: updated.title,
        details: updated.details,
        kind: updated.kind,
        minutes: updated.minutes,
        completedAt: updated.completedAt?.toISOString() ?? null,
        notes: updated.notes,
      },
      attemptId,
      habitCompleted,
      progression,
    };
  }

  private async resolveWarmupDeckCards(params: {
    userId: string;
    planId: string;
    phaseSessions: ReadonlyArray<{
      id: string;
      order: number;
      createdAt: Date;
      content: unknown;
    }>;
    currentSession: {
      id: string;
      order: number;
      createdAt: Date;
      kind: string;
    };
    content: StudySessionContentV1 | null;
    now: Date;
    todayStartUtc: Date;
    todayEndUtc: Date;
  }) {
    const {
      planId,
      phaseSessions,
      currentSession,
      content,
      now,
      todayStartUtc,
      todayEndUtc,
    } = params;

    if (
      currentSession.kind === 'checkpoint' ||
      !content?.warmup?.fromDeck ||
      content.warmup.fromDeck.max <= 0
    ) {
      return [];
    }

    const maxCards = content.warmup.fromDeck.max;
    const filterTags = (content.warmup.fromDeck.tags ?? []).map((t) =>
      t.trim().toLowerCase(),
    );

    const decks = await this.prisma.deck.findMany({
      where: { userId: params.userId, planId },
      orderBy: { createdAt: 'asc' },
    });
    if (decks.length === 0) return [];

    const deckIds = decks.map((d) => d.id);
    const deckMap = new Map(decks.map((d) => [d.id, d]));

    const earlierSessions = phaseSessions.filter(
      (s) =>
        s.id !== currentSession.id &&
        (s.order < currentSession.order ||
          (s.order === currentSession.order &&
            s.createdAt.getTime() < currentSession.createdAt.getTime())),
    );
    const earlierSessionTags = new Set(
      earlierSessions.map((s) => `s:${s.id.slice(0, 8).toLowerCase()}`),
    );
    const earlierSkills = new Set<string>();
    for (const es of earlierSessions) {
      const parsed = this.parseStoredContent(es.content);
      for (const sk of parsed?.skills ?? []) {
        earlierSkills.add(sk.trim().toLowerCase());
      }
    }

    const [dueCards, newCards, todayNewLogs] = await Promise.all([
      this.prisma.card.findMany({
        where: {
          deckId: { in: deckIds },
          suspended: false,
          state: { not: 0 },
          due: { lte: todayEndUtc },
        },
        orderBy: [{ due: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.card.findMany({
        where: {
          deckId: { in: deckIds },
          suspended: false,
          state: 0,
          due: { lte: todayEndUtc },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.reviewLog.findMany({
        where: {
          card: { deckId: { in: deckIds } },
          state: 0,
          reviewedAt: { gte: todayStartUtc, lte: todayEndUtc },
        },
        select: { cardId: true, card: { select: { deckId: true } } },
      }),
    ]);

    const introducedByDeck = new Map<string, Set<string>>();
    for (const log of todayNewLogs) {
      const set = introducedByDeck.get(log.card.deckId) ?? new Set<string>();
      set.add(log.cardId);
      introducedByDeck.set(log.card.deckId, set);
    }

    const matchesTags = (card: PrismaCard) => {
      if (filterTags.length === 0) return true;
      const lowerTags = card.tags.map((t) => t.toLowerCase());
      return filterTags.some((ft) => lowerTags.includes(ft));
    };

    const allowedNew: PrismaCard[] = [];
    const newTakenByDeck = new Map<string, number>();
    for (const card of newCards) {
      if (!matchesTags(card)) continue;
      const deck = deckMap.get(card.deckId);
      if (!deck) continue;
      const introduced = introducedByDeck.get(deck.id)?.size ?? 0;
      const allowance = Math.max(0, deck.newPerDay - introduced);
      const taken = newTakenByDeck.get(deck.id) ?? 0;
      if (taken < allowance) {
        allowedNew.push(card);
        newTakenByDeck.set(deck.id, taken + 1);
      }
    }

    const candidates = [...dueCards.filter(matchesTags), ...allowedNew];

    const interleavingPriority = (card: PrismaCard): number => {
      const lowerTags = card.tags.map((t) => t.toLowerCase());
      if (lowerTags.some((t) => earlierSessionTags.has(t))) {
        return 0; // Highest priority: tagged from earlier session in same phase
      }
      if (lowerTags.some((t) => earlierSkills.has(t))) {
        return 1; // Tagged with earlier session skill in same phase
      }
      return card.state !== 0 ? 2 : 3;
    };

    candidates.sort((a, b) => {
      const pa = interleavingPriority(a);
      const pb = interleavingPriority(b);
      if (pa !== pb) return pa - pb;
      if (a.state !== 0 && b.state === 0) return -1;
      if (a.state === 0 && b.state !== 0) return 1;
      return a.due.getTime() - b.due.getTime();
    });

    return candidates.slice(0, maxCards).map((c) =>
      this.formatCardResponse(c, {
        includeIntervalsAt: now,
        deckTitle: deckMap.get(c.deckId)?.title,
      }),
    );
  }

  async startOrResumeAttempt(userId: string, sessionId: string) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        materials: {
          orderBy: { order: 'asc' },
          include: { material: true },
        },
        phase: {
          include: {
            plan: {
              include: {
                phases: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    sessions: {
                      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    const plan = session.phase.plan;
    if (plan.userId !== userId) throw new ForbiddenException();

    const evaluated = evaluatePhases(plan.phases);
    const phaseEval = evaluated.find((e) => e.phase.id === session.phaseId);
    if (!phaseEval || !phaseEval.unlocked) {
      throw new BadRequestException(
        'Unlock this phase before starting a session',
      );
    }

    const content = this.parseStoredContent(session.content);
    const initialStepState = (content?.steps ?? []).map(() => ({
      done: false,
      minutes: 0,
      hintShown: false,
    }));

    let attempt = await this.prisma.studySessionAttempt.findFirst({
      where: { sessionId, status: 'in_progress' },
    });
    let resumed = Boolean(attempt);

    if (!attempt) {
      try {
        attempt = await this.prisma.studySessionAttempt.create({
          data: {
            sessionId,
            status: 'in_progress',
            stepState: initialStepState,
          },
        });
      } catch {
        // Concurrent create hit partial unique index -> return the winning attempt
        const existing = await this.prisma.studySessionAttempt.findFirst({
          where: { sessionId, status: 'in_progress' },
        });
        if (!existing) {
          throw new BadRequestException('Failed to create session attempt');
        }
        attempt = existing;
        resumed = true;
      }
    }

    const now = new Date();
    const { todayStartUtc, todayEndUtc } = await this.getUserTimezoneContext(
      userId,
      now,
    );

    const warmupDeckCards = await this.resolveWarmupDeckCards({
      userId,
      planId: plan.id,
      phaseSessions: phaseEval.phase.sessions,
      currentSession: session,
      content,
      now,
      todayStartUtc,
      todayEndUtc,
    });

    return {
      resumed,
      attempt: this.formatAttemptSummary(attempt),
      warmupDeckCards,
      session: {
        id: session.id,
        phaseId: session.phaseId,
        phaseTitle: session.phase.title,
        planId: plan.id,
        planTitle: plan.title,
        title: session.title,
        details: session.details,
        kind: session.kind,
        minutes: session.minutes,
        content,
        materials: session.materials.map((m) =>
          this.formatSessionMaterialLink(m),
        ),
      },
    };
  }

  private normalizeAttemptPatch(dto: UpdateStudyAttemptDto) {
    let stepState: Prisma.InputJsonValue | undefined;
    if (dto.stepState !== undefined) {
      const cleaned = dto.stepState.map((item, idx) => {
        if (!isPlainRecord(item)) {
          throw new BadRequestException(`stepState[${idx}] must be an object`);
        }
        return {
          done: Boolean(item.done),
          minutes:
            typeof item.minutes === 'number' && item.minutes >= 0
              ? Math.round(item.minutes)
              : 0,
          hintShown: Boolean(item.hintShown),
        };
      });
      stepState = cleaned;
    }

    let deliverable:
      | Prisma.InputJsonValue
      | Prisma.NullableJsonNullValueInput
      | undefined;
    if (dto.deliverable !== undefined) {
      if (dto.deliverable === null) {
        deliverable = Prisma.DbNull;
      } else {
        const url =
          typeof dto.deliverable.url === 'string' && dto.deliverable.url.trim()
            ? dto.deliverable.url.trim().slice(0, 2000)
            : undefined;
        const text =
          typeof dto.deliverable.text === 'string' &&
          dto.deliverable.text.trim()
            ? dto.deliverable.text.trim().slice(0, 16000)
            : undefined;
        deliverable =
          url || text
            ? {
                ...(url ? { url } : {}),
                ...(text ? { text } : {}),
              }
            : Prisma.DbNull;
      }
    }

    let rubricScores:
      | Prisma.InputJsonValue
      | Prisma.NullableJsonNullValueInput
      | undefined;
    if (dto.rubricScores !== undefined) {
      if (dto.rubricScores === null) {
        rubricScores = Prisma.DbNull;
      } else {
        const cleaned = dto.rubricScores.map((item, idx) => {
          const criterion =
            typeof item.criterion === 'string' ? item.criterion.trim() : '';
          const score = item.score;
          if (
            !criterion ||
            typeof score !== 'number' ||
            (score !== 0 && score !== 1 && score !== 2)
          ) {
            throw new BadRequestException(
              `rubricScores[${idx}] requires criterion and score 0, 1, or 2`,
            );
          }
          const skill =
            typeof item.skill === 'string' && item.skill.trim()
              ? item.skill.trim().slice(0, 80)
              : undefined;
          return {
            criterion: criterion.slice(0, 500),
            ...(skill ? { skill } : {}),
            score,
          };
        });
        rubricScores = cleaned;
      }
    }

    let warmupResults:
      | Prisma.InputJsonValue
      | Prisma.NullableJsonNullValueInput
      | undefined;
    if (dto.warmupResults !== undefined) {
      warmupResults =
        dto.warmupResults === null
          ? Prisma.DbNull
          : (dto.warmupResults as unknown as Prisma.InputJsonValue);
    }

    return {
      ...(dto.confidenceBefore !== undefined
        ? { confidenceBefore: dto.confidenceBefore }
        : {}),
      ...(dto.confidenceAfter !== undefined
        ? { confidenceAfter: dto.confidenceAfter }
        : {}),
      ...(warmupResults !== undefined ? { warmupResults } : {}),
      ...(stepState !== undefined ? { stepState } : {}),
      ...(dto.aiUsed !== undefined ? { aiUsed: dto.aiUsed } : {}),
      ...(deliverable !== undefined ? { deliverable } : {}),
      ...(rubricScores !== undefined ? { rubricScores } : {}),
      ...(dto.reflection !== undefined
        ? {
            reflection: dto.reflection?.trim() ? dto.reflection.trim() : null,
          }
        : {}),
      ...(dto.minutesSpent !== undefined
        ? { minutesSpent: dto.minutesSpent }
        : {}),
    };
  }

  async updateAttempt(
    userId: string,
    attemptId: string,
    dto: UpdateStudyAttemptDto,
  ) {
    const attempt = await this.prisma.studySessionAttempt.findUnique({
      where: { id: attemptId },
      include: {
        session: {
          include: {
            phase: { include: { plan: { select: { userId: true } } } },
          },
        },
      },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    if (attempt.session.phase.plan.userId !== userId) {
      throw new ForbiddenException();
    }
    if (attempt.status !== 'in_progress') {
      throw new BadRequestException('Only in-progress attempts can be updated');
    }

    const patch = this.normalizeAttemptPatch(dto);
    const updated = await this.prisma.studySessionAttempt.update({
      where: { id: attemptId },
      data: patch,
    });

    return this.formatAttemptSummary(updated);
  }

  async finishAttempt(
    userId: string,
    attemptId: string,
    dto: FinishStudyAttemptDto,
  ) {
    const attempt = await this.prisma.studySessionAttempt.findUnique({
      where: { id: attemptId },
      include: {
        session: {
          include: {
            phase: {
              include: {
                plan: {
                  select: {
                    id: true,
                    userId: true,
                    linkedHabitId: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    const plan = attempt.session.phase.plan;
    if (plan.userId !== userId) throw new ForbiddenException();

    if (attempt.status === 'finished') {
      const progression = await this.getProgression(userId);
      const xpEarned =
        XP_PER_SESSION +
        (hasSubmittedDeliverable(attempt.deliverable)
          ? XP_DELIVERABLE_BONUS
          : 0);
      return {
        attempt: this.formatAttemptSummary(attempt),
        sessionCompletedFirstTime: false,
        xpEarned,
        habitCompleted: null,
        progression,
      };
    }

    if (attempt.status === 'abandoned') {
      throw new BadRequestException('Cannot finish an abandoned attempt');
    }

    const now = new Date();
    const { todayKey } = await this.getUserTimezoneContext(userId, now);
    const patch = this.normalizeAttemptPatch(dto);

    const effectiveStepState = Array.isArray(dto.stepState)
      ? dto.stepState
      : Array.isArray(attempt.stepState)
        ? attempt.stepState
        : [];
    const stepMinutesSum = effectiveStepState.reduce<number>((sum, st) => {
      if (
        isPlainRecord(st) &&
        typeof st.minutes === 'number' &&
        st.minutes > 0
      ) {
        return sum + Math.round(st.minutes);
      }
      return sum;
    }, 0);

    const wallMinutes = Math.max(
      1,
      Math.round((now.getTime() - attempt.startedAt.getTime()) / 60_000),
    );
    const finalMinutesSpent =
      dto.minutesSpent ??
      attempt.minutesSpent ??
      (stepMinutesSum > 0 ? stepMinutesSum : wallMinutes);

    const sessionCompletedFirstTime = attempt.session.completedAt === null;

    const updatedAttempt = await this.prisma.$transaction(async (tx) => {
      const finished = await tx.studySessionAttempt.update({
        where: { id: attemptId },
        data: {
          ...patch,
          status: 'finished',
          finishedAt: now,
          minutesSpent: finalMinutesSpent,
        },
      });

      if (sessionCompletedFirstTime) {
        await tx.studySession.update({
          where: { id: attempt.sessionId },
          data: {
            completedAt: now,
          },
        });
      }

      return finished;
    });

    let habitCompleted: string | null = null;
    if (plan.linkedHabitId) {
      habitCompleted = await this.markHabitCompletedForDate(
        userId,
        plan.linkedHabitId,
        todayKey,
      );
    }

    const deliverableBonus = hasSubmittedDeliverable(updatedAttempt.deliverable)
      ? XP_DELIVERABLE_BONUS
      : 0;
    const xpEarned = XP_PER_SESSION + deliverableBonus;
    const progression = await this.getProgression(userId, now);

    return {
      attempt: this.formatAttemptSummary(updatedAttempt),
      sessionCompletedFirstTime,
      xpEarned,
      habitCompleted,
      progression,
    };
  }

  async abandonAttempt(userId: string, attemptId: string) {
    const attempt = await this.prisma.studySessionAttempt.findUnique({
      where: { id: attemptId },
      include: {
        session: {
          include: {
            phase: { include: { plan: { select: { userId: true } } } },
          },
        },
      },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    if (attempt.session.phase.plan.userId !== userId) {
      throw new ForbiddenException();
    }
    if (attempt.status !== 'in_progress') {
      return this.formatAttemptSummary(attempt);
    }

    const updated = await this.prisma.studySessionAttempt.update({
      where: { id: attemptId },
      data: {
        status: 'abandoned',
        finishedAt: new Date(),
      },
    });
    return this.formatAttemptSummary(updated);
  }

  async addSessionCards(
    userId: string,
    sessionId: string,
    dto: AddSessionCardsDto,
  ) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        phase: {
          include: {
            plan: {
              include: {
                decks: { orderBy: { createdAt: 'asc' } },
              },
            },
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    const plan = session.phase.plan;
    if (plan.userId !== userId) throw new ForbiddenException();

    const content = this.parseStoredContent(session.content);
    const rawItems: Array<{ front: string; back: string; tags?: string[] }> =
      [];

    if (dto.useCardSeeds && content?.cardSeeds) {
      for (const seed of content.cardSeeds) {
        rawItems.push({
          front: seed.front,
          back: seed.back,
          tags: seed.tags,
        });
      }
    }

    if (dto.cards) {
      dto.cards.forEach((c, idx) => {
        const front = typeof c.front === 'string' ? c.front.trim() : '';
        const back = typeof c.back === 'string' ? c.back.trim() : '';
        if (!front || !back) {
          throw new BadRequestException(
            `cards[${idx}] requires non-empty front and back`,
          );
        }
        const tags = Array.isArray(c.tags)
          ? c.tags
              .filter((t): t is string => typeof t === 'string')
              .map((t) => t.trim())
              .filter(Boolean)
          : undefined;
        rawItems.push({ front, back, tags });
      });
    }

    if (rawItems.length === 0) {
      throw new BadRequestException('No cards provided to add');
    }

    let deck = plan.decks[0] ?? null;
    let deckCreated = false;
    if (!deck) {
      deck = await this.prisma.deck.create({
        data: {
          userId,
          title: plan.title,
          planId: plan.id,
          newPerDay: 10,
        },
      });
      deckCreated = true;
    }

    const existing = await this.prisma.card.findMany({
      where: { deckId: deck.id },
      select: { front: true },
    });
    const seenFronts = new Set(existing.map((c) => c.front.trim()));

    const sessionTag = `s:${session.id.slice(0, 8)}`;
    const sessionSkills = content?.skills ?? [];

    const now = new Date();
    const empty = createEmptyCard(now);
    let duplicatesSkipped = 0;
    const toCreate: Array<{
      deckId: string;
      front: string;
      back: string;
      tags: string[];
      due: Date;
      stability: number;
      difficulty: number;
      elapsed_days: number;
      scheduled_days: number;
      learning_steps: number;
      reps: number;
      lapses: number;
      state: number;
      last_review: null;
      suspended: boolean;
    }> = [];

    for (const item of rawItems) {
      const normalizedFront = item.front.trim();
      if (seenFronts.has(normalizedFront)) {
        duplicatesSkipped += 1;
        continue;
      }
      seenFronts.add(normalizedFront);
      const mergedTags = Array.from(
        new Set(
          [sessionTag, ...sessionSkills, ...(item.tags ?? [])]
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ).slice(0, 30);

      toCreate.push({
        deckId: deck.id,
        front: normalizedFront,
        back: item.back.trim(),
        tags: mergedTags,
        due: empty.due,
        stability: empty.stability,
        difficulty: empty.difficulty,
        elapsed_days: empty.elapsed_days,
        scheduled_days: empty.scheduled_days,
        learning_steps: empty.learning_steps,
        reps: empty.reps,
        lapses: empty.lapses,
        state: Number(empty.state),
        last_review: null,
        suspended: false,
      });
    }

    if (toCreate.length > 0) {
      await this.prisma.card.createMany({ data: toCreate });
    }

    let cardsCreatedTotal: number | null = null;
    const targetAttempt = dto.attemptId
      ? await this.prisma.studySessionAttempt.findFirst({
          where: { id: dto.attemptId, sessionId },
        })
      : await this.prisma.studySessionAttempt.findFirst({
          where: { sessionId, status: 'in_progress' },
        });

    if (targetAttempt && toCreate.length > 0) {
      const updatedAttempt = await this.prisma.studySessionAttempt.update({
        where: { id: targetAttempt.id },
        data: { cardsCreated: { increment: toCreate.length } },
      });
      cardsCreatedTotal = updatedAttempt.cardsCreated;
    } else if (targetAttempt) {
      cardsCreatedTotal = targetAttempt.cardsCreated;
    }

    return {
      deckId: deck.id,
      deckTitle: deck.title,
      deckCreated,
      added: toCreate.length,
      duplicatesSkipped,
      cardsCreatedTotal,
    };
  }

  async getMaterials(
    userId: string,
    query?: { q?: string; kind?: string; includeArchived?: boolean },
  ) {
    const materials = await this.prisma.studyMaterial.findMany({
      where: {
        userId,
        ...(query?.includeArchived ? {} : { archivedAt: null }),
        ...(query?.kind &&
        (STUDY_MATERIAL_KINDS as readonly string[]).includes(query.kind)
          ? { kind: query.kind }
          : {}),
      },
      orderBy: [{ archivedAt: 'asc' }, { createdAt: 'desc' }],
      include: {
        sessions: {
          orderBy: { order: 'asc' },
          include: {
            session: {
              select: {
                id: true,
                title: true,
                kind: true,
                phase: {
                  select: {
                    id: true,
                    title: true,
                    plan: {
                      select: { id: true, title: true, archivedAt: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const q = query?.q?.trim().toLowerCase() ?? '';
    return materials
      .filter((m) => {
        if (!q) return true;
        return (
          m.title.toLowerCase().includes(q) ||
          (m.url?.toLowerCase().includes(q) ?? false) ||
          (m.source?.toLowerCase().includes(q) ?? false) ||
          (m.notes?.toLowerCase().includes(q) ?? false)
        );
      })
      .map((m) => ({
        id: m.id,
        title: m.title,
        url: m.url,
        kind: m.kind as StudyMaterialKind,
        source: m.source,
        minutes: m.minutes,
        notes: m.notes,
        archivedAt: m.archivedAt ? m.archivedAt.toISOString() : null,
        createdAt: m.createdAt.toISOString(),
        usedInSessions: m.sessions
          .filter((link) => link.session.phase.plan.archivedAt === null)
          .map((link) => ({
            sessionId: link.session.id,
            sessionTitle: link.session.title,
            sessionKind: link.session.kind,
            phaseId: link.session.phase.id,
            phaseTitle: link.session.phase.title,
            planId: link.session.phase.plan.id,
            planTitle: link.session.phase.plan.title,
            role: link.role as StudySessionMaterialRole,
            scope: link.scope,
          })),
      }));
  }

  async createOrUpsertMaterial(userId: string, dto: CreateStudyMaterialDto) {
    const mat = await this.prisma.$transaction((tx) =>
      this.upsertLibraryMaterialTx(
        tx,
        userId,
        {
          title: dto.title,
          url: dto.url,
          kind: dto.kind,
          source: dto.source,
          minutes: dto.minutes,
          notes: dto.notes,
        },
        false,
      ),
    );

    const list = await this.getMaterials(userId, { includeArchived: true });
    return list.find((m) => m.id === mat.id) ?? mat;
  }

  async updateMaterial(
    userId: string,
    materialId: string,
    dto: UpdateStudyMaterialDto,
  ) {
    const existing = await this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
    });
    if (!existing) throw new NotFoundException('Material not found');
    if (existing.userId !== userId) throw new ForbiddenException();

    const nextUrl =
      dto.url !== undefined
        ? dto.url?.trim()
          ? dto.url.trim()
          : null
        : existing.url;

    if (nextUrl && nextUrl !== existing.url) {
      const conflict = await this.prisma.studyMaterial.findFirst({
        where: { userId, url: nextUrl, id: { not: materialId } },
        select: { id: true },
      });
      if (conflict) {
        throw new BadRequestException(
          'Another material in your library already uses this URL',
        );
      }
    }

    await this.prisma.studyMaterial.update({
      where: { id: materialId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        url: dto.url !== undefined ? nextUrl : undefined,
        kind: dto.kind,
        source:
          dto.source !== undefined
            ? dto.source?.trim()
              ? dto.source.trim()
              : null
            : undefined,
        minutes: dto.minutes !== undefined ? dto.minutes : undefined,
        notes:
          dto.notes !== undefined
            ? dto.notes?.trim()
              ? dto.notes.trim()
              : null
            : undefined,
        archivedAt:
          dto.archived !== undefined
            ? dto.archived
              ? new Date()
              : null
            : undefined,
      },
    });

    const list = await this.getMaterials(userId, { includeArchived: true });
    return list.find((m) => m.id === materialId);
  }

  async deleteMaterial(userId: string, materialId: string) {
    const existing = await this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
    });
    if (!existing) throw new NotFoundException('Material not found');
    if (existing.userId !== userId) throw new ForbiddenException();
    await this.prisma.studyMaterial.delete({ where: { id: materialId } });
  }

  async exportPlanPack(userId: string, planId: string) {
    const plan = await this.prisma.studyPlan.findUnique({
      where: { id: planId },
      include: {
        phases: {
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          include: {
            sessions: {
              orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
              include: {
                materials: {
                  orderBy: { order: 'asc' },
                  include: { material: true },
                },
              },
            },
          },
        },
        decks: {
          orderBy: { createdAt: 'asc' },
          include: {
            cards: {
              orderBy: { createdAt: 'asc' },
              select: { front: true, back: true, tags: true },
            },
          },
        },
      },
    });
    if (!plan) throw new NotFoundException('Study plan not found');
    if (plan.userId !== userId) throw new ForbiddenException();

    const materialIndexById = new Map<string, number>();
    const exportedMaterials: Array<{
      title: string;
      url: string | null;
      kind: StudyMaterialKind;
      source: string | null;
      minutes: number | null;
      notes: string | null;
    }> = [];

    for (const phase of plan.phases) {
      for (const sess of phase.sessions) {
        for (const link of sess.materials) {
          if (!materialIndexById.has(link.materialId)) {
            materialIndexById.set(link.materialId, exportedMaterials.length);
            exportedMaterials.push({
              title: link.material.title,
              url: link.material.url,
              kind: link.material.kind as StudyMaterialKind,
              source: link.material.source,
              minutes: link.material.minutes,
              notes: link.material.notes,
            });
          }
        }
      }
    }

    return {
      version: 1,
      plan: {
        title: plan.title,
        goal: plan.goal,
        color: plan.color,
        icon: plan.icon,
        schedule: this.parseStoredSchedule(plan.schedule),
      },
      materials: exportedMaterials,
      phases: plan.phases.map((phase) => ({
        title: phase.title,
        order: phase.order,
        endsWithCheckpoint: phase.endsWithCheckpoint,
        sessions: phase.sessions.map((sess) => ({
          title: sess.title,
          kind: sess.kind as StudySessionKind,
          minutes: sess.minutes,
          details: sess.details,
          order: sess.order,
          content: this.parseStoredContent(sess.content),
          materials: sess.materials.map((link) => ({
            materialIndex: materialIndexById.get(link.materialId)!,
            role: link.role as StudySessionMaterialRole,
            scope: link.scope,
          })),
        })),
      })),
      decks: plan.decks.map((deck) => ({
        title: deck.title,
        newPerDay: deck.newPerDay,
        cards: deck.cards.map((c) => ({
          front: c.front,
          back: c.back,
          tags: c.tags.filter((t) => !/^s:[0-9a-f]{8}$/i.test(t)),
        })),
      })),
    };
  }

  async importPlanPack(userId: string, rawPack: Record<string, unknown>) {
    if (!isPlainRecord(rawPack) || rawPack.version !== 1) {
      throw new BadRequestException('Plan pack requires version: 1');
    }
    if (!isPlainRecord(rawPack.plan)) {
      throw new BadRequestException('Plan pack requires a plan object');
    }

    const planObj = rawPack.plan;
    const planTitle =
      typeof planObj.title === 'string' ? planObj.title.trim() : '';
    if (!planTitle || planTitle.length > 120) {
      throw new BadRequestException(
        'pack.plan.title is required (max 120 chars)',
      );
    }
    const planGoal =
      typeof planObj.goal === 'string' ? planObj.goal.trim().slice(0, 500) : '';
    const planColor =
      typeof planObj.color === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(planObj.color)
        ? planObj.color
        : '#00ffff';
    const planIcon =
      typeof planObj.icon === 'string' && planObj.icon.trim()
        ? planObj.icon.trim()
        : 'graduation-cap';
    const planSchedule =
      planObj.schedule !== undefined && planObj.schedule !== null
        ? validatePlanSchedule(planObj.schedule)
        : null;

    const rawMaterials = Array.isArray(rawPack.materials)
      ? rawPack.materials
      : [];
    const validatedPackMaterials = rawMaterials.map((m, idx) => {
      if (!isPlainRecord(m)) {
        throw new BadRequestException(
          `pack.materials[${idx}] must be an object`,
        );
      }
      const title = typeof m.title === 'string' ? m.title.trim() : '';
      const kind =
        typeof m.kind === 'string' ? m.kind.trim().toLowerCase() : '';
      if (
        !title ||
        !(STUDY_MATERIAL_KINDS as readonly string[]).includes(kind)
      ) {
        throw new BadRequestException(
          `pack.materials[${idx}] requires valid title and kind`,
        );
      }
      return {
        title,
        url: typeof m.url === 'string' && m.url.trim() ? m.url.trim() : null,
        kind: kind as StudyMaterialKind,
        source:
          typeof m.source === 'string' && m.source.trim()
            ? m.source.trim()
            : null,
        minutes:
          typeof m.minutes === 'number' &&
          Number.isInteger(m.minutes) &&
          m.minutes > 0
            ? m.minutes
            : null,
        notes:
          typeof m.notes === 'string' && m.notes.trim() ? m.notes.trim() : null,
      };
    });

    if (!Array.isArray(rawPack.phases)) {
      throw new BadRequestException('pack.phases must be an array');
    }

    const validatedPhases = rawPack.phases.map((ph, pIdx) => {
      if (!isPlainRecord(ph)) {
        throw new BadRequestException(`pack.phases[${pIdx}] must be an object`);
      }
      const pTitle = typeof ph.title === 'string' ? ph.title.trim() : '';
      if (!pTitle) {
        throw new BadRequestException(`pack.phases[${pIdx}].title is required`);
      }
      const rawSessions = Array.isArray(ph.sessions) ? ph.sessions : [];

      const sessions = rawSessions.map((ss, sIdx) => {
        if (!isPlainRecord(ss)) {
          throw new BadRequestException(
            `pack.phases[${pIdx}].sessions[${sIdx}] must be an object`,
          );
        }
        const sTitle = typeof ss.title === 'string' ? ss.title.trim() : '';
        const sKind =
          typeof ss.kind === 'string' ? ss.kind.trim().toLowerCase() : '';
        if (
          !sTitle ||
          !(STUDY_SESSION_KINDS as readonly string[]).includes(sKind)
        ) {
          throw new BadRequestException(
            `pack.phases[${pIdx}].sessions[${sIdx}] requires valid title and kind`,
          );
        }
        const sMinutes =
          typeof ss.minutes === 'number' &&
          Number.isInteger(ss.minutes) &&
          ss.minutes >= 1 &&
          ss.minutes <= 480
            ? ss.minutes
            : 60;

        const rawLinks = Array.isArray(ss.materials) ? ss.materials : [];
        const links = rawLinks.map((lk, lIdx) => {
          if (!isPlainRecord(lk)) {
            throw new BadRequestException(
              `Session material link ${lIdx} must be an object`,
            );
          }
          const mIdx = lk.materialIndex;
          if (
            typeof mIdx !== 'number' ||
            !Number.isInteger(mIdx) ||
            mIdx < 0 ||
            mIdx >= validatedPackMaterials.length
          ) {
            throw new BadRequestException(
              `Session "${sTitle}" materialIndex ${String(mIdx)} out of range`,
            );
          }
          const role =
            typeof lk.role === 'string' && lk.role === 'optional'
              ? ('optional' as const)
              : ('required' as const);
          const scope =
            typeof lk.scope === 'string' && lk.scope.trim()
              ? lk.scope.trim()
              : null;
          return { materialIndex: mIdx, role, scope };
        });

        const content =
          ss.content !== undefined && ss.content !== null
            ? validateSessionContentV1(ss.content, {
                sessionMinutes: sMinutes,
                materialsCount: links.length,
              }).content
            : null;

        return {
          title: sTitle,
          kind: sKind as StudySessionKind,
          minutes: sMinutes,
          details:
            typeof ss.details === 'string' && ss.details.trim()
              ? ss.details.trim()
              : null,
          order:
            typeof ss.order === 'number' && Number.isInteger(ss.order)
              ? ss.order
              : sIdx + 1,
          content,
          links,
        };
      });

      return {
        title: pTitle,
        order:
          typeof ph.order === 'number' && Number.isInteger(ph.order)
            ? ph.order
            : pIdx + 1,
        endsWithCheckpoint: Boolean(ph.endsWithCheckpoint),
        sessions,
      };
    });

    const rawDecks = Array.isArray(rawPack.decks) ? rawPack.decks : [];

    return this.prisma.$transaction(async (tx) => {
      const materialIds: string[] = [];
      for (const m of validatedPackMaterials) {
        const upserted = await this.upsertLibraryMaterialTx(tx, userId, m);
        materialIds.push(upserted.id);
      }

      const createdPlan = await tx.studyPlan.create({
        data: {
          userId,
          title: planTitle,
          goal: planGoal,
          color: planColor,
          icon: planIcon,
          schedule:
            planSchedule === null
              ? Prisma.DbNull
              : (planSchedule as unknown as Prisma.InputJsonValue),
        },
      });

      let sessionsCreated = 0;
      for (const ph of validatedPhases) {
        const createdPhase = await tx.studyPhase.create({
          data: {
            planId: createdPlan.id,
            title: ph.title,
            order: ph.order,
            endsWithCheckpoint: ph.endsWithCheckpoint,
          },
        });

        for (const ss of ph.sessions) {
          const createdSess = await tx.studySession.create({
            data: {
              phaseId: createdPhase.id,
              order: ss.order,
              title: ss.title,
              kind: ss.kind,
              minutes: ss.minutes,
              details: ss.details,
              content:
                ss.content === null
                  ? Prisma.DbNull
                  : (ss.content as unknown as Prisma.InputJsonValue),
            },
          });
          sessionsCreated += 1;

          const uniqueLinks: Array<{
            materialId: string;
            role: StudySessionMaterialRole;
            scope: string | null;
          }> = [];
          const seen = new Set<string>();
          for (const lk of ss.links) {
            const matId = materialIds[lk.materialIndex];
            if (!seen.has(matId)) {
              seen.add(matId);
              uniqueLinks.push({
                materialId: matId,
                role: lk.role,
                scope: lk.scope,
              });
            }
          }

          if (uniqueLinks.length > 0) {
            await tx.studySessionMaterial.createMany({
              data: uniqueLinks.map((lk, ord) => ({
                sessionId: createdSess.id,
                materialId: lk.materialId,
                role: lk.role,
                scope: lk.scope,
                order: ord,
              })),
            });
          }
        }
      }

      let cardsAdded = 0;
      const now = new Date();
      const empty = createEmptyCard(now);

      for (const dk of rawDecks) {
        if (!isPlainRecord(dk)) continue;
        const dTitle =
          typeof dk.title === 'string' && dk.title.trim()
            ? dk.title.trim()
            : planTitle;
        const newPerDay =
          typeof dk.newPerDay === 'number' &&
          Number.isInteger(dk.newPerDay) &&
          dk.newPerDay >= 0 &&
          dk.newPerDay <= 500
            ? dk.newPerDay
            : 10;

        const createdDeck = await tx.deck.create({
          data: {
            userId,
            title: dTitle,
            planId: createdPlan.id,
            newPerDay,
          },
        });

        const rawCards = Array.isArray(dk.cards) ? dk.cards : [];
        const seenFronts = new Set<string>();
        const cardsToInsert: Array<{
          deckId: string;
          front: string;
          back: string;
          tags: string[];
          due: Date;
          stability: number;
          difficulty: number;
          elapsed_days: number;
          scheduled_days: number;
          learning_steps: number;
          reps: number;
          lapses: number;
          state: number;
          last_review: null;
          suspended: boolean;
        }> = [];

        for (const c of rawCards) {
          if (!isPlainRecord(c)) continue;
          const front = typeof c.front === 'string' ? c.front.trim() : '';
          const back = typeof c.back === 'string' ? c.back.trim() : '';
          if (!front || !back || seenFronts.has(front)) continue;
          seenFronts.add(front);
          const tags = Array.isArray(c.tags)
            ? Array.from(
                new Set(
                  c.tags
                    .filter((t): t is string => typeof t === 'string')
                    .map((t) => t.trim())
                    .filter(Boolean),
                ),
              )
            : [];

          cardsToInsert.push({
            deckId: createdDeck.id,
            front,
            back,
            tags,
            due: empty.due,
            stability: empty.stability,
            difficulty: empty.difficulty,
            elapsed_days: empty.elapsed_days,
            scheduled_days: empty.scheduled_days,
            learning_steps: empty.learning_steps,
            reps: empty.reps,
            lapses: empty.lapses,
            state: Number(empty.state),
            last_review: null,
            suspended: false,
          });
        }

        if (cardsToInsert.length > 0) {
          await tx.card.createMany({ data: cardsToInsert });
          cardsAdded += cardsToInsert.length;
        }
      }

      return {
        planId: createdPlan.id,
        title: createdPlan.title,
        phasesCreated: validatedPhases.length,
        sessionsCreated,
        materialsUpserted: materialIds.length,
        cardsAdded,
      };
    });
  }

  async getDecks(userId: string) {
    const { todayStartUtc, todayEndUtc } =
      await this.getUserTimezoneContext(userId);
    return this.computeDeckSummaries(userId, todayStartUtc, todayEndUtc);
  }

  private async assertValidPlan(userId: string, planId?: string | null) {
    if (!planId) return;
    const plan = await this.prisma.studyPlan.findUnique({
      where: { id: planId },
      select: { userId: true },
    });
    if (!plan || plan.userId !== userId) {
      throw new BadRequestException('Invalid study plan');
    }
  }

  async createDeck(userId: string, dto: CreateDeckDto) {
    await this.assertValidPlan(userId, dto.planId);
    await this.assertValidLinkedHabit(userId, dto.completionHabitId);
    const deck = await this.prisma.deck.create({
      data: {
        userId,
        title: dto.title.trim(),
        planId: dto.planId ?? null,
        completionHabitId: dto.completionHabitId ?? null,
        newPerDay: dto.newPerDay ?? 10,
      },
    });
    const decks = await this.getDecks(userId);
    return decks.find((d) => d.id === deck.id) ?? deck;
  }

  async updateDeck(userId: string, deckId: string, dto: UpdateDeckDto) {
    const deck = await this.prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) throw new NotFoundException('Deck not found');
    if (deck.userId !== userId) throw new ForbiddenException();

    if (dto.planId !== undefined) {
      await this.assertValidPlan(userId, dto.planId);
    }
    if (dto.completionHabitId !== undefined) {
      await this.assertValidLinkedHabit(userId, dto.completionHabitId);
    }

    await this.prisma.deck.update({
      where: { id: deckId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        planId: dto.planId !== undefined ? dto.planId : undefined,
        completionHabitId:
          dto.completionHabitId !== undefined
            ? dto.completionHabitId
            : undefined,
        newPerDay: dto.newPerDay,
      },
    });

    const decks = await this.getDecks(userId);
    return decks.find((d) => d.id === deckId);
  }

  async deleteDeck(userId: string, deckId: string) {
    const deck = await this.prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) throw new NotFoundException('Deck not found');
    if (deck.userId !== userId) throw new ForbiddenException();
    await this.prisma.deck.delete({ where: { id: deckId } });
  }

  async getDeckCards(
    userId: string,
    deckId: string,
    query?: { q?: string; filter?: string },
  ) {
    const deck = await this.prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) throw new NotFoundException('Deck not found');
    if (deck.userId !== userId) throw new ForbiddenException();

    const { todayEndUtc } = await this.getUserTimezoneContext(userId);

    const cards = await this.prisma.card.findMany({
      where: { deckId },
      orderBy: { createdAt: 'desc' },
    });

    const q = query?.q?.trim().toLowerCase() ?? '';
    const filter = query?.filter ?? 'all';

    return cards
      .filter((c) => {
        if (filter === 'suspended' && !c.suspended) return false;
        if (filter === 'new' && (c.suspended || c.state !== 0)) return false;
        if (
          filter === 'due' &&
          (c.suspended ||
            c.state === 0 ||
            c.due.getTime() > todayEndUtc.getTime())
        ) {
          return false;
        }
        if (!q) return true;
        return (
          c.front.toLowerCase().includes(q) ||
          c.back.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q.replace(/^#/, '')))
        );
      })
      .map((c) => this.formatCardResponse(c, { deckTitle: deck.title }));
  }

  async createCard(userId: string, deckId: string, dto: CreateCardDto) {
    const deck = await this.prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) throw new NotFoundException('Deck not found');
    if (deck.userId !== userId) throw new ForbiddenException();

    const now = new Date();
    const empty = createEmptyCard(now);
    const cleanedTags = Array.from(
      new Set((dto.tags ?? []).map((t) => t.trim()).filter(Boolean)),
    );

    const card = await this.prisma.card.create({
      data: {
        deckId,
        front: dto.front.trim(),
        back: dto.back.trim(),
        tags: cleanedTags,
        due: empty.due,
        stability: empty.stability,
        difficulty: empty.difficulty,
        elapsed_days: empty.elapsed_days,
        scheduled_days: empty.scheduled_days,
        learning_steps: empty.learning_steps,
        reps: empty.reps,
        lapses: empty.lapses,
        state: Number(empty.state),
        last_review: null,
        suspended: false,
      },
    });

    return this.formatCardResponse(card, { deckTitle: deck.title });
  }

  async updateCard(userId: string, cardId: string, dto: UpdateCardDto) {
    const card = await this.prisma.card.findUnique({
      where: { id: cardId },
      include: { deck: { select: { userId: true, title: true } } },
    });
    if (!card) throw new NotFoundException('Card not found');
    if (card.deck.userId !== userId) throw new ForbiddenException();

    const cleanedTags =
      dto.tags !== undefined
        ? Array.from(new Set(dto.tags.map((t) => t.trim()).filter(Boolean)))
        : undefined;

    const updated = await this.prisma.card.update({
      where: { id: cardId },
      data: {
        front: dto.front !== undefined ? dto.front.trim() : undefined,
        back: dto.back !== undefined ? dto.back.trim() : undefined,
        tags: cleanedTags,
        suspended: dto.suspended,
      },
    });

    return this.formatCardResponse(updated, { deckTitle: card.deck.title });
  }

  async deleteCard(userId: string, cardId: string) {
    const card = await this.prisma.card.findUnique({
      where: { id: cardId },
      include: { deck: { select: { userId: true } } },
    });
    if (!card) throw new NotFoundException('Card not found');
    if (card.deck.userId !== userId) throw new ForbiddenException();
    await this.prisma.card.delete({ where: { id: cardId } });
  }

  async getReviewQueue(
    userId: string,
    query: { deckId?: string; planId?: string },
  ) {
    const now = new Date();
    const { todayStartUtc, todayEndUtc } = await this.getUserTimezoneContext(
      userId,
      now,
    );

    const decks = await this.prisma.deck.findMany({
      where: {
        userId,
        ...(query.deckId ? { id: query.deckId } : {}),
        ...(query.planId ? { planId: query.planId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    if (query.deckId && decks.length === 0) {
      throw new NotFoundException('Deck not found');
    }

    const deckIds = decks.map((d) => d.id);
    if (deckIds.length === 0) {
      const progression = await this.getProgression(userId, now);
      return {
        cards: [],
        counts: { reviewsDue: 0, newCount: 0, total: 0 },
        progression,
      };
    }

    const [dueReviewCards, newCards, todayNewLogs, progression] =
      await Promise.all([
        this.prisma.card.findMany({
          where: {
            deckId: { in: deckIds },
            suspended: false,
            state: { not: 0 },
            due: { lte: todayEndUtc },
          },
          orderBy: [{ due: 'asc' }, { createdAt: 'asc' }],
        }),
        this.prisma.card.findMany({
          where: {
            deckId: { in: deckIds },
            suspended: false,
            state: 0,
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        this.prisma.reviewLog.findMany({
          where: {
            card: { deckId: { in: deckIds } },
            state: 0,
            reviewedAt: { gte: todayStartUtc, lte: todayEndUtc },
          },
          select: {
            cardId: true,
            card: { select: { deckId: true } },
          },
        }),
        this.getProgression(userId, now),
      ]);

    const deckMap = new Map(decks.map((d) => [d.id, d]));
    const introducedByDeck = new Map<string, Set<string>>();
    for (const log of todayNewLogs) {
      const set = introducedByDeck.get(log.card.deckId) ?? new Set<string>();
      set.add(log.cardId);
      introducedByDeck.set(log.card.deckId, set);
    }

    const newTakenByDeck = new Map<string, number>();
    const selectedNewCards: PrismaCard[] = [];
    for (const card of newCards) {
      const deck = deckMap.get(card.deckId);
      if (!deck) continue;
      const introduced = introducedByDeck.get(deck.id)?.size ?? 0;
      const allowance = Math.max(0, deck.newPerDay - introduced);
      const taken = newTakenByDeck.get(deck.id) ?? 0;
      if (taken < allowance) {
        selectedNewCards.push(card);
        newTakenByDeck.set(deck.id, taken + 1);
      }
    }

    // Reviews first, then new cards
    const ordered = [...dueReviewCards, ...selectedNewCards];

    return {
      cards: ordered.map((c) =>
        this.formatCardResponse(c, {
          includeIntervalsAt: now,
          deckTitle: deckMap.get(c.deckId)?.title,
        }),
      ),
      counts: {
        reviewsDue: dueReviewCards.length,
        newCount: selectedNewCards.length,
        total: ordered.length,
      },
      progression,
    };
  }

  async reviewCard(userId: string, cardId: string, rating: 1 | 2 | 3 | 4) {
    const card = await this.prisma.card.findUnique({
      where: { id: cardId },
      include: { deck: true },
    });
    if (!card) throw new NotFoundException('Card not found');
    if (card.deck.userId !== userId) throw new ForbiddenException();
    if (card.suspended) {
      throw new BadRequestException('Cannot review a suspended card');
    }

    const now = new Date();
    const { todayKey, todayStartUtc, todayEndUtc } =
      await this.getUserTimezoneContext(userId, now);

    if (card.state === 0) {
      const todayNewLogs = await this.prisma.reviewLog.findMany({
        where: {
          card: { deckId: card.deckId },
          state: 0,
          reviewedAt: { gte: todayStartUtc, lte: todayEndUtc },
        },
        select: { cardId: true },
      });
      const distinctNew = new Set(todayNewLogs.map((l) => l.cardId)).size;
      if (distinctNew >= card.deck.newPerDay) {
        throw new BadRequestException(
          'Daily new-card limit reached for this deck',
        );
      }
    }

    const grade = rating;
    const result = this.scheduler.next(this.toFsrsCard(card), now, grade);

    const [updatedCard] = await this.prisma.$transaction([
      this.prisma.card.update({
        where: { id: card.id },
        data: {
          due: result.card.due,
          stability: result.card.stability,
          difficulty: result.card.difficulty,
          elapsed_days: result.card.elapsed_days,
          scheduled_days: result.card.scheduled_days,
          learning_steps: result.card.learning_steps,
          reps: result.card.reps,
          lapses: result.card.lapses,
          state: Number(result.card.state),
          last_review: result.card.last_review ?? now,
        },
      }),
      this.prisma.reviewLog.create({
        data: {
          cardId: card.id,
          rating: Number(result.log.rating),
          reviewedAt: result.log.review,
          state: Number(result.log.state),
          due: result.log.due,
          stability: result.log.stability,
          difficulty: result.log.difficulty,
          elapsed_days: result.log.elapsed_days,
          last_elapsed_days: result.log.last_elapsed_days,
          scheduled_days: result.log.scheduled_days,
          learning_steps: result.log.learning_steps,
        },
      }),
    ]);

    const deckSummaries = await this.computeDeckSummaries(
      userId,
      todayStartUtc,
      todayEndUtc,
    );
    const thisDeckSummary = deckSummaries.find((d) => d.id === card.deckId);
    const deckDoneForToday = (thisDeckSummary?.cardsToReview ?? 0) === 0;

    let completionHabitCompleted: string | null = null;
    if (deckDoneForToday && card.deck.completionHabitId) {
      completionHabitCompleted = await this.markHabitCompletedForDate(
        userId,
        card.deck.completionHabitId,
        todayKey,
      );
    }

    const stillDueToday = updatedCard.due.getTime() <= todayEndUtc.getTime();
    const formatted = this.formatCardResponse(updatedCard, {
      includeIntervalsAt: stillDueToday ? now : undefined,
      deckTitle: card.deck.title,
    });

    const progression = await this.getProgression(userId, now);

    return {
      card: formatted,
      requeueCard: stillDueToday ? formatted : null,
      deckDoneForToday,
      completionHabitCompleted,
      ankiHabitCompleted: completionHabitCompleted,
      progression,
    };
  }

  async importCards(userId: string, deckId: string, dto: ImportCardsDto) {
    const deck = await this.prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) throw new NotFoundException('Deck not found');
    if (deck.userId !== userId) throw new ForbiddenException();

    const parsed = parseCardsImport(dto.content, dto.format);
    if (parsed.length === 0) {
      return { added: 0, duplicatesSkipped: 0 };
    }

    const existing = await this.prisma.card.findMany({
      where: { deckId },
      select: { front: true },
    });
    const seenFronts = new Set(existing.map((c) => c.front.trim()));

    const now = new Date();
    const empty = createEmptyCard(now);
    const toCreate: Array<{
      deckId: string;
      front: string;
      back: string;
      tags: string[];
      due: Date;
      stability: number;
      difficulty: number;
      elapsed_days: number;
      scheduled_days: number;
      learning_steps: number;
      reps: number;
      lapses: number;
      state: number;
      last_review: null;
      suspended: boolean;
    }> = [];
    let duplicatesSkipped = 0;

    for (const item of parsed) {
      const normalizedFront = item.front.trim();
      if (seenFronts.has(normalizedFront)) {
        duplicatesSkipped += 1;
        continue;
      }
      seenFronts.add(normalizedFront);
      toCreate.push({
        deckId,
        front: normalizedFront,
        back: item.back.trim(),
        tags: item.tags,
        due: empty.due,
        stability: empty.stability,
        difficulty: empty.difficulty,
        elapsed_days: empty.elapsed_days,
        scheduled_days: empty.scheduled_days,
        learning_steps: empty.learning_steps,
        reps: empty.reps,
        lapses: empty.lapses,
        state: Number(empty.state),
        last_review: null,
        suspended: false,
      });
    }

    if (toCreate.length > 0) {
      await this.prisma.card.createMany({ data: toCreate });
    }

    return {
      added: toCreate.length,
      duplicatesSkipped,
    };
  }

  async exportCards(
    userId: string,
    deckId: string,
    format: 'txt' | 'csv' = 'txt',
  ) {
    const deck = await this.prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) throw new NotFoundException('Deck not found');
    if (deck.userId !== userId) throw new ForbiddenException();

    const cards = await this.prisma.card.findMany({
      where: { deckId },
      orderBy: { createdAt: 'asc' },
      select: { front: true, back: true, tags: true },
    });

    const ext = format === 'csv' ? 'csv' : 'txt';
    const safeTitle =
      deck.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'deck';

    return {
      filename: `${safeTitle}.${ext}`,
      format: ext,
      count: cards.length,
      content: exportCardsText(cards, ext),
    };
  }
}
