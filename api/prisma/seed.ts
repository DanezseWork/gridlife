import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

type HabitScheduleDays =
  | { weekly: number[] }
  | { monthly: number[] }
  | { yearly: { month: number; day: number }[] }
  | { intervalDays: number };

function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + days);
  return next;
}

function parseDateKey(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function daysBetween(fromKey: string, toKey: string): number {
  const from = parseDateKey(fromKey);
  const to = parseDateKey(toKey);
  return Math.round((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24));
}

function habitAnchorDateKey(createdAt: Date): string {
  return dateKey(createdAt);
}

function isHabitDueOnDate(
  frequency: string,
  scheduleDays: HabitScheduleDays | null,
  dateStr: string,
  anchorDateKey: string,
): boolean {
  if (frequency === 'daily') return true;

  const date = parseDateKey(dateStr);

  if (frequency === 'weekly' && scheduleDays && 'weekly' in scheduleDays) {
    return scheduleDays.weekly.includes(date.getUTCDay());
  }

  if (frequency === 'monthly' && scheduleDays && 'monthly' in scheduleDays) {
    return scheduleDays.monthly.includes(date.getUTCDate());
  }

  if (frequency === 'yearly' && scheduleDays && 'yearly' in scheduleDays) {
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    return scheduleDays.yearly.some(
      (entry) => entry.month === month && entry.day === day,
    );
  }

  if (
    frequency === 'custom' &&
    scheduleDays &&
    'intervalDays' in scheduleDays &&
    scheduleDays.intervalDays > 0
  ) {
    const diff = daysBetween(anchorDateKey, dateStr);
    return diff >= 0 && diff % scheduleDays.intervalDays === 0;
  }

  return false;
}

function buildHabitLogs(
  habitId: string,
  frequency: string,
  scheduleDays: HabitScheduleDays | null,
  anchorDateKey: string,
  fromDate: Date,
  toDate: Date,
  todayKey: string,
  shouldComplete: (
    dateStr: string,
    dueDayIndex: number,
    daysFromToday: number,
    dayOfWeek: number,
  ) => boolean,
) {
  const logs: { habitId: string; completedDate: Date; count: number }[] = [];
  let dueDayIndex = 0;

  for (
    let cursor = new Date(fromDate);
    cursor <= toDate;
    cursor = addDays(cursor, 1)
  ) {
    const key = dateKey(cursor);
    if (!isHabitDueOnDate(frequency, scheduleDays, key, anchorDateKey)) {
      continue;
    }

    const daysFromToday = daysBetween(key, todayKey);
    const dayOfWeek = parseDateKey(key).getUTCDay();

    if (shouldComplete(key, dueDayIndex, daysFromToday, dayOfWeek)) {
      logs.push({
        habitId,
        completedDate: parseDateKey(key),
        count: 1,
      });
    }

    dueDayIndex++;
  }

  return logs;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface HabitCompletionProfile {
  seed: number;
  baseRate: number;
  streakBoost?: number;
  slumpRate?: number;
  slumpDays?: [number, number];
  weekendBoost?: number;
}

function createHabitCompleter(profile: HabitCompletionProfile) {
  const rng = mulberry32(profile.seed);
  let slumpDaysLeft = 0;
  let completedPreviousDueDay = false;

  return (
    _dateStr: string,
    _dueDayIndex: number,
    _daysFromToday: number,
    dayOfWeek: number,
  ): boolean => {
    if (slumpDaysLeft > 0) {
      slumpDaysLeft--;
      const completed = rng() < profile.baseRate * 0.2;
      completedPreviousDueDay = completed;
      return completed;
    }

    if (profile.slumpRate && profile.slumpDays && rng() < profile.slumpRate) {
      const [min, max] = profile.slumpDays;
      slumpDaysLeft = min + Math.floor(rng() * (max - min + 1));
      completedPreviousDueDay = false;
      return false;
    }

    let rate = profile.baseRate;
    if (completedPreviousDueDay && profile.streakBoost) {
      rate += profile.streakBoost;
    }
    if (profile.weekendBoost && (dayOfWeek === 0 || dayOfWeek === 6)) {
      rate += profile.weekendBoost;
    }

    const completed = rng() < Math.min(rate, 0.97);
    completedPreviousDueDay = completed;
    return completed;
  };
}

async function deleteDemoUser(userId: string) {
  await prisma.reviewLog.deleteMany({
    where: { card: { deck: { userId } } },
  });
  await prisma.card.deleteMany({ where: { deck: { userId } } });
  await prisma.deck.deleteMany({ where: { userId } });
  await prisma.studySessionAttempt.deleteMany({
    where: { session: { phase: { plan: { userId } } } },
  });
  await prisma.studySessionMaterial.deleteMany({
    where: { session: { phase: { plan: { userId } } } },
  });
  await prisma.studyMaterial.deleteMany({ where: { userId } });
  await prisma.studySession.deleteMany({
    where: { phase: { plan: { userId } } },
  });
  await prisma.studyPhase.deleteMany({ where: { plan: { userId } } });
  await prisma.studyPlan.deleteMany({ where: { userId } });
  await prisma.dailyCheckin.deleteMany({ where: { userId } });
  await prisma.checkinField.deleteMany({ where: { userId } });
  await prisma.category.deleteMany({ where: { userId } });
  await prisma.area.deleteMany({ where: { userId } });
  await prisma.subtask.deleteMany({ where: { task: { userId } } });
  await prisma.task.deleteMany({ where: { userId } });
  await prisma.plannedOccurrence.deleteMany({
    where: { plannedTransaction: { userId } },
  });
  await prisma.plannedTransaction.deleteMany({ where: { userId } });
  await prisma.transaction.deleteMany({ where: { userId } });
  await prisma.budget.deleteMany({ where: { userId } });
  await prisma.wallet.deleteMany({ where: { userId } });
  await prisma.habitLog.deleteMany({
    where: { habit: { userId } },
  });
  await prisma.habit.deleteMany({ where: { userId } });
  await prisma.userSettings.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
}

async function main() {
  const password = await bcrypt.hash('password123', 10);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = dateKey(today);
  const yesterdayKey = dateKey(addDays(today, -1));
  const habitStart = addDays(today, -84);

  const existing = await prisma.user.findUnique({
    where: { email: 'demo@example.com' },
    select: { id: true },
  });

  if (existing) {
    await deleteDemoUser(existing.id);
  }

  const user = await prisma.user.create({
    data: {
      email: 'demo@example.com',
      password,
      name: 'Demo User',
      settings: {
        create: {
          baseColor: '#000000',
          accentColor: '#ffffff',
          currency: 'USD',
          timezone: 'UTC',
          budgetPeriod: 'monthly',
          periodAnchors: [1],
          budgetTarget: 1500,
          floorDayLabel: 'Rest day',
          onboardedAt: new Date(),
        },
      },
      categories: {
        create: [
          {
            slug: 'food',
            name: 'Food & Dining',
            kind: 'expense',
            color: '#fb923c',
            icon: 'utensils',
            sortOrder: 0,
            countsTowardBudget: true,
          },
          {
            slug: 'groceries',
            name: 'Groceries',
            kind: 'expense',
            color: '#84cc16',
            icon: 'shopping-bag',
            sortOrder: 1,
            countsTowardBudget: true,
          },
          {
            slug: 'transport',
            name: 'Transport',
            kind: 'expense',
            color: '#60a5fa',
            icon: 'car',
            sortOrder: 2,
            countsTowardBudget: true,
          },
          {
            slug: 'housing',
            name: 'Housing',
            kind: 'expense',
            color: '#a855f7',
            icon: 'home',
            sortOrder: 3,
            countsTowardBudget: true,
          },
          {
            slug: 'bills',
            name: 'Bills & Utilities',
            kind: 'expense',
            color: '#f59e0b',
            icon: 'zap',
            sortOrder: 4,
            countsTowardBudget: true,
          },
          {
            slug: 'health',
            name: 'Health',
            kind: 'expense',
            color: '#ef4444',
            icon: 'heart',
            sortOrder: 5,
            countsTowardBudget: true,
          },
          {
            slug: 'personal',
            name: 'Personal',
            kind: 'expense',
            color: '#06b6d4',
            icon: 'smile',
            sortOrder: 6,
            countsTowardBudget: true,
          },
          {
            slug: 'entertainment',
            name: 'Entertainment',
            kind: 'expense',
            color: '#ec4899',
            icon: 'film',
            sortOrder: 7,
            countsTowardBudget: true,
          },
          {
            slug: 'gifts',
            name: 'Gifts',
            kind: 'expense',
            color: '#fb7185',
            icon: 'gift',
            sortOrder: 8,
            countsTowardBudget: true,
          },
          {
            slug: 'giving',
            name: 'Giving',
            kind: 'expense',
            color: '#14b8a6',
            icon: 'handshake',
            sortOrder: 9,
            countsTowardBudget: true,
          },
          {
            slug: 'savings',
            name: 'Savings',
            kind: 'both',
            color: '#10b981',
            icon: 'piggy-bank',
            sortOrder: 10,
            countsTowardBudget: true,
          },
          {
            slug: 'investment',
            name: 'Investment',
            kind: 'both',
            color: '#6366f1',
            icon: 'coins',
            sortOrder: 11,
            countsTowardBudget: true,
          },
          {
            slug: 'income',
            name: 'Income',
            kind: 'income',
            color: '#22c55e',
            icon: 'wallet',
            sortOrder: 12,
            countsTowardBudget: false,
          },
          {
            slug: 'paycheck',
            name: 'Paycheck',
            kind: 'income',
            color: '#10b981',
            icon: 'briefcase',
            sortOrder: 13,
            countsTowardBudget: false,
          },
          {
            slug: 'freelance',
            name: 'Side Projects',
            kind: 'income',
            color: '#14b8a6',
            icon: 'sparkles',
            sortOrder: 14,
            countsTowardBudget: false,
          },
          {
            slug: 'other',
            name: 'Other',
            kind: 'both',
            color: '#94a3b8',
            icon: 'sparkles',
            sortOrder: 15,
            countsTowardBudget: true,
          },
        ],
      },
      areas: {
        create: [
          { slug: 'work', name: 'Work', color: '#60a5fa', sortOrder: 0 },
          { slug: 'health', name: 'Health', color: '#34d399', sortOrder: 1 },
          { slug: 'money', name: 'Money', color: '#f59e0b', sortOrder: 2 },
          {
            slug: 'relationships',
            name: 'Relationships',
            color: '#ec4899',
            sortOrder: 3,
          },
          {
            slug: 'personal',
            name: 'Personal',
            color: '#06b6d4',
            sortOrder: 4,
          },
          {
            slug: 'learning',
            name: 'Learning',
            color: '#a855f7',
            sortOrder: 5,
          },
        ],
      },
      checkinFields: {
        create: [
          {
            key: 'mood',
            label: 'Mood',
            type: 'rating',
            min: 1,
            max: 5,
            sortOrder: 0,
          },
          {
            key: 'run_km',
            label: 'Run distance',
            type: 'decimal',
            unit: 'km',
            min: 0,
            placeholder: '0.0',
            group: 'run',
            sortOrder: 1,
          },
          {
            key: 'run_seconds',
            label: 'Run time',
            type: 'duration',
            min: 0,
            placeholder: '27:30',
            group: 'run',
            sortOrder: 2,
          },
        ],
      },
      wallets: {
        create: [
          {
            name: 'Checking',
            currency: 'USD',
            color: '#00ffff',
            icon: 'wallet',
          },
          {
            name: 'Savings',
            currency: 'USD',
            color: '#34d399',
            icon: 'piggy-bank',
          },
          {
            name: 'EUR Travel',
            currency: 'EUR',
            color: '#60a5fa',
            icon: 'circle-dollar-sign',
          },
        ],
      },
    },
    include: { wallets: true },
  });

  const habitCreatedAt = parseDateKey(dateKey(habitStart));

  const habits = await Promise.all([
    prisma.habit.create({
      data: {
        userId: user.id,
        name: 'Morning Run',
        color: '#00ffff',
        icon: 'activity',
        frequency: 'daily',
        sortOrder: 0,
        createdAt: habitCreatedAt,
      },
    }),
    prisma.habit.create({
      data: {
        userId: user.id,
        name: 'Read 30 min',
        color: '#ff00ff',
        icon: 'book-open',
        frequency: 'daily',
        sortOrder: 1,
        createdAt: habitCreatedAt,
      },
    }),
    prisma.habit.create({
      data: {
        userId: user.id,
        name: 'Gym Session',
        color: '#ffff00',
        icon: 'dumbbell',
        frequency: 'weekly',
        scheduleDays: { weekly: [1, 3, 5] },
        sortOrder: 2,
        createdAt: habitCreatedAt,
      },
    }),
    prisma.habit.create({
      data: {
        userId: user.id,
        name: 'Evening Journal',
        color: '#00ff88',
        icon: 'pen-line',
        frequency: 'daily',
        sortOrder: 3,
        createdAt: habitCreatedAt,
      },
    }),
  ]);

  const [morningRun, readDaily, gymSession, eveningJournal] = habits;
  const anchorDateKey = dateKey(habitCreatedAt);

  const completeMorningRun = createHabitCompleter({
    seed: 4101,
    baseRate: 0.8,
    streakBoost: 0.12,
    slumpRate: 0.035,
    slumpDays: [2, 4],
  });
  const completeReadDaily = createHabitCompleter({
    seed: 4102,
    baseRate: 0.66,
    streakBoost: 0.14,
    slumpRate: 0.05,
    slumpDays: [3, 6],
  });
  const completeGymSession = createHabitCompleter({
    seed: 4103,
    baseRate: 0.74,
    streakBoost: 0.1,
    slumpRate: 0.06,
    slumpDays: [1, 2],
  });
  const completeEveningJournal = createHabitCompleter({
    seed: 4104,
    baseRate: 0.62,
    streakBoost: 0.13,
    slumpRate: 0.045,
    slumpDays: [2, 5],
    weekendBoost: 0.12,
  });

  const habitLogs = [
    ...buildHabitLogs(
      morningRun.id,
      'daily',
      null,
      anchorDateKey,
      habitStart,
      today,
      todayKey,
      (_key, _dueDayIndex, daysFromToday, dayOfWeek) => {
        if (daysFromToday <= 13) return true;
        if (daysFromToday === 14) return false;
        return completeMorningRun(_key, _dueDayIndex, daysFromToday, dayOfWeek);
      },
    ),
    ...buildHabitLogs(
      readDaily.id,
      'daily',
      null,
      anchorDateKey,
      habitStart,
      today,
      todayKey,
      (_key, _dueDayIndex, daysFromToday, dayOfWeek) => {
        if (daysFromToday === 0 || daysFromToday === 1) return false;
        if (daysFromToday <= 11) {
          if (daysFromToday === 5 || daysFromToday === 9) return false;
          return true;
        }
        return completeReadDaily(_key, _dueDayIndex, daysFromToday, dayOfWeek);
      },
    ),
    ...buildHabitLogs(
      gymSession.id,
      'weekly',
      { weekly: [1, 3, 5] },
      anchorDateKey,
      habitStart,
      today,
      todayKey,
      (_key, _dueDayIndex, daysFromToday, dayOfWeek) => {
        if (daysFromToday === 0) return false;
        return completeGymSession(_key, _dueDayIndex, daysFromToday, dayOfWeek);
      },
    ),
    ...buildHabitLogs(
      eveningJournal.id,
      'daily',
      null,
      anchorDateKey,
      habitStart,
      today,
      todayKey,
      (_key, _dueDayIndex, daysFromToday, dayOfWeek) => {
        if (daysFromToday === 0) return true;
        return completeEveningJournal(
          _key,
          _dueDayIndex,
          daysFromToday,
          dayOfWeek,
        );
      },
    ),
  ];

  await prisma.habitLog.createMany({ data: habitLogs });

  const [checking, savings, eurTravel] = user.wallets;

  const [, tripBudget] = await Promise.all([
    prisma.budget.create({
      data: {
        userId: user.id,
        name: 'Food & Groceries',
        amount: 450,
        period: 'monthly',
        categories: ['food', 'groceries'],
        color: '#fb923c',
        icon: 'utensils',
        sortOrder: 0,
      },
    }),
    prisma.budget.create({
      data: {
        userId: user.id,
        name: 'Weekend Coast Trip',
        amount: 600,
        period: 'once',
        startDate: parseDateKey(dateKey(addDays(today, -4))),
        endDate: parseDateKey(dateKey(addDays(today, 5))),
        categories: [],
        color: '#60a5fa',
        icon: 'plane',
        sortOrder: 1,
      },
    }),
  ]);

  const historicalTransactions = [
    {
      type: 'income',
      category: 'income',
      isAdjustment: true,
      amount: 3500,
      date: addDays(today, -60),
      note: 'Initial balance',
      toWalletId: savings.id,
    },
    {
      type: 'income',
      category: 'paycheck',
      amount: 2400,
      date: addDays(today, -45),
      note: 'Bi-weekly paycheck',
      toWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'housing',
      amount: 1200,
      date: addDays(today, -42),
      note: 'Apartment rent',
      fromWalletId: checking.id,
    },
    {
      type: 'transfer',
      amount: 500,
      date: addDays(today, -40),
      note: 'Move to savings',
      fromWalletId: checking.id,
      toWalletId: savings.id,
    },
    {
      type: 'expense',
      category: 'groceries',
      amount: 120,
      date: addDays(today, -38),
      note: 'Supermarket groceries',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'entertainment',
      amount: 15,
      date: addDays(today, -35),
      note: 'Streaming subscription',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'transport',
      amount: 18,
      date: addDays(today, -33),
      note: 'City transit pass',
      fromWalletId: checking.id,
    },
    {
      type: 'income',
      category: 'paycheck',
      amount: 2400,
      date: addDays(today, -31),
      note: 'Bi-weekly paycheck',
      toWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'bills',
      amount: 95,
      date: addDays(today, -28),
      note: 'Monthly electricity bill',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'bills',
      amount: 35,
      date: addDays(today, -25),
      note: 'Mobile phone plan',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'food',
      amount: 28,
      date: addDays(today, -22),
      note: 'Coffee + lunch — coworking day',
      fromWalletId: checking.id,
    },
    {
      type: 'income',
      category: 'freelance',
      amount: 750,
      date: addDays(today, -18),
      note: 'Freelance invoice — logo design',
      toWalletId: eurTravel.id,
    },
    {
      type: 'expense',
      category: 'food',
      amount: 42,
      date: addDays(today, -14),
      note: 'Bakery and coffee beans',
      fromWalletId: checking.id,
    },
    {
      type: 'income',
      category: 'paycheck',
      amount: 2400,
      date: addDays(today, -17),
      note: 'Bi-weekly paycheck',
      toWalletId: checking.id,
    },
    {
      type: 'income',
      category: 'freelance',
      amount: 450,
      date: addDays(today, -6),
      note: 'Side project design sprint',
      toWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'housing',
      amount: 1200,
      date: addDays(today, -12),
      note: 'Apartment rent',
      fromWalletId: checking.id,
    },
    {
      type: 'transfer',
      amount: 400,
      date: addDays(today, -10),
      note: 'Auto-save to savings',
      fromWalletId: checking.id,
      toWalletId: savings.id,
    },
    {
      type: 'expense',
      category: 'food',
      amount: 64,
      date: addDays(today, -7),
      note: 'Dinner with friends',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'entertainment',
      amount: 12,
      date: addDays(today, -5),
      note: 'Music streaming plan',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'groceries',
      amount: 110,
      date: addDays(today, -3),
      note: 'Weekly groceries',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'transport',
      budgetId: tripBudget.id,
      amount: 140,
      date: addDays(today, -2),
      note: 'Coast train tickets',
      fromWalletId: checking.id,
    },
    {
      type: 'expense',
      category: 'food',
      budgetId: tripBudget.id,
      amount: 58,
      date: addDays(today, -1),
      note: 'Harbor dinner',
      fromWalletId: checking.id,
    },
    {
      type: 'transfer',
      amount: 250,
      date: addDays(today, -1),
      note: 'Move to savings',
      fromWalletId: checking.id,
      toWalletId: savings.id,
    },
  ] as const;

  for (const tx of historicalTransactions) {
    await prisma.transaction.create({
      data: {
        userId: user.id,
        type: tx.type,
        category: 'category' in tx ? tx.category : 'other',
        budgetId: 'budgetId' in tx ? tx.budgetId : null,
        isAdjustment: 'isAdjustment' in tx ? tx.isAdjustment : false,
        amount: tx.amount,
        date: parseDateKey(dateKey(tx.date)),
        note: tx.note,
        fromWalletId: 'fromWalletId' in tx ? tx.fromWalletId : null,
        toWalletId: 'toWalletId' in tx ? tx.toWalletId : null,
      },
    });
  }

  await prisma.plannedTransaction.createMany({
    data: [
      {
        userId: user.id,
        type: 'expense',
        category: 'housing',
        autoPost: true,
        amount: 1200,
        note: 'Apartment rent',
        fromWalletId: checking.id,
        kind: 'recurring',
        frequency: 'monthly',
        scheduleDays: { monthly: [5] },
        startDate: parseDateKey(dateKey(addDays(today, 1))),
      },
      {
        userId: user.id,
        type: 'income',
        category: 'paycheck',
        autoPost: false,
        amount: 2400,
        note: 'Bi-weekly paycheck',
        toWalletId: checking.id,
        kind: 'recurring',
        frequency: 'monthly',
        scheduleDays: { monthly: [1, 15] },
        startDate: parseDateKey(dateKey(today)),
      },
      {
        userId: user.id,
        type: 'income',
        category: 'freelance',
        autoPost: false,
        amount: 600,
        note: 'Side project retainer',
        toWalletId: checking.id,
        kind: 'scheduled',
        scheduledDate: parseDateKey(dateKey(addDays(today, 4))),
      },
      {
        userId: user.id,
        type: 'transfer',
        autoPost: true,
        amount: 400,
        note: 'Auto-save to savings',
        fromWalletId: checking.id,
        toWalletId: savings.id,
        kind: 'recurring',
        frequency: 'monthly',
        scheduleDays: { monthly: [1, 15] },
        startDate: parseDateKey(dateKey(today)),
      },
      {
        userId: user.id,
        type: 'expense',
        category: 'groceries',
        autoPost: true,
        amount: 110,
        note: 'Weekly groceries',
        fromWalletId: checking.id,
        kind: 'recurring',
        frequency: 'weekly',
        scheduleDays: { weekly: [6] },
        startDate: parseDateKey(dateKey(today)),
      },
      {
        userId: user.id,
        type: 'expense',
        category: 'bills',
        autoPost: true,
        amount: 180,
        note: 'Annual travel insurance',
        fromWalletId: eurTravel.id,
        kind: 'recurring',
        frequency: 'yearly',
        scheduleDays: {
          yearly: [
            { month: 6, day: 20 },
            { month: 12, day: 1 },
          ],
        },
        startDate: parseDateKey(dateKey(today)),
      },
      {
        userId: user.id,
        type: 'transfer',
        autoPost: true,
        amount: 250,
        note: 'Monthly savings sweep',
        fromWalletId: checking.id,
        toWalletId: savings.id,
        kind: 'recurring',
        frequency: 'monthly',
        scheduleDays: { monthly: [28] },
        startDate: parseDateKey(dateKey(today)),
        endDate: parseDateKey(dateKey(addDays(today, 365))),
      },
    ],
  });

  await prisma.task.create({
    data: {
      userId: user.id,
      title: 'Prepare Gridlife product demo',
      details: 'Walk through habits, tasks, and finance for the presentation.',
      date: parseDateKey(todayKey),
      sortOrder: 0,
      subtasks: {
        create: [
          {
            title: 'Test login on mobile',
            sortOrder: 0,
            completedAt: new Date(),
          },
          {
            title: 'Review habits grid and streaks',
            sortOrder: 1,
            completedAt: new Date(),
          },
          { title: 'Walk through task calendar', sortOrder: 2 },
          { title: 'Show finance wallets and plans', sortOrder: 3 },
        ],
      },
    },
  });

  await prisma.task.createMany({
    data: [
      {
        userId: user.id,
        title: 'Reply to investor follow-up',
        details: 'Send deck link and Q2 roadmap summary.',
        date: parseDateKey(todayKey),
        sortOrder: 1,
        status: 'done',
        completedAt: new Date(),
      },
      {
        userId: user.id,
        title: 'Review monthly budget',
        details: 'Check cash vs savings after rent and groceries.',
        date: parseDateKey(todayKey),
        sortOrder: 2,
      },
      {
        userId: user.id,
        title: 'Submit expense report',
        date: parseDateKey(yesterdayKey),
        sortOrder: 0,
        status: 'done',
        completedAt: new Date(),
      },
      {
        userId: user.id,
        title: 'Pack gym bag for Friday session',
        date: parseDateKey(yesterdayKey),
        sortOrder: 1,
        status: 'done',
        completedAt: new Date(),
      },
      {
        userId: user.id,
        title: 'Call insurance about claim status',
        details: 'Reference #48291 — follow up on missing documents.',
        date: parseDateKey(yesterdayKey),
        sortOrder: 2,
      },
      {
        userId: user.id,
        title: 'Review PR feedback on auth module',
        details: 'Address comments on JWT refresh and error handling.',
        date: parseDateKey(yesterdayKey),
        sortOrder: 3,
      },
      {
        userId: user.id,
        title: 'Buy birthday gift for Alex',
        details: 'Bookstore voucher or vinyl — decide by end of week.',
        date: parseDateKey(yesterdayKey),
        sortOrder: 4,
      },
      {
        userId: user.id,
        title: 'Draft blog post outline',
        details: 'Topic: building a personal dashboard with Next.js.',
        date: parseDateKey(dateKey(addDays(today, -3))),
        sortOrder: 0,
        status: 'done',
        completedAt: new Date(),
      },
      {
        userId: user.id,
        title: 'Schedule dentist appointment',
        date: parseDateKey(dateKey(addDays(today, -5))),
        sortOrder: 0,
        status: 'done',
        completedAt: new Date(),
      },
      {
        userId: user.id,
        title: 'Team standup prep',
        details: 'Share habits/tasks progress and blockers.',
        date: parseDateKey(dateKey(addDays(today, 1))),
        sortOrder: 0,
      },
      {
        userId: user.id,
        title: 'Pay credit card bill',
        date: parseDateKey(dateKey(addDays(today, 4))),
        sortOrder: 0,
      },
    ],
  });

  const demoPlan = await prisma.studyPlan.create({
    data: {
      userId: user.id,
      title: 'TypeScript Fundamentals',
      goal: 'Master type narrowing, generics, and utility types.',
      color: '#00ffff',
      icon: 'code',
      phases: {
        create: [
          {
            title: 'Core Types & Narrowing',
            order: 1,
            endsWithCheckpoint: true,
            sessions: {
              create: [
                {
                  order: 1,
                  title: 'Build a discriminated union parser',
                  kind: 'build',
                  details:
                    'Write a tagged union for API responses and narrow each branch exhaustively.',
                  completedAt: addDays(today, -1),
                },
                {
                  order: 2,
                  title: 'Explain control-flow type guards',
                  kind: 'explain',
                  details:
                    'Explain `in`, `typeof`, and user-defined type predicates (`x is T`) out loud.',
                },
              ],
            },
          },
          {
            title: 'Generics & Utility Types',
            order: 2,
            endsWithCheckpoint: true,
            sessions: {
              create: [
                {
                  order: 1,
                  title: 'Rebuild Pick, Omit, and Record from scratch',
                  kind: 'rebuild',
                },
              ],
            },
          },
        ],
      },
    },
  });

  await prisma.deck.create({
    data: {
      userId: user.id,
      planId: demoPlan.id,
      title: 'TypeScript Flashcards',
      newPerDay: 10,
      cards: {
        create: [
          {
            front: 'What does `unknown` require before property access?',
            back: 'Type narrowing (e.g. `typeof`, `instanceof`, or a type guard function).',
            tags: ['typescript', 'basics'],
          },
          {
            front: 'Write a generic identity function signature in TypeScript.',
            back: '```ts\nfunction identity<T>(value: T): T {\n  return value;\n}\n```',
            tags: ['typescript', 'generics'],
          },
        ],
      },
    },
  });

  console.log(`Seeded user: ${user.email} (password: password123)`);
  console.log('Demo data includes:');
  console.log('- 4 habits with 12 weeks of completion history');
  console.log(`- ${habitLogs.length} habit log entries`);
  console.log('- 12 standalone tasks (today, yesterday, past, and upcoming)');
  console.log(
    '- 3 incomplete tasks on yesterday (for transfer-to-today testing)',
  );
  console.log('- 1 demo prep task with 4 subtasks (2 complete)');
  console.log('- 3 wallets (USD checking/savings + EUR travel)');
  console.log('- 2 budgets (monthly Food & Groceries + one-off Weekend Coast Trip)');
  console.log('- 21 historical transactions');
  console.log('- 2 scheduled future transactions');
  console.log('- 5 recurring plans (weekly, monthly, yearly)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
