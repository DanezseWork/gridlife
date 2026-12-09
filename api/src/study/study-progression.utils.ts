import { addDaysToDateKey } from '../common/date.utils';
import type {
  StudyPlanSchedule,
  StudySessionContentV1,
} from './session-content.validator';
import { normalizeTimezone } from './study-timezone.utils';

export const XP_PER_REVIEW = 1;
export const DAILY_REVIEW_XP_CAP = 100;
export const XP_PER_SESSION = 20;
export const XP_DELIVERABLE_BONUS = 5;
export const XP_PER_CHECKPOINT = 100;
export const CHECKPOINT_SOLO_THRESHOLD = 0.8;

export function hasSubmittedDeliverable(deliverable: unknown): boolean {
  if (
    !deliverable ||
    typeof deliverable !== 'object' ||
    Array.isArray(deliverable)
  ) {
    return false;
  }
  const rec = deliverable as Record<string, unknown>;
  const url = typeof rec.url === 'string' ? rec.url.trim() : '';
  const text = typeof rec.text === 'string' ? rec.text.trim() : '';
  return url.length > 0 || text.length > 0;
}

export function xpForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return (25 * (safeLevel - 1) * (safeLevel + 6)) / 2;
}

export function computeLevelProgress(rawXp: number): {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
} {
  const totalXp = Math.max(0, Math.floor(rawXp));
  let level = 1 + Math.floor((-7 + Math.sqrt(49 + (8 * totalXp) / 25)) / 2);

  while (xpForLevel(level + 1) <= totalXp) {
    level += 1;
  }
  while (level > 1 && xpForLevel(level) > totalXp) {
    level -= 1;
  }

  const floorXp = xpForLevel(level);
  const nextLevelXp = 100 + 25 * (level - 1);
  return {
    level,
    totalXp,
    currentLevelXp: totalXp - floorXp,
    nextLevelXp,
  };
}

export function computeStudyXp(params: {
  reviewsByDate: ReadonlyMap<string, number>;
  completedSessionsCount: number;
  deliverableBonusesCount?: number;
  passedCheckpointsCount: number;
}): {
  reviewXp: number;
  sessionXp: number;
  checkpointXp: number;
  totalXp: number;
} {
  let reviewXp = 0;
  for (const count of params.reviewsByDate.values()) {
    if (count > 0) {
      reviewXp += Math.min(count * XP_PER_REVIEW, DAILY_REVIEW_XP_CAP);
    }
  }

  const sessionXp =
    Math.max(0, params.completedSessionsCount) * XP_PER_SESSION +
    Math.max(0, params.deliverableBonusesCount ?? 0) * XP_DELIVERABLE_BONUS;
  const checkpointXp =
    Math.max(0, params.passedCheckpointsCount) * XP_PER_CHECKPOINT;

  return {
    reviewXp,
    sessionXp,
    checkpointXp,
    totalXp: reviewXp + sessionXp + checkpointXp,
  };
}

export function computeStudyStreak(params: {
  todayKey: string;
  studiedDateKeys: ReadonlySet<string>;
  floorDateKeys: ReadonlySet<string>;
}): number {
  const { todayKey, studiedDateKeys, floorDateKeys } = params;
  if (studiedDateKeys.size === 0) {
    return 0;
  }

  let minDateKey = todayKey;
  for (const d of studiedDateKeys) {
    if (d < minDateKey) minDateKey = d;
  }
  for (const d of floorDateKeys) {
    if (d < minDateKey) minDateKey = d;
  }

  let streak = studiedDateKeys.has(todayKey) ? 1 : 0;
  let cursor = addDaysToDateKey(todayKey, -1);

  while (cursor >= minDateKey) {
    if (studiedDateKeys.has(cursor)) {
      streak += 1;
      cursor = addDaysToDateKey(cursor, -1);
    } else if (floorDateKeys.has(cursor)) {
      cursor = addDaysToDateKey(cursor, -1);
    } else {
      break;
    }
  }

  return streak;
}

export interface PhaseSessionSnapshot {
  id: string;
  order: number;
  title: string;
  details: string | null;
  kind: string;
  completedAt: Date | null;
  notes: string | null;
  createdAt: Date;
}

export interface PhaseSnapshot {
  id: string;
  title: string;
  order: number;
  endsWithCheckpoint: boolean;
  checkpointPassedAt: Date | null;
  createdAt: Date;
  sessions: PhaseSessionSnapshot[];
}

export interface EvaluatedPhase<T extends PhaseSnapshot = PhaseSnapshot> {
  phase: T;
  unlocked: boolean;
  isComplete: boolean;
  status: 'done' | 'current' | 'locked';
  totalSessions: number;
  completedSessions: number;
  awaitingCheckpoint: boolean;
}

export function evaluatePhases<T extends PhaseSnapshot>(
  phases: readonly T[],
): EvaluatedPhase<T>[] {
  const sorted = [...phases].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  let previousAllComplete = true;

  return sorted.map((phase, idx) => {
    const unlocked = idx === 0 ? true : previousAllComplete;
    const totalSessions = phase.sessions.length;
    const completedSessions = phase.sessions.filter(
      (s) => s.completedAt !== null,
    ).length;
    const allSessionsDone = completedSessions === totalSessions;
    const checkpointPassed = phase.checkpointPassedAt !== null;
    const isComplete =
      (totalSessions > 0 || phase.endsWithCheckpoint) &&
      allSessionsDone &&
      (!phase.endsWithCheckpoint || checkpointPassed);

    const awaitingCheckpoint =
      unlocked &&
      allSessionsDone &&
      phase.endsWithCheckpoint &&
      !checkpointPassed;

    const status: 'done' | 'current' | 'locked' = isComplete
      ? 'done'
      : unlocked
        ? 'current'
        : 'locked';

    previousAllComplete = previousAllComplete && isComplete;

    return {
      phase,
      unlocked,
      isComplete,
      status,
      totalSessions,
      completedSessions,
      awaitingCheckpoint,
    };
  });
}

export interface RubricScoreEntry {
  criterion: string;
  skill?: string;
  score: 0 | 1 | 2;
}

export interface PhaseSkillReadinessItem {
  skill: string;
  bestScore: 0 | 1 | 2 | null;
}

export interface PhaseCheckpointReadiness {
  threshold: number;
  skills: PhaseSkillReadinessItem[];
  soloSkillsCount: number;
  totalSkillsCount: number;
  hasQualifyingCheckpointAttempt: boolean;
  latestCheckpointPassedThreshold: boolean | null;
  failedAttemptWeakSkills: string[];
}

export function parseRubricScores(raw: unknown): RubricScoreEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: RubricScoreEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const criterion =
      typeof rec.criterion === 'string' ? rec.criterion.trim() : '';
    const score = rec.score;
    if (
      !criterion ||
      typeof score !== 'number' ||
      (score !== 0 && score !== 1 && score !== 2)
    ) {
      continue;
    }
    const skill =
      typeof rec.skill === 'string' && rec.skill.trim()
        ? rec.skill.trim()
        : undefined;
    entries.push({ criterion, ...(skill ? { skill } : {}), score });
  }
  return entries;
}

export function evaluateCheckpointAttemptRubric(
  scores: readonly RubricScoreEntry[],
  expectedCriteriaCount: number,
  threshold = CHECKPOINT_SOLO_THRESHOLD,
): {
  qualifies: boolean;
  soloRatio: number;
  hasNotYet: boolean;
  weakSkills: string[];
} {
  if (scores.length === 0) {
    if (expectedCriteriaCount === 0) {
      return {
        qualifies: true,
        soloRatio: 1,
        hasNotYet: false,
        weakSkills: [],
      };
    }
    return {
      qualifies: false,
      soloRatio: 0,
      hasNotYet: false,
      weakSkills: [],
    };
  }

  const total = Math.max(scores.length, expectedCriteriaCount);
  const soloCount = scores.filter((s) => s.score === 2).length;
  const hasNotYet =
    scores.some((s) => s.score === 0) || scores.length < expectedCriteriaCount;
  const soloRatio = total > 0 ? soloCount / total : 0;

  const weakSkills = Array.from(
    new Set(
      scores
        .filter((s) => s.score < 2)
        .map((s) => (s.skill?.trim() ? s.skill.trim() : s.criterion.trim()))
        .filter(Boolean),
    ),
  );

  return {
    qualifies: !hasNotYet && soloRatio >= threshold,
    soloRatio,
    hasNotYet,
    weakSkills,
  };
}

export function computePhaseCheckpointReadiness(params: {
  sessions: ReadonlyArray<{
    id: string;
    kind: string;
    content: StudySessionContentV1 | null;
    attempts: ReadonlyArray<{
      id: string;
      status: string;
      finishedAt: Date | null;
      rubricScores: unknown;
    }>;
  }>;
  threshold?: number;
}): PhaseCheckpointReadiness {
  const threshold = params.threshold ?? CHECKPOINT_SOLO_THRESHOLD;
  const skillOrder: string[] = [];
  const bestBySkill = new Map<string, 0 | 1 | 2 | null>();

  const registerSkill = (rawSkill?: string) => {
    const sk = rawSkill?.trim();
    if (!sk) return;
    if (!bestBySkill.has(sk)) {
      skillOrder.push(sk);
      bestBySkill.set(sk, null);
    }
  };

  for (const sess of params.sessions) {
    if (sess.content) {
      for (const sk of sess.content.skills ?? []) {
        registerSkill(sk);
      }
      for (const rb of sess.content.rubric ?? []) {
        registerSkill(rb.skill);
      }
    }
  }

  for (const sess of params.sessions) {
    const rubricDefs = sess.content?.rubric ?? [];
    for (const att of sess.attempts) {
      if (att.status !== 'finished') continue;
      const scores = parseRubricScores(att.rubricScores);
      scores.forEach((entry, idx) => {
        const inferredSkill =
          entry.skill ??
          rubricDefs.find((r) => r.criterion === entry.criterion)?.skill ??
          rubricDefs[idx]?.skill;
        if (!inferredSkill) return;
        registerSkill(inferredSkill);
        const prev = bestBySkill.get(inferredSkill) ?? null;
        if (prev === null || entry.score > prev) {
          bestBySkill.set(inferredSkill, entry.score);
        }
      });
    }
  }

  const skills: PhaseSkillReadinessItem[] = skillOrder.map((skill) => ({
    skill,
    bestScore: bestBySkill.get(skill) ?? null,
  }));
  const soloSkillsCount = skills.filter((s) => s.bestScore === 2).length;

  let hasQualifyingCheckpointAttempt = false;
  let latestCheckpointTime = -1;
  let latestCheckpointPassedThreshold: boolean | null = null;
  let failedAttemptWeakSkills: string[] = [];

  for (const sess of params.sessions) {
    if (sess.kind !== 'checkpoint') continue;
    const rubricDefs = sess.content?.rubric ?? [];
    const expectedCount =
      rubricDefs.length > 0 ? rubricDefs.length : skills.length;

    for (const att of sess.attempts) {
      if (att.status !== 'finished') continue;
      const rawScores = parseRubricScores(att.rubricScores).map((s, idx) => ({
        ...s,
        skill:
          s.skill ??
          rubricDefs.find((r) => r.criterion === s.criterion)?.skill ??
          rubricDefs[idx]?.skill,
      }));
      const evalRes = evaluateCheckpointAttemptRubric(
        rawScores,
        expectedCount,
        threshold,
      );
      if (evalRes.qualifies) {
        hasQualifyingCheckpointAttempt = true;
      }

      const ts = att.finishedAt ? att.finishedAt.getTime() : 0;
      if (ts >= latestCheckpointTime) {
        latestCheckpointTime = ts;
        latestCheckpointPassedThreshold = evalRes.qualifies;
        failedAttemptWeakSkills = evalRes.qualifies ? [] : evalRes.weakSkills;
      }
    }
  }

  return {
    threshold,
    skills,
    soloSkillsCount,
    totalSkillsCount: skills.length,
    hasQualifyingCheckpointAttempt,
    latestCheckpointPassedThreshold,
    failedAttemptWeakSkills,
  };
}

const SHORT_WEEKDAYS = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

export function formatScheduleTimeCompact(time?: string): string {
  if (!time) return '';
  const match = /^0?(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return time.trim();
  return `${Number(match[1])}:${match[2]}`;
}

export function formatNextPlanScheduleLabel(
  schedule: StudyPlanSchedule | null | undefined,
  now: Date,
  timezone: string,
  completedSessionToday = false,
): string | null {
  if (
    !schedule ||
    !Array.isArray(schedule.days) ||
    schedule.days.length === 0
  ) {
    return null;
  }

  const validDays = schedule.days.filter(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6,
  );
  if (validDays.length === 0) return null;

  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(now);

  const wkStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const currentWeekday = Math.max(
    0,
    SHORT_WEEKDAYS.findIndex(
      (w) => w.toLowerCase() === wkStr.slice(0, 3).toLowerCase(),
    ),
  );
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const currentHHMM = `${String(rawHour === 24 ? 0 : rawHour).padStart(2, '0')}:${parts.find((p) => p.type === 'minute')?.value ?? '00'}`;

  const daySet = new Set(validDays);
  const compactTime = formatScheduleTimeCompact(schedule.time);

  for (let offset = 0; offset <= 7; offset += 1) {
    const candidateDay = (currentWeekday + offset) % 7;
    if (!daySet.has(candidateDay)) continue;
    if (offset === 0) {
      if (completedSessionToday) continue;
      if (schedule.time && currentHHMM > schedule.time) continue;
    }
    const dayLabel = SHORT_WEEKDAYS[candidateDay];
    return compactTime ? `${dayLabel} ${compactTime}` : dayLabel;
  }

  const fallbackDay = SHORT_WEEKDAYS[validDays[0]];
  return compactTime ? `${fallbackDay} ${compactTime}` : fallbackDay;
}

export function formatFsrsInterval(now: Date, due: Date): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const minutes = diffMs / 60_000;
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours)}h`;
  const days = hours / 24;
  if (days < 30) return `${Math.round(days)}d`;
  if (days < 365) {
    return `${(days / 30).toFixed(1).replace(/\.0$/, '')}mo`;
  }
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}y`;
}
