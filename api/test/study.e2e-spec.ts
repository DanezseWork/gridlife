import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { addDaysToDateKey, parseDateKey } from '../src/common/date.utils';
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

  async function callSqlJson<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T> {
    const rows = await prisma.$queryRawUnsafe<SqlResultRow[]>(sql, ...params);
    return rows[0].result as T;
  }

  async function resetTestUser(timezone = 'Asia/Manila') {
    await prisma.reviewLog.deleteMany();
    await prisma.card.deleteMany();
    await prisma.deck.deleteMany();
    await prisma.studySession.deleteMany();
    await prisma.studyPhase.deleteMany();
    await prisma.studyPlan.deleteMany();
    await prisma.dailyCheckin.deleteMany();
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
            currency: 'PHP',
            timezone,
            flexTargetPerHalf: 5000,
            paydays: [15, 'last'],
            defaultSpendWallet: 'Cash',
          },
        },
        wallets: {
          create: [
            { name: 'Cash', currency: 'PHP', color: '#00ffff', icon: 'wallet' },
          ],
        },
      },
    });

    userId = user.id;

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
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

  it('schedules cards with ts-fsrs through the API, respects daily new-card limit (reviews first), and marks Anki habit done when deck finishes', async () => {
    await resetTestUser('Asia/Manila');
    const todayKey = dateKeyInTimezone(new Date(), 'Asia/Manila');

    const ankiHabit = await prisma.habit.create({
      data: {
        userId,
        name: 'anki',
        targetCount: 1,
        frequency: 'daily',
      },
    });

    // Create a deck with newPerDay = 2
    const deckRes = await request(app.getHttpServer())
      .post('/study/decks')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Distributed Systems', newPerDay: 2 })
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
          ankiHabitCompleted: string | null;
        };
      }
    ).data;

    expect(new Date(finalData.card.due).getTime()).toBeGreaterThan(
      beforeReview + 86_400_000,
    );
    expect(finalData.deckDoneForToday).toBe(true);
    expect(finalData.ankiHabitCompleted).toBe('anki');

    // Verify the Anki habit log was created for today
    const ankiLog = await prisma.habitLog.findUnique({
      where: {
        habitId_completedDate: {
          habitId: ankiHabit.id,
          completedDate: parseDateKey(todayKey),
        },
      },
    });
    expect(ankiLog?.count).toBe(1);

    // Attempting to review the 3rd new card today is blocked by newPerDay = 2
    await request(app.getHttpServer())
      .post(`/study/cards/${createdCardIds[2]}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rating: 4 })
      .expect(400);
  });

  it('enforces sequential phase unlocking with boss checkpoints and marks linkedHabitId done on session completion', async () => {
    await resetTestUser('Asia/Manila');
    const todayKey = dateKeyInTimezone(new Date(), 'Asia/Manila');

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

    // Complete Phase 1 session -> marks linked habit done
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

    // Phase 2 is STILL locked because Phase 1 endsWithCheckpoint = true
    await request(app.getHttpServer())
      .post(`/study/sessions/${s2Id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(400);

    // Pass Phase 1 checkpoint -> awards +100 XP (total 120 XP -> Level 2!) and unlocks Phase 2
    const cpRes = await request(app.getHttpServer())
      .post(`/study/phases/${p1Id}/pass-checkpoint`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const progAfterCp = (
      cpRes.body as {
        data: { progression: { totalXp: number; level: number } };
      }
    ).data.progression;
    expect(progAfterCp.totalXp).toBe(120);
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
    await resetTestUser('Asia/Manila');
    const todayKey = dateKeyInTimezone(new Date(), 'Asia/Manila');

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
      },
    });
  });
});
