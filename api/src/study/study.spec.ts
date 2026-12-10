import { exportCardsText, parseCardsImport } from './anki-format.utils';
import {
  validatePlanSchedule,
  validateSessionContentSafe,
} from './session-content.validator';
import { buildKindTemplateContent } from './session-templates';
import {
  CHECKPOINT_SOLO_THRESHOLD,
  computeLevelProgress,
  computePhaseCheckpointReadiness,
  computeStudyStreak,
  computeStudyXp,
  evaluatePhases,
  formatNextPlanScheduleLabel,
  xpForLevel,
} from './study-progression.utils';
import {
  dateKeyInTimezone,
  dayBoundsUtcForTimezone,
} from './study-timezone.utils';

describe('Study Progression, Content v1 Validator, Templates & Utils', () => {
  describe('XP and Level Curve (with deliverable bonus)', () => {
    it('caps daily review XP at 100/day while summing sessions (+5 deliverable) and checkpoints', () => {
      const reviewsByDate = new Map<string, number>([
        ['2026-12-07', 145], // capped at 100
        ['2026-12-08', 40], // 40
        ['2026-12-09', 100], // 100
      ]);

      const xp = computeStudyXp({
        reviewsByDate,
        completedSessionsCount: 3, // 60
        deliverableBonusesCount: 2, // +10
        passedCheckpointsCount: 2, // 200
      });

      expect(xp.reviewXp).toBe(240);
      expect(xp.sessionXp).toBe(70);
      expect(xp.checkpointXp).toBe(200);
      expect(xp.totalXp).toBe(510);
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
      expect(computeLevelProgress(100)).toEqual({
        level: 2,
        totalXp: 100,
        currentLevelXp: 0,
        nextLevelXp: 125,
      });
    });
  });

  describe('Content v1 Validation & Kind Templates', () => {
    it('validates all four kind templates cleanly against their default budgets', () => {
      for (const kind of [
        'build',
        'rebuild',
        'explain',
        'checkpoint',
      ] as const) {
        const tpl = buildKindTemplateContent(kind, {
          minutes: 60,
          phaseSkills: ['sql.joins', 'sql.group-by'],
        });
        const res = validateSessionContentSafe(tpl, {
          sessionMinutes: 60,
          materialsCount: 0,
        });
        expect(res.valid).toBe(true);
        if (kind === 'checkpoint') {
          expect(tpl.warmup).toBeUndefined();
          expect(tpl.rubric?.map((r) => r.skill)).toEqual([
            'sql.joins',
            'sql.group-by',
          ]);
        }
      }
    });

    it('rejects >8 steps, minutes overflow (> minutes + 5), bad material index, and >8 KB markdown fields', () => {
      const baseValid = {
        v: 1,
        objectives: ['Write a join query'],
        doneWhen: ['Query returns expected rows'],
        skills: ['sql.joins'],
        steps: [
          {
            title: 'Do task',
            minutes: 50,
            mode: 'do',
            body: 'Implement the query.',
            materials: [0],
          },
        ],
      };

      expect(
        validateSessionContentSafe(baseValid, {
          sessionMinutes: 60,
          materialsCount: 1,
        }).valid,
      ).toBe(true);

      // Too many steps (9 > 8)
      const nineSteps = {
        ...baseValid,
        steps: Array.from({ length: 9 }, (_, i) => ({
          title: `Step ${i + 1}`,
          minutes: 5,
          mode: 'do',
          body: 'Work',
        })),
      };
      const tooManyRes = validateSessionContentSafe(nineSteps, {
        sessionMinutes: 60,
      });
      expect(tooManyRes.valid).toBe(false);

      // Minutes overflow: warmup 10 + step 58 = 68 > 60 + 5
      const overflow = {
        ...baseValid,
        warmup: {
          minutes: 10,
          prompts: [{ q: 'Q', a: 'A' }],
        },
        steps: [
          {
            title: 'Long step',
            minutes: 58,
            mode: 'do',
            body: 'Too long',
          },
        ],
      };
      expect(
        validateSessionContentSafe(overflow, { sessionMinutes: 60 }).valid,
      ).toBe(false);

      // Bad material index (1 when materialsCount = 1)
      const badMat = {
        ...baseValid,
        steps: [
          {
            title: 'Read',
            minutes: 20,
            mode: 'read',
            body: 'Read doc',
            materials: [1],
          },
        ],
      };
      expect(
        validateSessionContentSafe(badMat, {
          sessionMinutes: 60,
          materialsCount: 1,
        }).valid,
      ).toBe(false);

      // Oversized >8 KB markdown field
      const hugeBody = {
        ...baseValid,
        steps: [
          {
            title: 'Huge',
            minutes: 20,
            mode: 'read',
            body: 'x'.repeat(9000),
          },
        ],
      };
      expect(
        validateSessionContentSafe(hugeBody, { sessionMinutes: 60 }).valid,
      ).toBe(false);
    });
  });

  describe('Checkpoint Readiness & Plan Schedule Label', () => {
    it('requires >= 80% Solo and 0 Not yet on a finished checkpoint attempt', () => {
      const checkpointContent = buildKindTemplateContent('checkpoint', {
        phaseSkills: ['s1', 's2', 's3', 's4', 's5'],
      });

      // Attempt 1: 4/5 Solo (80%), 1 Not yet (0) -> fails because of Not yet
      const failNotYet = computePhaseCheckpointReadiness({
        sessions: [
          {
            id: 'cp1',
            kind: 'checkpoint',
            content: checkpointContent,
            attempts: [
              {
                id: 'a1',
                status: 'finished',
                finishedAt: new Date('2026-12-09T10:00:00Z'),
                rubricScores: [
                  { criterion: 'c1', skill: 's1', score: 2 },
                  { criterion: 'c2', skill: 's2', score: 2 },
                  { criterion: 'c3', skill: 's3', score: 2 },
                  { criterion: 'c4', skill: 's4', score: 2 },
                  { criterion: 'c5', skill: 's5', score: 0 },
                ],
              },
            ],
          },
        ],
        threshold: CHECKPOINT_SOLO_THRESHOLD,
      });
      expect(failNotYet.hasQualifyingCheckpointAttempt).toBe(false);
      expect(failNotYet.failedAttemptWeakSkills).toEqual(['s5']);

      // Attempt 2: 4/5 Solo (80%), 1 With help (1), 0 Not yet -> qualifies!
      const passAttempt = computePhaseCheckpointReadiness({
        sessions: [
          {
            id: 'cp1',
            kind: 'checkpoint',
            content: checkpointContent,
            attempts: [
              {
                id: 'a2',
                status: 'finished',
                finishedAt: new Date('2026-12-09T11:00:00Z'),
                rubricScores: [
                  { criterion: 'c1', skill: 's1', score: 2 },
                  { criterion: 'c2', skill: 's2', score: 2 },
                  { criterion: 'c3', skill: 's3', score: 2 },
                  { criterion: 'c4', skill: 's4', score: 2 },
                  { criterion: 'c5', skill: 's5', score: 1 },
                ],
              },
            ],
          },
        ],
        threshold: CHECKPOINT_SOLO_THRESHOLD,
      });
      expect(passAttempt.hasQualifyingCheckpointAttempt).toBe(true);
      expect(passAttempt.soloSkillsCount).toBe(4);
      expect(passAttempt.totalSkillsCount).toBe(5);
    });

    it('formats next scheduled session slot such as "Fri 8:00" or "Mon 8:00"', () => {
      const schedule = validatePlanSchedule({ days: [1, 5], time: '08:00' });
      // Wednesday 2026-12-09 07:00 UTC -> next in [Mon(1), Fri(5)] is Fri 8:00
      const wed = new Date('2026-12-09T07:00:00Z');
      expect(formatNextPlanScheduleLabel(schedule, wed, 'UTC', false)).toBe(
        'Fri 8:00',
      );
      // Saturday 2026-12-12 07:00 UTC -> next is Mon 8:00
      const sat = new Date('2026-12-12T07:00:00Z');
      expect(formatNextPlanScheduleLabel(schedule, sat, 'UTC', false)).toBe(
        'Mon 8:00',
      );
    });
  });

  describe('Study Streak with Floor Days & Phase Unlocking', () => {
    it('preserves streak across floor days without incrementing for unstudied floor days', () => {
      const streak = computeStudyStreak({
        todayKey: '2026-12-09',
        studiedDateKeys: new Set(['2026-12-09', '2026-12-07', '2026-12-05']),
        floorDateKeys: new Set(['2026-12-08', '2026-12-06']),
      });
      expect(streak).toBe(3);
    });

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
          sessions: [],
        },
      ];

      expect(evaluatePhases(basePhases)[1].unlocked).toBe(false);
      basePhases[0].checkpointPassedAt = new Date('2026-12-02T00:00:00Z');
      expect(evaluatePhases(basePhases)[1].unlocked).toBe(true);
    });
  });

  describe('Anki Plain-Text & CSV Import/Export & Timezone Day Boundaries', () => {
    it('round-trips Anki txt and csv exports and computes day bounds across multiple timezones', () => {
      const ankiTxt = [
        '#separator:tab',
        '#html:false',
        '#tags column:3',
        'What is `EXPLAIN ANALYZE`?\tExecutes query and shows actual timings.\tpostgres sql::perf',
      ].join('\n');
      const parsed = parseCardsImport(ankiTxt);
      expect(parseCardsImport(exportCardsText(parsed, 'txt'), 'txt')).toEqual(
        parsed,
      );
      expect(parseCardsImport(exportCardsText(parsed, 'csv'), 'csv')).toEqual(
        parsed,
      );

      const instant = new Date('2026-12-09T23:30:00.000Z');
      expect(dateKeyInTimezone(instant, 'Europe/Berlin')).toBe('2026-12-10');
      expect(dateKeyInTimezone(instant, 'America/New_York')).toBe('2026-12-09');
      expect(dateKeyInTimezone(instant, 'Asia/Tokyo')).toBe('2026-12-10');
      expect(dateKeyInTimezone(instant, 'UTC')).toBe('2026-12-09');

      const berlinBounds = dayBoundsUtcForTimezone(
        '2026-12-10',
        'Europe/Berlin',
      );
      expect(berlinBounds.startUtc.toISOString()).toBe(
        '2026-12-09T23:00:00.000Z',
      );
    });
  });
});
