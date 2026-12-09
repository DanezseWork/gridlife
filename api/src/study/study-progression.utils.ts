import { addDaysToDateKey } from '../common/date.utils';

export const XP_PER_REVIEW = 1;
export const DAILY_REVIEW_XP_CAP = 100;
export const XP_PER_SESSION = 20;
export const XP_PER_CHECKPOINT = 100;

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

  const sessionXp = Math.max(0, params.completedSessionsCount) * XP_PER_SESSION;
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
