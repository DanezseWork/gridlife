import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Card as PrismaCard } from '@prisma/client';
import { createEmptyCard, fsrs, Rating, type Card as FsrsCard } from 'ts-fsrs';
import {
  addDaysToDateKey,
  formatDateKeyUtc,
  parseDateKey,
} from '../common/date.utils';
import { PrismaService } from '../prisma.service';
import { exportCardsText, parseCardsImport } from './anki-format.utils';
import {
  CompleteStudySessionDto,
  CreateCardDto,
  CreateDeckDto,
  CreateStudyPhaseDto,
  CreateStudyPlanDto,
  CreateStudySessionDto,
  ImportCardsDto,
  UpdateCardDto,
  UpdateDeckDto,
  UpdateStudyPhaseDto,
  UpdateStudyPlanDto,
  UpdateStudySessionDto,
} from './dto/study.dto';
import {
  computeLevelProgress,
  computeStudyStreak,
  computeStudyXp,
  DAILY_REVIEW_XP_CAP,
  evaluatePhases,
  formatFsrsInterval,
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

  private async markAnkiHabitIfExists(
    userId: string,
    todayKey: string,
  ): Promise<string | null> {
    const habits = await this.prisma.habit.findMany({
      where: { userId, archivedAt: null },
      select: { id: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    const match = habits.find((h) => h.name.trim().toLowerCase() === 'anki');
    if (!match) return null;
    return this.markHabitCompletedForDate(userId, match.id, todayKey);
  }

  async getProgression(userId: string, now = new Date()) {
    const { timezone, todayKey } = await this.getUserTimezoneContext(
      userId,
      now,
    );

    const [reviewLogs, completedSessions, passedCheckpoints, floorCheckins] =
      await Promise.all([
        this.prisma.reviewLog.findMany({
          where: { card: { deck: { userId } } },
          select: { rating: true, reviewedAt: true },
        }),
        this.prisma.studySession.findMany({
          where: {
            phase: { plan: { userId } },
            completedAt: { not: null },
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
      reviewsByDate.set(dateKey, (reviewsByDate.get(dateKey) ?? 0) + 1);
      studiedDateKeys.add(dateKey);
      if (dateKey === todayKey) {
        todayReviews += 1;
        if (log.rating >= 2) {
          todayPassedReviews += 1;
        }
      }
    }

    let todaySessions = 0;
    for (const sess of completedSessions) {
      if (!sess.completedAt) continue;
      const dateKey = dateKeyInTimezone(sess.completedAt, timezone);
      studiedDateKeys.add(dateKey);
      if (dateKey === todayKey) {
        todaySessions += 1;
      }
    }

    let todayCheckpoints = 0;
    for (const cp of passedCheckpoints) {
      if (!cp.checkpointPassedAt) continue;
      const dateKey = dateKeyInTimezone(cp.checkpointPassedAt, timezone);
      if (dateKey === todayKey) {
        todayCheckpoints += 1;
      }
    }

    const floorDateKeys = new Set(
      floorCheckins.map((c) => formatDateKeyUtc(c.date)),
    );

    const xpBreakdown = computeStudyXp({
      reviewsByDate,
      completedSessionsCount: completedSessions.length,
      passedCheckpointsCount: passedCheckpoints.length,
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
      todayReviewXp +
      todaySessions * XP_PER_SESSION +
      todayCheckpoints * XP_PER_CHECKPOINT;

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

    const [plans, progression, deckSummaries] = await Promise.all([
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
              },
            },
          },
        },
      }),
      this.getProgression(userId, now),
      this.computeDeckSummaries(userId, todayStartUtc, todayEndUtc),
    ]);

    const formattedPlans = plans.map((plan) => {
      const evaluated = evaluatePhases(plan.phases);
      const currentEval =
        evaluated.find((p) => p.unlocked && !p.isComplete) ?? null;

      let nextSession: {
        id: string;
        phaseId: string;
        phaseTitle: string;
        order: number;
        title: string;
        details: string | null;
        kind: string;
      } | null = null;

      if (currentEval) {
        const candidate = currentEval.phase.sessions.find(
          (s) => s.completedAt === null,
        );
        if (candidate) {
          nextSession = {
            id: candidate.id,
            phaseId: currentEval.phase.id,
            phaseTitle: currentEval.phase.title,
            order: candidate.order,
            title: candidate.title,
            details: candidate.details,
            kind: candidate.kind,
          };
        }
      }

      let totalSessions = 0;
      let completedSessions = 0;
      let sessionsDone14d = 0;

      for (const ep of evaluated) {
        totalSessions += ep.totalSessions;
        completedSessions += ep.completedSessions;
        for (const sess of ep.phase.sessions) {
          if (!sess.completedAt) continue;
          const completedKey = dateKeyInTimezone(sess.completedAt, timezone);
          if (completedKey >= windowStartKey && completedKey <= todayKey) {
            sessionsDone14d += 1;
          }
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
        phases: evaluated.map((ep) => ({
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
          totalSessions: ep.totalSessions,
          completedSessions: ep.completedSessions,
          sessions: ep.phase.sessions.map((s) => ({
            id: s.id,
            phaseId: ep.phase.id,
            order: s.order,
            title: s.title,
            details: s.details,
            kind: s.kind,
            completedAt: s.completedAt ? s.completedAt.toISOString() : null,
            notes: s.notes,
          })),
        })),
      };
    });

    return {
      today: todayKey,
      timezone,
      progression,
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
    const plan = await this.prisma.studyPlan.create({
      data: {
        userId,
        title: dto.title.trim(),
        goal: dto.goal?.trim() ?? '',
        targetDate: dto.targetDate ? parseDateKey(dto.targetDate) : null,
        color: dto.color ?? '#00ffff',
        icon: dto.icon ?? 'graduation-cap',
        linkedHabitId: dto.linkedHabitId ?? null,
      },
    });
    return {
      ...plan,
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

  async createSession(
    userId: string,
    phaseId: string,
    dto: CreateStudySessionDto,
  ) {
    const phase = await this.prisma.studyPhase.findUnique({
      where: { id: phaseId },
      include: {
        plan: { select: { userId: true } },
        sessions: { select: { order: true } },
      },
    });
    if (!phase) throw new NotFoundException('Phase not found');
    if (phase.plan.userId !== userId) throw new ForbiddenException();

    const maxOrder = phase.sessions.reduce(
      (max, s) => (s.order > max ? s.order : max),
      0,
    );

    return this.prisma.studySession.create({
      data: {
        phaseId,
        order: dto.order ?? maxOrder + 1,
        title: dto.title.trim(),
        kind: dto.kind,
        details: dto.details?.trim() ? dto.details.trim() : null,
      },
    });
  }

  async updateSession(
    userId: string,
    sessionId: string,
    dto: UpdateStudySessionDto,
  ) {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      include: {
        phase: { include: { plan: { select: { userId: true } } } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.phase.plan.userId !== userId) throw new ForbiddenException();

    return this.prisma.studySession.update({
      where: { id: sessionId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        kind: dto.kind,
        order: dto.order,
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
      },
    });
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

    const nextNotes =
      dto.notes !== undefined
        ? dto.notes?.trim()
          ? dto.notes.trim()
          : null
        : session.notes;

    const updated = await this.prisma.studySession.update({
      where: { id: sessionId },
      data: {
        completedAt: session.completedAt ?? now,
        notes: nextNotes,
      },
    });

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
        completedAt: updated.completedAt?.toISOString() ?? null,
        notes: updated.notes,
      },
      habitCompleted,
      progression,
    };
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
    const deck = await this.prisma.deck.create({
      data: {
        userId,
        title: dto.title.trim(),
        planId: dto.planId ?? null,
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

    await this.prisma.deck.update({
      where: { id: deckId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        planId: dto.planId !== undefined ? dto.planId : undefined,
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

    let ankiHabitCompleted: string | null = null;
    if (deckDoneForToday) {
      ankiHabitCompleted = await this.markAnkiHabitIfExists(userId, todayKey);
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
      ankiHabitCompleted,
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
