import { exportCardsText, parseCardsImport } from './anki-format.utils';
import {
  computeLevelProgress,
  computeStudyStreak,
  computeStudyXp,
  evaluatePhases,
  xpForLevel,
} from './study-progression.utils';
import {
  dateKeyInTimezone,
  dayBoundsUtcForTimezone,
} from './study-timezone.utils';

describe('Study Progression, Anki Format & Timezone Utils', () => {
  describe('XP and Level Curve', () => {
    it('caps daily review XP at 100 per day while summing sessions and checkpoints', () => {
      const reviewsByDate = new Map<string, number>([
        ['2026-12-07', 145], // capped at 100
        ['2026-12-08', 40], // 40
        ['2026-12-09', 100], // 100
      ]);

      const xp = computeStudyXp({
        reviewsByDate,
        completedSessionsCount: 3, // 60
        passedCheckpointsCount: 2, // 200
      });

      expect(xp.reviewXp).toBe(240);
      expect(xp.sessionXp).toBe(60);
      expect(xp.checkpointXp).toBe(200);
      expect(xp.totalXp).toBe(500);
    });

    it('derives level and level progress cleanly across thresholds', () => {
      expect(xpForLevel(1)).toBe(0);
      expect(xpForLevel(2)).toBe(100);
      expect(xpForLevel(3)).toBe(225);
      expect(xpForLevel(4)).toBe(375);

      expect(computeLevelProgress(0)).toEqual({
        level: 1,
        totalXp: 0,
        currentLevelXp: 0,
        nextLevelXp: 100,
      });

      expect(computeLevelProgress(99)).toEqual({
        level: 1,
        totalXp: 99,
        currentLevelXp: 99,
        nextLevelXp: 100,
      });

      expect(computeLevelProgress(100)).toEqual({
        level: 2,
        totalXp: 100,
        currentLevelXp: 0,
        nextLevelXp: 125,
      });

      expect(computeLevelProgress(225)).toEqual({
        level: 3,
        totalXp: 225,
        currentLevelXp: 0,
        nextLevelXp: 150,
      });
    });
  });

  describe('Study Streak with Floor Days', () => {
    it('preserves streak across floor days without incrementing for unstudied floor days', () => {
      const streak = computeStudyStreak({
        todayKey: '2026-12-09',
        studiedDateKeys: new Set(['2026-12-09', '2026-12-07', '2026-12-05']),
        floorDateKeys: new Set(['2026-12-08', '2026-12-06']),
      });
      expect(streak).toBe(3);
    });

    it('does not break yesterday streak when today has not been studied yet', () => {
      const streak = computeStudyStreak({
        todayKey: '2026-12-09',
        studiedDateKeys: new Set(['2026-12-08', '2026-12-07']),
        floorDateKeys: new Set(),
      });
      expect(streak).toBe(2);
    });

    it('breaks streak on a missed day without floorDay', () => {
      const streak = computeStudyStreak({
        todayKey: '2026-12-09',
        studiedDateKeys: new Set(['2026-12-09', '2026-12-07']),
        floorDateKeys: new Set(),
      });
      expect(streak).toBe(1);
    });
  });

  describe('Phase Unlocking', () => {
    it('keeps next phase locked until all sessions and boss checkpoint are completed', () => {
      const t0 = new Date('2026-12-01T00:00:00Z');
      const basePhases = [
        {
          id: 'p1',
          title: 'Phase 1',
          order: 1,
          endsWithCheckpoint: true,
          checkpointPassedAt: null as Date | null,
          createdAt: t0,
          sessions: [
            {
              id: 's1',
              order: 1,
              title: 'Build 1',
              details: null,
              kind: 'build',
              completedAt: t0,
              notes: null,
              createdAt: t0,
            },
          ],
        },
        {
          id: 'p2',
          title: 'Phase 2',
          order: 2,
          endsWithCheckpoint: false,
          checkpointPassedAt: null,
          createdAt: t0,
          sessions: [
            {
              id: 's2',
              order: 1,
              title: 'Rebuild 1',
              details: null,
              kind: 'rebuild',
              completedAt: null,
              notes: null,
              createdAt: t0,
            },
          ],
        },
      ];

      const beforeCheckpoint = evaluatePhases(basePhases);
      expect(beforeCheckpoint[0].unlocked).toBe(true);
      expect(beforeCheckpoint[0].awaitingCheckpoint).toBe(true);
      expect(beforeCheckpoint[0].isComplete).toBe(false);
      expect(beforeCheckpoint[1].unlocked).toBe(false);
      expect(beforeCheckpoint[1].status).toBe('locked');

      basePhases[0].checkpointPassedAt = new Date('2026-12-02T00:00:00Z');
      const afterCheckpoint = evaluatePhases(basePhases);
      expect(afterCheckpoint[0].isComplete).toBe(true);
      expect(afterCheckpoint[0].status).toBe('done');
      expect(afterCheckpoint[1].unlocked).toBe(true);
      expect(afterCheckpoint[1].status).toBe('current');
    });
  });

  describe('Anki Plain-Text & CSV Import/Export', () => {
    it('parses Anki Notes in Plain Text with header directives, tags, and code blocks', () => {
      const ankiTxt = [
        '#separator:tab',
        '#html:false',
        '#tags column:3',
        'What is `EXPLAIN ANALYZE`?\tExecutes query and shows actual timings.\tpostgres sql::perf',
        '"Write a CTE"\t"```sql\nWITH cte AS (SELECT 1)\nSELECT * FROM cte;\n```"\tsql cte',
      ].join('\n');

      const parsed = parseCardsImport(ankiTxt);
      expect(parsed).toHaveLength(2);
      expect(parsed[0]).toEqual({
        front: 'What is `EXPLAIN ANALYZE`?',
        back: 'Executes query and shows actual timings.',
        tags: ['postgres', 'sql::perf'],
      });
      expect(parsed[1].front).toBe('Write a CTE');
      expect(parsed[1].back).toContain('WITH cte AS (SELECT 1)');
      expect(parsed[1].tags).toEqual(['sql', 'cte']);

      // Round-trip both txt and csv exports
      const exportedTxt = exportCardsText(parsed, 'txt');
      expect(parseCardsImport(exportedTxt, 'txt')).toEqual(parsed);

      const exportedCsv = exportCardsText(parsed, 'csv');
      expect(parseCardsImport(exportedCsv, 'csv')).toEqual(parsed);
    });
  });

  describe('Timezone Day Boundaries', () => {
    it('maps UTC instants and day bounds accurately for Asia/Manila', () => {
      // 2026-12-09 20:00 UTC is 2026-12-10 04:00 in Asia/Manila (+08:00)
      const instant = new Date('2026-12-09T20:00:00.000Z');
      expect(dateKeyInTimezone(instant, 'UTC')).toBe('2026-12-09');
      expect(dateKeyInTimezone(instant, 'Asia/Manila')).toBe('2026-12-10');

      const bounds = dayBoundsUtcForTimezone('2026-12-10', 'Asia/Manila');
      expect(bounds.startUtc.toISOString()).toBe('2026-12-09T16:00:00.000Z');
      expect(bounds.endUtc.toISOString()).toBe('2026-12-10T15:59:59.999Z');
    });
  });
});
