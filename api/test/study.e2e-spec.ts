import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { addDaysToDateKey, parseDateKey } from '../src/common/date.utils';
import { DEFAULT_AREAS, DEFAULT_CATEGORIES } from '../src/common/defaults';
import { PrismaService } from '../src/prisma.service';
import { dateKeyInTimezone } from '../src/study/study-timezone.utils';

interface SqlResultRow {
  result: unknown;
}

describe('Study Feature & Claude Study SQL Interface (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let userId: string;
  let loginIpCounter = 0;

  async function callSqlJson<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T> {
    const rows = await prisma.$queryRawUnsafe<SqlResultRow[]>(sql, ...params);
    return rows[0].result as T;
  }

  async function resetTestUser(timezone = 'UTC') {
    await prisma.reviewLog.deleteMany();
    await prisma.card.deleteMany();
    await prisma.deck.deleteMany();
    await prisma.studySessionAttempt.deleteMany();
    await prisma.studySessionMaterial.deleteMany();
    await prisma.studyMaterial.deleteMany();
    await prisma.studySession.deleteMany();
    await prisma.studyPhase.deleteMany();
    await prisma.studyPlan.deleteMany();
    await prisma.dailyCheckin.deleteMany();
    await prisma.checkinField.deleteMany();
    await prisma.category.deleteMany();
    await prisma.area.deleteMany();
    await prisma.subtask.deleteMany();
    await prisma.task.deleteMany();
    await prisma.plannedOccurrence.deleteMany();
    await prisma.plannedTransaction.deleteMany();
    await prisma.transaction.deleteMany();
    await prisma.wallet.deleteMany();
    await prisma.habitDaySkip.deleteMany();
    await prisma.habitLog.deleteMany();
    await prisma.habit.deleteMany();
    await prisma.userSettings.deleteMany();
    await prisma.user.deleteMany();

    const password = await bcrypt.hash('test-password', 4);
    const user = await prisma.user.create({
      data: {
        email: 'study-test@example.com',
        password,
        name: 'Study Owner',
        settings: {
          create: {
            currency: 'USD',
            timezone,
            budgetPeriod: 'monthly',
            periodAnchors: [1],
            budgetTarget: 1500,
            defaultSpendWallet: 'Cash',
            onboardedAt: new Date(),
          },
        },
        categories: {
          create: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
        },
        areas: {
          create: DEFAULT_AREAS.map((a) => ({ ...a })),
        },
        wallets: {
          create: [
            { name: 'Cash', currency: 'USD', color: '#00ffff', icon: 'wallet' },
          ],
        },
      },
    });

    userId = user.id;

    loginIpCounter += 1;
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-forwarded-for', `10.20.0.${loginIpCounter}`)
      .send({ email: 'study-test@example.com', password: 'test-password' })
      .expect(201);

    token = (loginRes.body as { data: { token: string } }).data.token;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('schedules cards with ts-fsrs through the API, respects daily new-card limit (reviews first), and marks completionHabitId done when deck finishes', async () => {
    await resetTestUser('Europe/Berlin');
    const todayKey = dateKeyInTimezone(new Date(), 'Europe/Berlin');

    const reviewHabit = await prisma.habit.create({
      data: {
        userId,
        name: 'Daily Flashcards',
        targetCount: 1,
        frequency: 'daily',
      },
    });

    // Create a deck with newPerDay = 2 and completionHabitId
    const deckRes = await request(app.getHttpServer())
      .post('/study/decks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Distributed Systems',
        newPerDay: 2,
        completionHabitId: reviewHabit.id,
      })
      .expect(201);
    const deckId = (deckRes.body as { data: { id: string } }).data.id;

    // Add 3 new cards
    const createdCardIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const cRes = await request(app.getHttpServer())
        .post(`/study/decks/${deckId}/cards`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          front: `New Card ${i}`,
          back: `Answer ${i}`,
          tags: ['dist-sys'],
        })
        .expect(201);
      createdCardIds.push((cRes.body as { data: { id: string } }).data.id);
    }

    // Also insert 1 existing Review card already due today
    const dueReviewCard = await prisma.card.create({
      data: {
        deckId,
        front: 'Existing Due Review Card',
        back: 'Raft leader election',
        tags: ['raft'],
        due: new Date(Date.now() - 60_000),
        stability: 3.5,
        difficulty: 5.0,
        elapsed_days: 3,
        scheduled_days: 3,
        reps: 2,
        lapses: 0,
        state: 2, // Review
        last_review: new Date(Date.now() - 3 * 86_400_000),
      },
    });

    // Fetch review queue: must show due review FIRST, followed by only 2 new cards (newPerDay = 2)
    const queueRes = await request(app.getHttpServer())
      .get(`/study/review-queue?deckId=${deckId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const queueBody = queueRes.body as {
      data: {
        cards: Array<{
          id: string;
          front: string;
          intervals: Record<string, string>;
        }>;
        counts: { reviewsDue: number; newCount: number; total: number };
      };
    };

    expect(queueBody.data.counts).toEqual({
      reviewsDue: 1,
      newCount: 2,
      total: 3,
    });
    expect(queueBody.data.cards[0].id).toBe(dueReviewCard.id);
    expect(typeof queueBody.data.cards[0].intervals.again).toBe('string');
    expect(typeof queueBody.data.cards[0].intervals.hard).toBe('string');
    expect(typeof queueBody.data.cards[0].intervals.good).toBe('string');
    expect(typeof queueBody.data.cards[0].intervals.easy).toBe('string');
    expect(queueBody.data.cards[1].id).toBe(createdCardIds[0]);
    expect(queueBody.data.cards[2].id).toBe(createdCardIds[1]);

    // Rate the due review card Good (3) -> gets a future due date
    const beforeReview = Date.now();
    const rateDueRes = await request(app.getHttpServer())
      .post(`/study/cards/${dueReviewCard.id}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 3 })
      .expect(200);

    const ratedDue = (
      rateDueRes.body as {
        data: {
          card: { due: string; scheduled_days: number; reps: number };
          deckDoneForToday: boolean;
        };
      }
    ).data;
    expect(new Date(ratedDue.card.due).getTime()).toBeGreaterThan(
      beforeReview + 86_400_000,
    );
    expect(ratedDue.card.reps).toBe(3);
    expect(ratedDue.deckDoneForToday).toBe(false);

    // Rate the 2 allowed new cards Easy (4) so they graduate immediately to future days
    await request(app.getHttpServer())
      .post(`/study/cards/${createdCardIds[0]}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 4 })
      .expect(200);

    const finalReviewRes = await request(app.getHttpServer())
      .post(`/study/cards/${createdCardIds[1]}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 4 })
      .expect(200);

    const finalData = (
      finalReviewRes.body as {
        data: {
          card: { due: string };
          deckDoneForToday: boolean;
          completionHabitCompleted: string | null;
        };
      }
    ).data;

    expect(new Date(finalData.card.due).getTime()).toBeGreaterThan(
      beforeReview + 86_400_000,
    );
    expect(finalData.deckDoneForToday).toBe(true);
    expect(finalData.completionHabitCompleted).toBe('Daily Flashcards');

    // Verify the linked completion habit log was created for today
    const habitLog = await prisma.habitLog.findUnique({
      where: {
        habitId_completedDate: {
          habitId: reviewHabit.id,
          completedDate: parseDateKey(todayKey),
        },
      },
    });
    expect(habitLog?.count).toBe(1);

    // Attempting to review the 3rd new card today is blocked by newPerDay = 2
    await request(app.getHttpServer())
      .post(`/study/cards/${createdCardIds[2]}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 4 })
      .expect(400);
  });

  it('enforces sequential phase unlocking with boss checkpoints and marks linkedHabitId done on session completion', async () => {
    await resetTestUser('America/New_York');
    const todayKey = dateKeyInTimezone(new Date(), 'America/New_York');

    const studyHabit = await prisma.habit.create({
      data: {
        userId,
        name: 'Morning Study',
        targetCount: 1,
        frequency: 'daily',
      },
    });

    const planRes = await request(app.getHttpServer())
      .post('/study/plans')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Postgres Mastery',
        goal: 'Deep query optimization',
        linkedHabitId: studyHabit.id,
      })
      .expect(201);
    const planId = (planRes.body as { data: { id: string } }).data.id;

    const p1Res = await request(app.getHttpServer())
      .post(`/study/plans/${planId}/phases`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Phase 1: Indexes', endsWithCheckpoint: true })
      .expect(201);
    const p1Id = (p1Res.body as { data: { id: string } }).data.id;

    const p2Res = await request(app.getHttpServer())
      .post(`/study/plans/${planId}/phases`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Phase 2: Vacuum & MVCC', endsWithCheckpoint: false })
      .expect(201);
    const p2Id = (p2Res.body as { data: { id: string } }).data.id;

    const s1Res = await request(app.getHttpServer())
      .post(`/study/phases/${p1Id}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Build B-tree benchmark', kind: 'build' })
      .expect(201);
    const s1Id = (s1Res.body as { data: { id: string } }).data.id;

    const cpSessRes = await request(app.getHttpServer())
      .post(`/study/phases/${p1Id}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Checkpoint: Indexes exam',
        kind: 'checkpoint',
        prefillSkills: ['sql.indexes'],
      })
      .expect(201);
    const cpSessId = (cpSessRes.body as { data: { id: string } }).data.id;

    const s2Res = await request(app.getHttpServer())
      .post(`/study/phases/${p2Id}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Explain MVCC tuples', kind: 'explain' })
      .expect(201);
    const s2Id = (s2Res.body as { data: { id: string } }).data.id;

    // Cannot complete Phase 2 session while Phase 1 is incomplete
    await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(400);

    // Cannot pass Phase 1 checkpoint before Phase 1 sessions are completed
    await request(app.getHttpServer())
      .post(`/study/phases/${p1Id}/pass-checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // Complete Phase 1 build session -> marks linked habit done
    const completeS1 = await request(app.getHttpServer())
      .post(`/study/sessions/${s1Id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({ notes: 'Index-only scan cut latency 10x' })
      .expect(200);

    expect(
      (completeS1.body as { data: { habitCompleted: string } }).data
        .habitCompleted,
    ).toBe('Morning Study');

    const habitLog = await prisma.habitLog.findUnique({
      where: {
        habitId_completedDate: {
          habitId: studyHabit.id,
          completedDate: parseDateKey(todayKey),
        },
      },
    });
    expect(habitLog?.count).toBe(1);

    // Finish the checkpoint session attempt with 100% Solo
    const startCp = await request(app.getHttpServer())
      .post(`/study/sessions/${cpSessId}/attempts`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const cpAttemptId = (startCp.body as { data: { attempt: { id: string } } })
      .data.attempt.id;

    await request(app.getHttpServer())
      .post(`/study/attempts/${cpAttemptId}/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rubricScores: [
          {
            criterion:
              'Apply sql.indexes accurately without notes, hints, or AI',
            skill: 'sql.indexes',
            score: 2,
          },
        ],
      })
      .expect(200);

    // Phase 2 is STILL locked until manual Mark passed on Phase 1 checkpoint
    await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(400);

    // Pass Phase 1 checkpoint -> awards +100 XP (20 + 20 + 100 = 140 XP -> Level 2!) and unlocks Phase 2
    const cpRes = await request(app.getHttpServer())
      .post(`/study/phases/${p1Id}/pass-checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const progAfterCp = (
      cpRes.body as {
        data: { progression: { totalXp: number; level: number } };
      }
    ).data.progression;
    expect(progAfterCp.totalXp).toBe(140);
    expect(progAfterCp.level).toBe(2);

    // Phase 2 is now unlocked and its session can be completed
    await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);
  });

  it('derives XP (with 100/day review cap) and streak (preserving across floor days) identically in API and claude_study SQL', async () => {
    await resetTestUser('UTC');
    const todayKey = dateKeyInTimezone(new Date(), 'UTC');
    const yesterdayKey = addDaysToDateKey(todayKey, -1);
    const twoDaysAgoKey = addDaysToDateKey(todayKey, -2);

    const deck = await prisma.deck.create({
      data: { userId, title: 'Core Deck', newPerDay: 10 },
    });
    const card = await prisma.card.create({
      data: { deckId: deck.id, front: 'Q1', back: 'A1' },
    });

    // 130 reviews two days ago -> capped at 100 XP
    const twoDaysAgoNoon = new Date(`${twoDaysAgoKey}T12:00:00.000Z`);
    await prisma.reviewLog.createMany({
      data: Array.from({ length: 130 }, () => ({
        cardId: card.id,
        rating: 3,
        reviewedAt: twoDaysAgoNoon,
        state: 2,
        due: twoDaysAgoNoon,
        stability: 2,
        difficulty: 5,
        elapsed_days: 1,
        last_elapsed_days: 1,
        scheduled_days: 2,
      })),
    });

    // Yesterday had 0 reviews/sessions, EXCEPT floorDay = true
    await prisma.dailyCheckin.create({
      data: {
        userId,
        date: parseDateKey(yesterdayKey),
        floorDay: true,
      },
    });

    // Today has 5 reviews -> +5 XP
    const todayNoon = new Date();
    await prisma.reviewLog.createMany({
      data: Array.from({ length: 5 }, () => ({
        cardId: card.id,
        rating: 3,
        reviewedAt: todayNoon,
        state: 2,
        due: todayNoon,
        stability: 3,
        difficulty: 5,
        elapsed_days: 2,
        last_elapsed_days: 2,
        scheduled_days: 4,
      })),
    });

    const ovRes = await request(app.getHttpServer())
      .get('/study/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const apiProg = (
      ovRes.body as {
        data: {
          progression: { totalXp: number; level: number; streak: number };
        };
      }
    ).data.progression;

    expect(apiProg.totalXp).toBe(105); // 100 (capped) + 5
    expect(apiProg.level).toBe(2);
    expect(apiProg.streak).toBe(2); // twoDaysAgo + today, bridged across yesterday's floorDay

    const sqlStudy = await callSqlJson<{
      xp: number;
      level: number;
      streak: number;
    }>('SELECT gridlife.claude_study() AS result');

    expect(sqlStudy.xp).toBe(105);
    expect(sqlStudy.level).toBe(2);
    expect(sqlStudy.streak).toBe(2);
  });

  it('imports Anki txt with tags via API and supports add_cards, add_sessions, complete_session, claude_study, and claude_today in SQL', async () => {
    await resetTestUser('Asia/Tokyo');
    const todayKey = dateKeyInTimezone(new Date(), 'Asia/Tokyo');

    const linkedHabit = await prisma.habit.create({
      data: {
        userId,
        name: 'Deep Study',
        targetCount: 1,
        frequency: 'daily',
      },
    });

    // 1. gridlife.add_sessions creates plan + phase + ladder sessions
    const addSessRes = await callSqlJson<{
      plan: string;
      phase: string;
      plan_created: boolean;
      phase_created: boolean;
      added: number;
      sessions: Array<{ id8: string; title: string; kind: string }>;
    }>(
      `SELECT gridlife.add_sessions($1, $2, $3::jsonb) AS result`,
      'Algorithms',
      'Graphs',
      JSON.stringify([
        {
          title: 'Build BFS shortest path',
          kind: 'build',
          details: 'Unweighted graph BFS',
        },
        { title: 'Explain Dijkstra invariants', kind: 'explain' },
      ]),
    );

    expect(addSessRes.plan_created).toBe(true);
    expect(addSessRes.phase_created).toBe(true);
    expect(addSessRes.added).toBe(2);

    // Link habit to the created plan
    await prisma.studyPlan.updateMany({
      where: { userId, title: 'Algorithms' },
      data: { linkedHabitId: linkedHabit.id },
    });

    // 2. gridlife.add_cards creates deck (auto-linking to Algorithms plan) and skips duplicates
    const addCards1 = await callSqlJson<{
      deck: string;
      deck_created: boolean;
      added: number;
      duplicates_skipped: number;
      skipped?: string[];
    }>(
      `SELECT gridlife.add_cards($1, $2::jsonb) AS result`,
      'Algorithms',
      JSON.stringify([
        {
          front: 'Time complexity of BFS?',
          back: 'O(V + E)',
          tags: ['graphs', 'bfs'],
        },
        {
          front: 'Time complexity of BFS?',
          back: 'Duplicate inside same batch',
        },
        {
          front: 'Dijkstra key assumption?',
          back: 'Non-negative edge weights',
          tags: ['graphs'],
        },
      ]),
    );

    expect(addCards1.deck_created).toBe(true);
    expect(addCards1.added).toBe(2);
    expect(addCards1.duplicates_skipped).toBe(1);
    expect(addCards1.skipped).toEqual(['Time complexity of BFS?']);

    // Subsequent add_cards call skips already existing front
    const addCards2 = await callSqlJson<{
      added: number;
      duplicates_skipped: number;
    }>(
      `SELECT gridlife.add_cards($1, $2::jsonb) AS result`,
      'Algorithms',
      JSON.stringify([
        { front: 'Dijkstra key assumption?', back: 'No negative weights' },
        { front: 'Topological sort requirement?', back: 'DAG', tags: ['dag'] },
      ]),
    );
    expect(addCards2.added).toBe(1);
    expect(addCards2.duplicates_skipped).toBe(1);

    // 3. Import Anki Notes in Plain Text via REST API into the deck
    const deck = await prisma.deck.findFirstOrThrow({
      where: { userId, title: 'Algorithms' },
    });

    const ankiExportContent = [
      '#separator:tab',
      '#html:false',
      '#tags column:3',
      'Time complexity of BFS?\tDuplicate from Anki\tgraphs',
      'Union-Find amortized complexity?\t`O(alpha(V))`\tdsu graphs',
    ].join('\n');

    const importRes = await request(app.getHttpServer())
      .post(`/study/decks/${deck.id}/import`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: ankiExportContent, format: 'txt' })
      .expect(200);

    const importBody = importRes.body as {
      data: { added: number; duplicatesSkipped: number };
    };
    expect(importBody.data).toEqual({
      added: 1,
      duplicatesSkipped: 1,
    });

    const importedCard = await prisma.card.findFirstOrThrow({
      where: { deckId: deck.id, front: 'Union-Find amortized complexity?' },
    });
    expect(importedCard.tags).toEqual(['dsu', 'graphs']);

    // 4. Verify gridlife.claude_today includes compact study block
    const todayJson = await callSqlJson<{
      study: { cards_due: number; next_session: string };
    }>('SELECT gridlife.claude_today($1::date) AS result', todayKey);

    expect(todayJson.study).toEqual({
      cards_due: 4, // 4 new cards within newPerDay=10
      next_session: 'Build BFS shortest path',
    });

    // 5. Complete session via gridlife.complete_session (unique substring match)
    const compRes = await callSqlJson<{
      session: { id8: string; title: string; notes: string };
      habit_done: string;
      next_session: { title: string; kind: string };
    }>(
      'SELECT gridlife.complete_session($1, $2, $3::date) AS result',
      'BFS shortest',
      'Implemented queue BFS cleanly',
      todayKey,
    );

    expect(compRes.session.title).toBe('Build BFS shortest path');
    expect(compRes.session.notes).toBe('Implemented queue BFS cleanly');
    expect(compRes.habit_done).toBe('Deep Study');
    expect(compRes.next_session).toMatchObject({
      title: 'Explain Dijkstra invariants',
      kind: 'explain',
    });

    // 6. Verify gridlife.claude_study reflects completed session & progression
    const studyJson = await callSqlJson<{
      streak: number;
      level: number;
      xp: number;
      plans: Array<{
        title: string;
        current_phase: string;
        next_session: { title: string; kind: string };
        sessions_14d: number;
        cards_due: number;
        new_left: number;
      }>;
    }>('SELECT gridlife.claude_study($1::date) AS result', todayKey);

    expect(studyJson.xp).toBe(20);
    expect(studyJson.level).toBe(1);
    expect(studyJson.streak).toBe(1);
    expect(studyJson.plans).toHaveLength(1);
    expect(studyJson.plans[0]).toMatchObject({
      title: 'Algorithms',
      current_phase: 'Graphs',
      sessions_14d: 1,
      cards_due: 0,
      new_left: 4,
      next_session: {
        title: 'Explain Dijkstra invariants',
        kind: 'explain',
        minutes: 60,
      },
    });

    // Verify complete_session created a minimal finished attempt
    const completedBfs = await prisma.studySession.findFirstOrThrow({
      where: { title: 'Build BFS shortest path' },
      include: { attempts: true },
    });
    expect(completedBfs.attempts).toHaveLength(1);
    expect(completedBfs.attempts[0].status).toBe('finished');
  });

  it('validates content v1 identically in REST API and gridlife._validate_session_content SQL (valid, >8 steps, minutes overflow, bad material index)', async () => {
    await resetTestUser('UTC');

    const planRes = await request(app.getHttpServer())
      .post('/study/plans')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Validation Plan' })
      .expect(201);
    const planId = (planRes.body as { data: { id: string } }).data.id;

    const phaseRes = await request(app.getHttpServer())
      .post(`/study/plans/${planId}/phases`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Phase 1' })
      .expect(201);
    const phaseId = (phaseRes.body as { data: { id: string } }).data.id;

    const validContent = {
      v: 1,
      objectives: ['Write a window-function query'],
      doneWhen: ['Query ranks rows per partition accurately'],
      skills: ['sql.windows'],
      warmup: {
        minutes: 5,
        prompts: [{ q: 'Difference between RANK and DENSE_RANK?', a: 'Gaps.' }],
      },
      steps: [
        {
          title: 'Write ranking query',
          minutes: 50,
          mode: 'do',
          body: 'Use ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC).',
          materials: [0],
        },
      ],
    };

    // Valid in API (with 1 linked material)
    await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Valid Window Session',
        kind: 'build',
        minutes: 60,
        materials: [
          {
            title: 'Postgres Window Functions',
            url: 'https://www.postgresql.org/docs/current/tutorial-window.html',
            kind: 'docs',
          },
        ],
        content: validContent,
      })
      .expect(201);

    // Valid in SQL
    const sqlWarnings = await callSqlJson<string[]>(
      'SELECT gridlife._validate_session_content($1::jsonb, 60, 1) AS result',
      JSON.stringify(validContent),
    );
    expect(Array.isArray(sqlWarnings)).toBe(true);

    const nineStepsContent = {
      ...validContent,
      steps: Array.from({ length: 9 }, (_, i) => ({
        title: `Step ${i + 1}`,
        minutes: 5,
        mode: 'do',
        body: 'Do work',
      })),
    };
    await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Too Many Steps',
        kind: 'build',
        content: nineStepsContent,
      })
      .expect(400);
    await expect(
      callSqlJson(
        'SELECT gridlife._validate_session_content($1::jsonb, 60, 1) AS result',
        JSON.stringify(nineStepsContent),
      ),
    ).rejects.toThrow();

    const minutesOverflowContent = {
      ...validContent,
      warmup: { minutes: 10, prompts: [{ q: 'Q', a: 'A' }] },
      steps: [
        {
          title: 'Too long',
          minutes: 58,
          mode: 'do',
          body: '68 > 65',
        },
      ],
    };
    await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Overflow Session',
        kind: 'build',
        minutes: 60,
        content: minutesOverflowContent,
      })
      .expect(400);
    await expect(
      callSqlJson(
        'SELECT gridlife._validate_session_content($1::jsonb, 60, 1) AS result',
        JSON.stringify(minutesOverflowContent),
      ),
    ).rejects.toThrow();

    const badMaterialIndexContent = {
      ...validContent,
      steps: [
        {
          title: 'Bad material ref',
          minutes: 30,
          mode: 'read',
          body: 'References index 2 when 0 materials exist',
          materials: [2],
        },
      ],
    };
    await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Bad Material Index',
        kind: 'build',
        minutes: 60,
        materials: [],
        content: badMaterialIndexContent,
      })
      .expect(400);
    await expect(
      callSqlJson(
        'SELECT gridlife._validate_session_content($1::jsonb, 60, 0) AS result',
        JSON.stringify(badMaterialIndexContent),
      ),
    ).rejects.toThrow();
  });

  it('runs the full session runner flow (start, resume idempotency, save stepState, warm-up interleaving, finish +25 XP with deliverable, habit hook, and check-in display)', async () => {
    await resetTestUser('Europe/Berlin');
    const todayKey = dateKeyInTimezone(new Date(), 'Europe/Berlin');

    const habit = await prisma.habit.create({
      data: {
        userId,
        name: 'Daily SQL',
        targetCount: 1,
        frequency: 'daily',
      },
    });

    const planRes = await request(app.getHttpServer())
      .post('/study/plans')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Query Engineering',
        linkedHabitId: habit.id,
        schedule: { days: [1, 5], time: '08:00' },
      })
      .expect(201);
    const planId = (planRes.body as { data: { id: string } }).data.id;

    const phaseRes = await request(app.getHttpServer())
      .post(`/study/plans/${planId}/phases`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Phase 1: Core Queries' })
      .expect(201);
    const phaseId = (phaseRes.body as { data: { id: string } }).data.id;

    // Session 1: earlier session in the same phase
    const s1Res = await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Build WHERE & NULL predicates',
        kind: 'build',
        prefillSkills: ['sql.nulls'],
      })
      .expect(201);
    const s1Id = (s1Res.body as { data: { id: string } }).data.id;

    // Add a card via Session 1 so it gets tagged s:<s1Id8> and sql.nulls
    await request(app.getHttpServer())
      .post(`/study/sessions/${s1Id}/cards`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cards: [
          {
            front: 'Earlier Session Card (s1)',
            back: 'Use IS NULL',
            tags: ['sql'],
          },
        ],
      })
      .expect(201);

    // Also add an unrelated due review card to the plan deck WITHOUT s1 tag
    const planDeck = await prisma.deck.findFirstOrThrow({
      where: { userId, planId },
    });
    const genericDueCard = await prisma.card.create({
      data: {
        deckId: planDeck.id,
        front: 'Generic Later Tag Card',
        back: 'Generic back',
        tags: ['sql'],
        due: new Date(Date.now() - 120_000),
        stability: 3,
        difficulty: 5,
        elapsed_days: 2,
        scheduled_days: 2,
        reps: 1,
        state: 2,
      },
    });
    // Promote s1's card to a due review card too so both are due reviews
    await prisma.card.updateMany({
      where: { deckId: planDeck.id, front: 'Earlier Session Card (s1)' },
      data: {
        state: 2,
        reps: 1,
        due: new Date(Date.now() - 30_000), // even with newer due timestamp, interleaving prefers earlier phase session!
      },
    });

    // Session 2 with warmup.fromDeck max=2
    const s2Res = await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Rebuild outer join aggregations',
        kind: 'rebuild',
        minutes: 50,
        content: {
          v: 1,
          objectives: ['Reconstruct LEFT JOIN rollups from blank'],
          doneWhen: ['Zero-count rows preserved'],
          skills: ['sql.joins'],
          warmup: {
            minutes: 5,
            prompts: [{ q: 'What does COALESCE do?', a: 'First non-null.' }],
            fromDeck: { tags: ['sql'], max: 1 },
          },
          steps: [
            {
              title: 'Cold attempt',
              minutes: 30,
              mode: 'do',
              body: 'Write the rollup query from scratch.',
              hint: 'Put right-table filter in ON.',
            },
            {
              title: 'Verify counts',
              minutes: 15,
              mode: 'test',
              body: 'Test with zero-order rows.',
            },
          ],
          deliverable: {
            type: 'text',
            prompt: 'Paste your SQL query.',
            required: true,
          },
          rubric: [
            { criterion: 'Preserved zero-order rows', skill: 'sql.joins' },
          ],
          cardSeeds: [
            {
              front: 'COUNT(*) vs COUNT(col)?',
              back: 'COUNT(col) skips NULLs.',
            },
          ],
        },
      })
      .expect(201);
    const s2Id = (s2Res.body as { data: { id: string } }).data.id;

    // 1. Start attempt -> warm-up interleaving MUST prefer Earlier Session Card (s1) over Generic Later Tag Card!
    const start1 = await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/attempts`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const start1Body = (
      start1.body as {
        data: {
          resumed: boolean;
          attempt: { id: string };
          warmupDeckCards: Array<{ id: string; front: string }>;
        };
      }
    ).data;
    expect(start1Body.resumed).toBe(false);
    expect(start1Body.warmupDeckCards).toHaveLength(1);
    expect(start1Body.warmupDeckCards[0].front).toBe(
      'Earlier Session Card (s1)',
    );
    expect(start1Body.warmupDeckCards[0].id).not.toBe(genericDueCard.id);

    // 2. Second start call resumes the EXACT same in_progress attempt
    const start2 = await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/attempts`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const start2Body = (
      start2.body as {
        data: { resumed: boolean; attempt: { id: string } };
      }
    ).data;
    expect(start2Body.resumed).toBe(true);
    expect(start2Body.attempt.id).toBe(start1Body.attempt.id);

    // 3. Save stepState, hintShown, deliverable, and rubricScores
    const attemptId = start1Body.attempt.id;
    await request(app.getHttpServer())
      .patch(`/study/attempts/${attemptId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        confidenceBefore: 2,
        stepState: [
          { done: true, minutes: 26, hintShown: true },
          { done: true, minutes: 14, hintShown: false },
        ],
        deliverable: {
          text: 'SELECT c.id, COUNT(o.id) FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id;',
        },
        rubricScores: [
          {
            criterion: 'Preserved zero-order rows',
            skill: 'sql.joins',
            score: 2,
          },
        ],
        confidenceAfter: 4,
      })
      .expect(200);

    // Add cardSeeds during reflection
    const seedRes = await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/cards`)
      .set('Authorization', `Bearer ${token}`)
      .send({ attemptId, useCardSeeds: true })
      .expect(201);
    expect((seedRes.body as { data: { added: number } }).data.added).toBe(1);

    // 4. Finish attempt -> completedAt set, habit hook fired, XP = 20 + 5 = 25!
    const finishRes = await request(app.getHttpServer())
      .post(`/study/attempts/${attemptId}/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reflection: 'ON vs WHERE clicked.' })
      .expect(200);

    const finishData = (
      finishRes.body as {
        data: {
          sessionCompletedFirstTime: boolean;
          xpEarned: number;
          habitCompleted: string;
          progression: { totalXp: number; sessionXp: number };
        };
      }
    ).data;
    expect(finishData.sessionCompletedFirstTime).toBe(true);
    expect(finishData.xpEarned).toBe(25);
    expect(finishData.habitCompleted).toBe('Daily SQL');
    expect(finishData.progression.sessionXp).toBe(25);
    expect(finishData.progression.totalXp).toBe(25);

    // Verify SQL progression agrees on +25 XP
    const sqlStudy = await callSqlJson<{ xp: number }>(
      'SELECT gridlife.claude_study($1::date) AS result',
      todayKey,
    );
    expect(sqlStudy.xp).toBe(25);

    // Verify Daily Check-in includes read-only completedStudySessions for today
    const checkinRes = await request(app.getHttpServer())
      .get(`/checkins?date=${todayKey}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (
        checkinRes.body as {
          data: { completedStudySessions: string[] };
        }
      ).data.completedStudySessions,
    ).toContain('Rebuild outer join aggregations');
  });

  it('gates boss checkpoint pass on >= 80% Solo & 0 Not yet, and Create fix session appends a rebuild session prefilled with weak skills', async () => {
    await resetTestUser('UTC');

    const planRes = await request(app.getHttpServer())
      .post('/study/plans')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Mastery Gate Plan' })
      .expect(201);
    const planId = (planRes.body as { data: { id: string } }).data.id;

    const phaseRes = await request(app.getHttpServer())
      .post(`/study/plans/${planId}/phases`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Phase 1', endsWithCheckpoint: true })
      .expect(201);
    const phaseId = (phaseRes.body as { data: { id: string } }).data.id;

    // Create a build session introducing 5 skills
    const skills = ['s.one', 's.two', 's.three', 's.four', 's.five'];
    const buildRes = await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Build 5 skills',
        kind: 'build',
        prefillSkills: skills,
      })
      .expect(201);
    const buildId = (buildRes.body as { data: { id: string } }).data.id;

    // Create checkpoint session without content -> automatically inherits union of phase skills in rubric!
    const cpRes = await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/sessions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Phase 1 Checkpoint', kind: 'checkpoint' })
      .expect(201);
    const cpBody = (
      cpRes.body as {
        data: {
          id: string;
          content: {
            skills: string[];
            rubric: Array<{ criterion: string; skill: string }>;
          };
        };
      }
    ).data;
    expect(cpBody.content.skills).toEqual(skills);
    expect(cpBody.content.rubric).toHaveLength(5);

    // Complete the build session
    await request(app.getHttpServer())
      .post(`/study/sessions/${buildId}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);

    // Attempt 1 on Checkpoint: 3/5 Solo (60%) + 1 With help + 1 Not yet -> FAILS threshold
    const att1Start = await request(app.getHttpServer())
      .post(`/study/sessions/${cpBody.id}/attempts`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const att1Id = (att1Start.body as { data: { attempt: { id: string } } })
      .data.attempt.id;

    await request(app.getHttpServer())
      .post(`/study/attempts/${att1Id}/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rubricScores: [
          {
            criterion: cpBody.content.rubric[0].criterion,
            skill: 's.one',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[1].criterion,
            skill: 's.two',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[2].criterion,
            skill: 's.three',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[3].criterion,
            skill: 's.four',
            score: 1,
          },
          {
            criterion: cpBody.content.rubric[4].criterion,
            skill: 's.five',
            score: 0,
          },
        ],
      })
      .expect(200);

    // Passing checkpoint MUST be rejected because 60% < 80% and s.five is Not yet
    await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/pass-checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // User clicks "Create fix session" -> appends a rebuild session prefilled with ['s.four', 's.five']
    const fixRes = await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/fix-session`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    const fixSession = (
      fixRes.body as {
        data: {
          id: string;
          kind: string;
          content: { skills: string[]; rubric: Array<{ skill: string }> };
        };
      }
    ).data;
    expect(fixSession.kind).toBe('rebuild');
    expect(fixSession.content.skills).toEqual(['s.four', 's.five']);
    expect(fixSession.content.rubric.map((r) => r.skill)).toEqual([
      's.four',
      's.five',
    ]);

    // Complete the fix session, then re-attempt checkpoint with 4/5 Solo (80%) and 1 With help (0 Not yet)
    await request(app.getHttpServer())
      .post(`/study/sessions/${fixSession.id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);

    const att2Start = await request(app.getHttpServer())
      .post(`/study/sessions/${cpBody.id}/attempts`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const att2Id = (att2Start.body as { data: { attempt: { id: string } } })
      .data.attempt.id;

    await request(app.getHttpServer())
      .post(`/study/attempts/${att2Id}/finish`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rubricScores: [
          {
            criterion: cpBody.content.rubric[0].criterion,
            skill: 's.one',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[1].criterion,
            skill: 's.two',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[2].criterion,
            skill: 's.three',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[3].criterion,
            skill: 's.four',
            score: 2,
          },
          {
            criterion: cpBody.content.rubric[4].criterion,
            skill: 's.five',
            score: 1,
          },
        ],
      })
      .expect(200);

    // Now pass-checkpoint succeeds!
    await request(app.getHttpServer())
      .post(`/study/phases/${phaseId}/pass-checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('supports set_session_content (material URL upsert, merge vs replace, unique-match errors), get_session, add_materials, and session_report in SQL', async () => {
    await resetTestUser('UTC');

    // Add 2 sessions with overlapping word "Join" to test ambiguous matching
    const added = await callSqlJson<{
      sessions: Array<{ id8: string; title: string }>;
    }>(
      `SELECT gridlife.add_sessions($1, $2, $3::jsonb) AS result`,
      'SQL Lab',
      'Joins',
      JSON.stringify([
        { title: 'Build Inner Join', kind: 'build' },
        { title: 'Rebuild Outer Join', kind: 'rebuild' },
      ]),
    );
    const s1Id8 = added.sessions[0].id8;

    // 1. Ambiguous match returns unmatched.reason = 'ambiguous'
    const ambig = await callSqlJson<{
      unmatched: { reason: string; matches: unknown[] };
    }>(`SELECT gridlife.get_session('Join') AS result`);
    expect(ambig.unmatched.reason).toBe('ambiguous');
    expect(ambig.unmatched.matches).toHaveLength(2);

    // Not found returns unmatched.reason = 'not_found'
    const notFound = await callSqlJson<{
      unmatched: { reason: string };
    }>(
      `SELECT gridlife.set_session_content('Nonexistent XYZ', '{"v":1}'::jsonb) AS result`,
    );
    expect(notFound.unmatched.reason).toBe('not_found');

    // 2. add_materials + upsert by URL
    const mat1 = await callSqlJson<{ added: number; updated: number }>(
      `SELECT gridlife.add_materials($1::jsonb) AS result`,
      JSON.stringify([
        {
          title: 'PG Join Docs v1',
          url: 'https://www.postgresql.org/docs/current/tutorial-join.html',
          kind: 'docs',
        },
      ]),
    );
    expect(mat1).toMatchObject({ added: 1, updated: 0 });

    // 3. set_session_content replace mode + upserts same URL without duplicating library rows
    const setReplace = await callSqlJson<{
      session: { id8: string; minutes: number };
      warnings: string[];
    }>(
      `SELECT gridlife.set_session_content($1, $2::jsonb, $3::jsonb, 'replace') AS result`,
      s1Id8,
      JSON.stringify({
        v: 1,
        minutes: 45,
        objectives: ['Write inner joins across 2 tables'],
        doneWhen: ['All rows match'],
        skills: ['sql.inner-join'],
        steps: [
          {
            title: 'Read & practice',
            minutes: 45,
            mode: 'do',
            body: 'Practice inner joins.',
            materials: [0],
          },
        ],
      }),
      JSON.stringify([
        {
          title: 'PG Join Docs Updated Title',
          url: 'https://www.postgresql.org/docs/current/tutorial-join.html',
          kind: 'docs',
          role: 'required',
          scope: '2.6',
        },
      ]),
    );
    expect(setReplace.session.minutes).toBe(45);
    expect(await prisma.studyMaterial.count({ where: { userId } })).toBe(1);

    // 4. set_session_content merge mode shallow-merges top-level keys while preserving existing steps & objectives
    await callSqlJson(
      `SELECT gridlife.set_session_content($1, $2::jsonb, NULL, 'merge') AS result`,
      'Inner Join',
      JSON.stringify({
        reference: 'SELECT * FROM a JOIN b ON a.id = b.a_id;',
      }),
    );

    // 5. get_session returns merged content + materials; claude_study includes minutes + objectives
    const got = await callSqlJson<{
      session: {
        minutes: number;
        content: { objectives: string[]; reference: string };
      };
      materials: Array<{ title: string; scope: string }>;
    }>(`SELECT gridlife.get_session($1) AS result`, s1Id8);
    expect(got.session.minutes).toBe(45);
    expect(got.session.content.objectives).toEqual([
      'Write inner joins across 2 tables',
    ]);
    expect(got.session.content.reference).toContain('JOIN b');
    expect(got.materials[0]).toMatchObject({
      title: 'PG Join Docs Updated Title',
      scope: '2.6',
    });

    const claudeStudy = await callSqlJson<{
      plans: Array<{
        next_session: { minutes: number; objectives: string[] };
      }>;
    }>(`SELECT gridlife.claude_study() AS result`);
    expect(claudeStudy.plans[0].next_session.minutes).toBe(45);
    expect(claudeStudy.plans[0].next_session.objectives).toEqual([
      'Write inner joins across 2 tables',
    ]);

    // Complete session & verify session_report
    await callSqlJson(
      `SELECT gridlife.complete_session($1, 'Solid session') AS result`,
      s1Id8,
    );
    const report = await callSqlJson<{
      window_days: number;
      attempts: Array<{ id8: string; minutes_est: number }>;
      phases: Array<{ plan: string; skills_total: number }>;
    }>(`SELECT gridlife.session_report(28) AS result`);
    expect(report.window_days).toBe(28);
    expect(report.attempts).toHaveLength(1);
    expect(report.attempts[0].minutes_est).toBe(45);
    expect(report.phases[0].skills_total).toBe(1);
  });

  it('round-trips the shipped SQL fundamentals plan pack (import -> export -> import)', async () => {
    await resetTestUser('UTC');

    const packPath = path.resolve(
      __dirname,
      '../../examples/study-packs/sql-fundamentals.json',
    );
    const examplePack = JSON.parse(fs.readFileSync(packPath, 'utf8')) as Record<
      string,
      unknown
    >;

    const import1 = await request(app.getHttpServer())
      .post('/study/plans/import-pack')
      .set('Authorization', `Bearer ${token}`)
      .send({ pack: examplePack })
      .expect(201);

    const imp1Data = (
      import1.body as {
        data: {
          planId: string;
          title: string;
          phasesCreated: number;
          sessionsCreated: number;
          materialsUpserted: number;
          cardsAdded: number;
        };
      }
    ).data;
    expect(imp1Data).toMatchObject({
      title: 'SQL fundamentals',
      phasesCreated: 1,
      sessionsCreated: 3,
      materialsUpserted: 3,
      cardsAdded: 2,
    });

    // Export the imported plan
    const exportRes = await request(app.getHttpServer())
      .get(`/study/plans/${imp1Data.planId}/export-pack`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const exportedPack = (exportRes.body as { data: Record<string, unknown> })
      .data;
    expect(exportedPack.version).toBe(1);

    // Re-import exported pack: materials deduplicate by URL (still 3 rows in library!)
    const import2 = await request(app.getHttpServer())
      .post('/study/plans/import-pack')
      .set('Authorization', `Bearer ${token}`)
      .send({ pack: exportedPack })
      .expect(201);
    expect(
      (import2.body as { data: { sessionsCreated: number } }).data
        .sessionsCreated,
    ).toBe(3);

    const totalLibraryMaterials = await prisma.studyMaterial.count({
      where: { userId },
    });
    expect(totalLibraryMaterials).toBe(3);
  });
});
