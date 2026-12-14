import { getToken } from "./auth";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export interface ApiResponse<T> {
  data: T;
  timestamp: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Last successful response for each GET path, kept in memory for this tab.
 * Pages read it with `peekCached` to render instantly when you switch tabs,
 * then refresh in the background.
 */
const responseCache = new Map<string, unknown>();

export function peekCached<T>(path: string): T | undefined {
  return responseCache.get(path) as T | undefined;
}

export function clearResponseCache(): void {
  responseCache.clear();
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    "X-Timezone-Offset": String(new Date().getTimezoneOffset()),
    ...(options.headers ?? {}),
  };

  if (token) {
    (headers as Record<string, string>)["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  }).catch(() => {
    throw new ApiError("Unable to reach the server. Is the API running?", 0);
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const message = Array.isArray(body?.message)
      ? body.message.join(", ")
      : (body?.message ?? res.statusText);
    throw new ApiError(message, res.status);
  }

  const json = (await res.json()) as ApiResponse<T>;
  if (!options.method || options.method === "GET") {
    responseCache.set(path, json.data);
  }
  return json.data;
}

export const TASK_STATUSES = ["todo", "doing", "done", "dropped"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_KINDS = ["task", "decision", "waiting"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const CATEGORY_KINDS = ["expense", "income", "both"] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export interface Category {
  id: string;
  userId: string;
  slug: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  sortOrder: number;
  countsTowardBudget: boolean;
  archivedAt: string | null;
  createdAt: string;
}

export interface Area {
  id: string;
  userId: string;
  slug: string;
  name: string;
  color: string;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
}

export const CHECKIN_FIELD_TYPES = [
  "integer",
  "decimal",
  "duration",
  "boolean",
  "text",
  "rating",
] as const;
export type CheckinFieldType = (typeof CHECKIN_FIELD_TYPES)[number];

export interface CheckinField {
  id: string;
  userId: string;
  key: string;
  label: string;
  type: CheckinFieldType;
  unit: string | null;
  min: number | null;
  max: number | null;
  placeholder: string | null;
  group: string | null;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
}

export const BUDGET_PERIODS = [
  "monthly",
  "semi_monthly",
  "biweekly",
  "weekly",
  "none",
] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export type DayOfMonthMarker = number | "last";
export type PeriodAnchors =
  | DayOfMonthMarker[]
  | { anchor: string }
  | { weekStart: number };

export interface UserSettings {
  id: string;
  userId: string;
  baseColor: string;
  accentColor: string;
  currency: string;
  timezone: string;
  budgetPeriod: BudgetPeriod;
  periodAnchors: PeriodAnchors;
  budgetTarget: string | null;
  floorDayLabel: string;
  onboardedAt: string | null;
  savingsFloor: string | null;
  studySessionsPerWeek: number | null;
  defaultSpendWallet: string | null;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  settings: UserSettings | null;
}

export interface HabitLog {
  id: string;
  completedDate: string;
  count: number;
}

export type HabitFrequency = "daily" | "weekly" | "monthly" | "yearly" | "custom";

export type HabitScheduleDays =
  | { weekly: number[] }
  | { monthly: number[] }
  | { yearly: Array<{ month: number; day: number }> }
  | { intervalDays: number }
  | null;

export interface Habit {
  id: string;
  name: string;
  color: string;
  icon: string;
  targetCount: number;
  frequency: HabitFrequency;
  scheduleDays: HabitScheduleDays;
  scheduleSummary: string;
  sortOrder: number;
  trackingEnabled: boolean;
  createdAt: string;
  streak: number;
  logs: HabitLog[];
  skippedDates: string[];
  manuallyAddedDates: string[];
}

export interface TaskHabit {
  id: string;
  name: string;
  color: string;
  icon: string;
  targetCount: number;
  count: number;
}

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  sortOrder: number;
}

export interface Task {
  id: string;
  title: string;
  details: string | null;
  date: string;
  status: TaskStatus;
  kind: TaskKind;
  area: string | null;
  completed: boolean;
  sortOrder: number;
  habitId: string | null;
  manuallyAdded: boolean;
  habit: TaskHabit | null;
  subtasks: Subtask[];
  createdAt: string;
}

export interface DailyCheckin {
  id: string;
  date: string;
  values: Record<string, unknown>;
  noSpend: boolean;
  floorDay: boolean;
  notes: string | null;
}

export interface DailyCheckinResponse {
  date: string;
  checkin: DailyCheckin | null;
  spendingLogged: boolean;
  completedStudySessions: string[];
}

export interface AvailableHabit {
  id: string;
  name: string;
  color: string;
  icon: string;
  scheduleSummary: string;
}

export interface TaskCalendarDay {
  date: string;
  total: number;
  completed: number;
  completedHabits: Array<{ id: string; color: string }>;
}

export interface Wallet {
  id: string;
  name: string;
  currency: string;
  color: string;
  icon: string;
  createdAt: string;
  balance: string;
}

export const BUDGET_ITEM_PERIODS = [
  "budget_period",
  "monthly",
  "weekly",
  "once",
] as const;
export type BudgetItemPeriod = (typeof BUDGET_ITEM_PERIODS)[number];
export type BudgetStatus = "ok" | "warning" | "over";

export interface BudgetImpactItem {
  budgetId: string;
  name: string;
  spentAfter: number;
  amount: number;
  status: BudgetStatus;
}

export interface Transaction {
  id: string;
  userId: string;
  fromWalletId: string | null;
  toWalletId: string | null;
  budgetId?: string | null;
  amount: string;
  type: "income" | "expense" | "transfer";
  category: string;
  excludeFromFlex: boolean;
  isAdjustment: boolean;
  note: string | null;
  date: string;
  createdAt: string;
  fromWallet: { id: string; name: string; currency: string } | null;
  toWallet: { id: string; name: string; currency: string } | null;
  budget?: { id: string; name: string; color: string; icon: string } | null;
  occurrence?: {
    id: string;
    plannedTransactionId: string;
    dueDate: string;
  } | null;
  linkedOccurrence?: {
    plannedTransactionId: string;
    dueDate: string;
    note: string | null;
  };
  budgetImpact?: BudgetImpactItem[];
}

export interface FlexBudgetSummary {
  period: Exclude<BudgetPeriod, "none">;
  window: { start: string; end: string };
  target: number | null;
  spent: number;
  left: number | null;
  daysLeft: number;
  perDayLeft: number | null;
}

export interface BudgetItem {
  id: string;
  userId: string;
  name: string;
  amount: number;
  period: BudgetItemPeriod;
  startDate: string | null;
  endDate: string | null;
  categories: string[];
  color: string;
  icon: string;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
  spent: number;
  left: number;
  pct: number;
  window: { start: string; end: string };
  daysLeft: number;
  perDayLeft: number;
  status: BudgetStatus;
  ended: boolean;
  recentTransactions: Transaction[];
}

export interface BudgetsOverview {
  currency: string;
  today: string;
  flex: FlexBudgetSummary | null;
  budgets: BudgetItem[];
}

export interface PaginatedBudgetTransactions {
  window: { start: string; end: string };
  items: Transaction[];
  nextCursor: string | null;
}

export type PlannedKind = "scheduled" | "recurring";
export type PlannedFrequency = "weekly" | "monthly" | "yearly";
export type PlannedOccurrenceStatus = "expected" | "late";

export interface PlannedTransaction {
  id: string;
  type: "income" | "expense" | "transfer";
  category: string | null;
  autoPost: boolean;
  amount: string;
  note: string | null;
  fromWalletId: string | null;
  toWalletId: string | null;
  kind: PlannedKind;
  scheduledDate: string | null;
  frequency: PlannedFrequency | null;
  scheduleDays: Record<string, unknown> | null;
  startDate: string | null;
  endDate: string | null;
  active: boolean;
  createdAt: string;
  fromWallet: { id: string; name: string; currency: string } | null;
  toWallet: { id: string; name: string; currency: string } | null;
}

export interface PlannedQueueItem {
  plannedTransactionId: string;
  kind: PlannedKind;
  type: "income" | "expense" | "transfer";
  category: string | null;
  autoPost: boolean;
  amount: string;
  note: string | null;
  fromWalletId: string | null;
  toWalletId: string | null;
  fromWallet: { id: string; name: string; currency: string } | null;
  toWallet: { id: string; name: string; currency: string } | null;
  anchorDate: string;
  scheduledDate: string | null;
  frequency: PlannedFrequency | null;
  scheduleDays: Record<string, unknown> | null;
  startDate: string | null;
  endDate: string | null;
  dueDate: string | null;
  nextDueDate: string | null;
  occurrenceStatus: PlannedOccurrenceStatus | null;
  scheduleSummary: string;
}

export type ProjectionUnit = "week" | "month" | "year";

export interface NetworkProjectionRange {
  unit: ProjectionUnit;
  count: number;
  includeEveryday?: boolean;
}

export interface NetworkProjectionPoint {
  date: string;
  label: string;
  totals: Record<string, number>;
}

export interface NetworkProjectionAssumptions {
  currency: string;
  incomePerMonth: number;
  billsPerMonth: number;
  everydayPerMonth: number;
  netPerMonth: number;
}

export interface NetworkProjectionResponse {
  points: NetworkProjectionPoint[];
  assumptions: NetworkProjectionAssumptions;
}

export interface FinanceSourceBreakdownItem {
  slug: string;
  name: string;
  color: string;
  icon: string;
  amount: number;
}

export interface FinanceOtherCurrencySummary {
  currency: string;
  balance: number;
  received: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  expected: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  spent: {
    planned: number;
    everyday: number;
    total: number;
  };
  netThisMonth: number;
  perMonth: {
    income: number;
    bills: number;
    net: number;
  };
}

export interface FinanceSummary {
  month: string;
  currency: string;
  balance: number;
  received: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  expected: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  spent: {
    planned: number;
    everyday: number;
    total: number;
  };
  netThisMonth: number;
  perMonth: {
    income: number;
    bills: number;
    discretionary: number;
    net: number;
    savingsRate: number | null;
  };
  projected: {
    m3: number;
    m6: number;
    m12: number;
  };
  otherCurrencies: FinanceOtherCurrencySummary[];
}

export const STUDY_SESSION_KINDS = [
  "build",
  "rebuild",
  "explain",
  "checkpoint",
] as const;
export type StudySessionKind = (typeof STUDY_SESSION_KINDS)[number];

export const STUDY_STEP_MODES = [
  "read",
  "watch",
  "do",
  "explain",
  "test",
  "compare",
] as const;
export type StudySessionStepMode = (typeof STUDY_STEP_MODES)[number];

export const STUDY_MATERIAL_KINDS = [
  "docs",
  "article",
  "video",
  "course",
  "exercise",
  "repo",
  "book",
  "note",
] as const;
export type StudyMaterialKind = (typeof STUDY_MATERIAL_KINDS)[number];

export type StudySessionMaterialRole = "required" | "optional";
export type StudyDeliverableType = "link" | "text" | "none";

export const CHECKPOINT_SOLO_THRESHOLD = 0.8;

export interface StudyPlanSchedule {
  days: number[];
  time?: string;
}

export interface StudyWarmupPrompt {
  q: string;
  a: string;
}

export interface StudyWarmupFromDeck {
  tags?: string[];
  max: number;
}

export interface StudySessionWarmup {
  minutes: number;
  prompts: StudyWarmupPrompt[];
  fromDeck?: StudyWarmupFromDeck;
}

export interface StudySessionStep {
  title: string;
  minutes: number;
  mode: StudySessionStepMode;
  body: string;
  hint?: string;
  materials?: number[];
}

export interface StudySessionDeliverable {
  type: StudyDeliverableType;
  prompt: string;
  required: boolean;
}

export interface StudySessionRubricItem {
  criterion: string;
  skill?: string;
}

export interface StudySessionCardSeed {
  front: string;
  back: string;
  tags?: string[];
}

export interface StudySessionContentV1 {
  v: 1;
  objectives: string[];
  doneWhen: string[];
  skills: string[];
  outOfScope?: string[];
  warmup?: StudySessionWarmup;
  primer?: string;
  steps: StudySessionStep[];
  deliverable?: StudySessionDeliverable;
  rubric?: StudySessionRubricItem[];
  reflection?: string[];
  reference?: string;
  cardSeeds?: StudySessionCardSeed[];
  draft?: boolean;
}

export interface StudySessionMaterialLink {
  id: string;
  materialId: string;
  role: StudySessionMaterialRole;
  scope: string | null;
  order: number;
  title: string;
  url: string | null;
  kind: StudyMaterialKind;
  source: string | null;
  minutes: number | null;
  notes: string | null;
  archivedAt: string | null;
}

export interface StudyMaterialUsage {
  sessionId: string;
  sessionTitle: string;
  sessionKind: StudySessionKind;
  phaseId: string;
  phaseTitle: string;
  planId: string;
  planTitle: string;
  role: StudySessionMaterialRole;
  scope: string | null;
}

export interface StudyMaterialItem {
  id: string;
  title: string;
  url: string | null;
  kind: StudyMaterialKind;
  source: string | null;
  minutes: number | null;
  notes: string | null;
  archivedAt: string | null;
  createdAt: string;
  usedInSessions: StudyMaterialUsage[];
}

export interface StudyAttemptStepState {
  done: boolean;
  minutes: number;
  hintShown: boolean;
}

export interface StudyAttemptRubricScore {
  criterion: string;
  skill?: string;
  score: 0 | 1 | 2;
}

export interface StudySessionAttemptItem {
  id: string;
  sessionId: string;
  startedAt: string;
  finishedAt: string | null;
  status: "in_progress" | "finished" | "abandoned";
  minutesSpent: number | null;
  stepState: StudyAttemptStepState[];
  warmupResults: Record<string, unknown> | null;
  aiUsed: boolean;
  deliverable: { url?: string; text?: string } | null;
  deliverableSubmitted: boolean;
  rubricScores: StudyAttemptRubricScore[] | null;
  rubricSummary: {
    solo: number;
    withHelp: number;
    notYet: number;
    total: number;
  } | null;
  hintsUsed: number;
  confidenceBefore: number | null;
  confidenceAfter: number | null;
  reflection: string | null;
  cardsCreated: number;
}

export interface StudyPhaseCheckpointReadiness {
  threshold: number;
  skills: Array<{ skill: string; bestScore: 0 | 1 | 2 | null }>;
  soloSkillsCount: number;
  totalSkillsCount: number;
  hasQualifyingCheckpointAttempt: boolean;
  latestCheckpointPassedThreshold: boolean | null;
  failedAttemptWeakSkills: string[];
}

export interface StudyProgression {
  reviewXp: number;
  sessionXp: number;
  checkpointXp: number;
  totalXp: number;
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  streak: number;
  todayReviews: number;
  todayRetention: number | null;
  todayReviewXp: number;
  todayXp: number;
  studiedToday: boolean;
  floorDayToday: boolean;
}

export interface StudySessionItem {
  id: string;
  phaseId: string;
  phaseTitle?: string;
  planId?: string;
  planTitle?: string;
  planGoal?: string;
  unlocked?: boolean;
  order: number;
  title: string;
  details: string | null;
  kind: StudySessionKind;
  minutes: number;
  content: StudySessionContentV1 | null;
  completedAt: string | null;
  notes: string | null;
  inProgressAttemptId?: string | null;
  materials?: StudySessionMaterialLink[];
  attempts?: StudySessionAttemptItem[];
}

export interface StudyPhaseItem {
  id: string;
  planId: string;
  title: string;
  order: number;
  endsWithCheckpoint: boolean;
  checkpointPassedAt: string | null;
  status: "done" | "current" | "locked";
  unlocked: boolean;
  isComplete: boolean;
  awaitingCheckpoint: boolean;
  canPassCheckpoint: boolean;
  checkpointReadiness: StudyPhaseCheckpointReadiness;
  totalSessions: number;
  completedSessions: number;
  sessions: StudySessionItem[];
}

export interface StudyDeckSummary {
  id: string;
  title: string;
  planId: string | null;
  planTitle: string | null;
  completionHabitId: string | null;
  completionHabit: {
    id: string;
    name: string;
    color: string;
    icon: string;
  } | null;
  newPerDay: number;
  createdAt: string;
  totalCards: number;
  suspendedCards: number;
  reviewsDue: number;
  newAvailable: number;
  newIntroducedToday: number;
  newLeft: number;
  cardsToReview: number;
}

export interface StudyPlanNextSession {
  id: string;
  phaseId: string;
  phaseTitle: string;
  order: number;
  title: string;
  details: string | null;
  kind: StudySessionKind;
  minutes: number;
  firstObjective: string | null;
  inProgressAttemptId: string | null;
}

export interface StudyPlanItem {
  id: string;
  title: string;
  goal: string;
  targetDate: string | null;
  color: string;
  icon: string;
  schedule: StudyPlanSchedule | null;
  nextScheduleLabel: string | null;
  linkedHabitId: string | null;
  linkedHabit: {
    id: string;
    name: string;
    color: string;
    icon: string;
  } | null;
  createdAt: string;
  totalPhases: number;
  completedPhases: number;
  totalSessions: number;
  completedSessions: number;
  sessionsDone14d: number;
  reviewsDue: number;
  newLeft: number;
  cardsToReview: number;
  currentPhase: {
    id: string;
    title: string;
    order: number;
    awaitingCheckpoint: boolean;
  } | null;
  nextSession: StudyPlanNextSession | null;
  decks: StudyDeckSummary[];
  phases: StudyPhaseItem[];
}

export interface StudyOverview {
  today: string;
  timezone: string;
  progression: StudyProgression;
  materialsCount: number;
  plans: StudyPlanItem[];
  decks: StudyDeckSummary[];
}

export interface StudyCardIntervals {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

export interface StudyCardItem {
  id: string;
  deckId: string;
  deckTitle?: string;
  front: string;
  back: string;
  tags: string[];
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string | null;
  suspended: boolean;
  createdAt: string;
  intervals?: StudyCardIntervals;
}

export interface StudyReviewQueueResponse {
  cards: StudyCardItem[];
  counts: {
    reviewsDue: number;
    newCount: number;
    total: number;
  };
  progression: StudyProgression;
}

export interface StudyReviewCardResponse {
  card: StudyCardItem;
  requeueCard: StudyCardItem | null;
  deckDoneForToday: boolean;
  completionHabitCompleted: string | null;
  progression: StudyProgression;
}

export const apiPaths = {
  setupStatus: "/setup/status",
  me: "/me",
  categories: "/categories",
  allCategories: "/categories?includeArchived=true",
  areas: "/areas",
  allAreas: "/areas?includeArchived=true",
  checkinFields: "/checkins/fields",
  allCheckinFields: "/checkins/fields?includeArchived=true",
  habits: "/habits",
  tasks: (date: string) => `/tasks?date=${encodeURIComponent(date)}`,
  overdueTasks: "/tasks/overdue",
  taskCalendar: (month: string) =>
    `/tasks/calendar?month=${encodeURIComponent(month)}`,
  checkin: (date: string) => `/checkins?date=${encodeURIComponent(date)}`,
  wallets: "/wallets",
  budgets: "/budgets",
  allBudgets: "/budgets?includeArchived=true",
  transactions: "/transactions",
  plannedTransactions: "/planned-transactions",
  plannedQueue: "/planned-transactions/queue",
  financeSummary: (month: string) =>
    `/finance/summary?month=${encodeURIComponent(month)}`,
  studyOverview: "/study/overview",
  studyDecks: "/study/decks",
  studyMaterials: "/study/materials",
} as const;

export const api = {
  getSetupStatus: () =>
    request<{ needsSetup: boolean }>(apiPaths.setupStatus),

  completeSetup: (data: {
    setupToken: string;
    email: string;
    password: string;
    name?: string;
  }) =>
    request<{ token: string }>("/setup", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  login: (email: string, password: string) =>
    request<{ token: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  getMe: () => request<User>(apiPaths.me),

  getCategories: (includeArchived = false) =>
    request<Category[]>(
      includeArchived ? apiPaths.allCategories : apiPaths.categories,
    ),

  createCategory: (data: {
    name: string;
    slug?: string;
    kind?: CategoryKind;
    color?: string;
    icon?: string;
    countsTowardBudget?: boolean;
  }) =>
    request<Category>("/categories", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateCategory: (
    categoryId: string,
    data: {
      name?: string;
      kind?: CategoryKind;
      color?: string;
      icon?: string;
      countsTowardBudget?: boolean;
      archived?: boolean;
    },
  ) =>
    request<Category>(`/categories/${categoryId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  reorderCategories: (categoryIds: string[]) =>
    request<Category[]>("/categories/reorder", {
      method: "POST",
      body: JSON.stringify({ categoryIds }),
    }),

  deleteCategory: (categoryId: string) =>
    request<{ deleted: boolean; id: string }>(`/categories/${categoryId}`, {
      method: "DELETE",
    }),

  getAreas: (includeArchived = false) =>
    request<Area[]>(includeArchived ? apiPaths.allAreas : apiPaths.areas),

  createArea: (data: { name: string; slug?: string; color?: string }) =>
    request<Area>("/areas", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateArea: (
    areaId: string,
    data: { name?: string; color?: string; archived?: boolean },
  ) =>
    request<Area>(`/areas/${areaId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  reorderAreas: (areaIds: string[]) =>
    request<Area[]>("/areas/reorder", {
      method: "POST",
      body: JSON.stringify({ areaIds }),
    }),

  deleteArea: (areaId: string) =>
    request<{ deleted: boolean; id: string }>(`/areas/${areaId}`, {
      method: "DELETE",
    }),

  getCheckinFields: (includeArchived = false) =>
    request<CheckinField[]>(
      includeArchived ? apiPaths.allCheckinFields : apiPaths.checkinFields,
    ),

  createCheckinField: (data: {
    label: string;
    key?: string;
    type: CheckinFieldType;
    unit?: string | null;
    min?: number | null;
    max?: number | null;
    placeholder?: string | null;
    group?: string | null;
  }) =>
    request<CheckinField>("/checkins/fields", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateCheckinField: (
    fieldId: string,
    data: {
      label?: string;
      unit?: string | null;
      min?: number | null;
      max?: number | null;
      placeholder?: string | null;
      group?: string | null;
      archived?: boolean;
    },
  ) =>
    request<CheckinField>(`/checkins/fields/${fieldId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  reorderCheckinFields: (fieldIds: string[]) =>
    request<CheckinField[]>("/checkins/fields/reorder", {
      method: "POST",
      body: JSON.stringify({ fieldIds }),
    }),

  deleteCheckinField: (fieldId: string) =>
    request<{ deleted: boolean; id: string }>(`/checkins/fields/${fieldId}`, {
      method: "DELETE",
    }),

  getHabits: () => request<Habit[]>(apiPaths.habits),

  createHabit: (data: {
    name: string;
    color?: string;
    icon?: string;
    targetCount?: number;
    frequency?: HabitFrequency;
    weeklyDays?: number[];
    monthlyDays?: number[];
    yearlyDays?: Array<{ month: number; day: number }>;
    intervalDays?: number;
    trackingEnabled?: boolean;
  }) =>
    request<Habit>("/habits", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateHabit: (
    habitId: string,
    data: {
      name?: string;
      color?: string;
      icon?: string;
      targetCount?: number;
      frequency?: HabitFrequency;
      weeklyDays?: number[];
      monthlyDays?: number[];
      yearlyDays?: Array<{ month: number; day: number }>;
      intervalDays?: number;
      archive?: boolean;
      trackingEnabled?: boolean;
    },
  ) =>
    request<Habit>(`/habits/${habitId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteHabit: (habitId: string) =>
    request<Habit>(`/habits/${habitId}`, {
      method: "PATCH",
      body: JSON.stringify({ archive: true }),
    }),

  toggleHabit: (habitId: string, date: string) =>
    request<{
      count: number;
      targetCount: number;
      completed: boolean;
      date: string;
    }>(`/habits/${habitId}/toggle`, {
      method: "POST",
      body: JSON.stringify({ date }),
    }),

  skipHabitDay: (habitId: string, date: string) =>
    request<void>(`/habits/${habitId}/skip-day`, {
      method: "POST",
      body: JSON.stringify({ date }),
    }),

  restoreHabitDay: (habitId: string, date: string) =>
    request<void>(`/habits/${habitId}/restore-day`, {
      method: "POST",
      body: JSON.stringify({ date }),
    }),

  reorderHabits: (habitIds: string[]) =>
    request<Habit[]>("/habits/reorder", {
      method: "POST",
      body: JSON.stringify({ habitIds }),
    }),

  getTasks: (date: string) => request<Task[]>(apiPaths.tasks(date)),

  getOverdueTasks: () => request<Task[]>(apiPaths.overdueTasks),

  getTaskCalendar: (month: string) =>
    request<TaskCalendarDay[]>(apiPaths.taskCalendar(month)),

  createTask: (data: {
    title: string;
    details?: string;
    date: string;
    kind?: TaskKind;
    area?: string | null;
  }) =>
    request<Task>("/tasks", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getAvailableHabits: (date: string) =>
    request<AvailableHabit[]>(
      `/tasks/available-habits?date=${encodeURIComponent(date)}`,
    ),

  createHabitTask: (data: { habitId: string; date: string }) =>
    request<Task>("/tasks/habit", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateTask: (
    taskId: string,
    data: {
      title?: string;
      details?: string;
      status?: TaskStatus;
      kind?: TaskKind;
      area?: string | null;
      dropReason?: string;
    },
  ) =>
    request<Task>(`/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  toggleTask: (taskId: string) =>
    request<Task>(`/tasks/${taskId}/toggle`, {
      method: "POST",
    }),

  deleteTask: (taskId: string) =>
    request<void>(`/tasks/${taskId}`, {
      method: "DELETE",
    }),

  untrackHabitTask: (taskId: string) =>
    request<void>(`/tasks/${taskId}/untrack`, {
      method: "POST",
    }),

  reorderTasks: (date: string, taskIds: string[]) =>
    request<Task[]>("/tasks/reorder", {
      method: "POST",
      body: JSON.stringify({ date, taskIds }),
    }),

  transferTaskToToday: (taskId: string) =>
    request<Task>(`/tasks/${taskId}/transfer-to-today`, {
      method: "POST",
    }),

  createSubtask: (taskId: string, title: string) =>
    request<Subtask>(`/tasks/${taskId}/subtasks`, {
      method: "POST",
      body: JSON.stringify({ title }),
    }),

  toggleSubtask: (taskId: string, subtaskId: string) =>
    request<Subtask>(`/tasks/${taskId}/subtasks/${subtaskId}/toggle`, {
      method: "POST",
    }),

  deleteSubtask: (taskId: string, subtaskId: string) =>
    request<void>(`/tasks/${taskId}/subtasks/${subtaskId}`, {
      method: "DELETE",
    }),

  updateSubtask: (taskId: string, subtaskId: string, title: string) =>
    request<Subtask>(`/tasks/${taskId}/subtasks/${subtaskId}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),

  getCheckin: (date: string) =>
    request<DailyCheckinResponse>(apiPaths.checkin(date)),

  saveCheckin: (
    date: string,
    data: {
      values?: Record<string, unknown>;
      noSpend?: boolean;
      floorDay?: boolean;
      notes?: string | null;
    },
  ) =>
    request<DailyCheckinResponse>(`/checkins/${encodeURIComponent(date)}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  getWallets: () => request<Wallet[]>(apiPaths.wallets),

  createWallet: (data: {
    name: string;
    currency?: string;
    color?: string;
    icon?: string;
    initialAmount?: number;
  }) =>
    request<Wallet>("/wallets", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateWallet: (
    walletId: string,
    data: {
      name?: string;
      currency?: string;
      color?: string;
      icon?: string;
    },
  ) =>
    request<Wallet>(`/wallets/${walletId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteWallet: (walletId: string) =>
    request<void>(`/wallets/${walletId}`, {
      method: "DELETE",
    }),

  adjustWalletBalance: (
    walletId: string,
    data: {
      targetBalance: number;
      note?: string;
      date?: string;
    },
  ) =>
    request<{ wallet: Wallet; transaction: Transaction | null }>(
      `/wallets/${walletId}/adjust-balance`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),

  getFinanceSummary: (month: string) =>
    request<FinanceSummary>(apiPaths.financeSummary(month)),

  getBudgets: (includeArchived = false) =>
    request<BudgetsOverview>(
      includeArchived ? apiPaths.allBudgets : apiPaths.budgets,
    ),

  getBudgetTransactions: (
    budgetId: string,
    cursor?: string | null,
    limit = 20,
  ) => {
    const params = new URLSearchParams();
    if (cursor) params.set("cursor", cursor);
    if (limit) params.set("limit", String(limit));
    const qs = params.toString();
    return request<PaginatedBudgetTransactions>(
      `/budgets/${budgetId}/transactions${qs ? `?${qs}` : ""}`,
    );
  },

  createBudget: (data: {
    name: string;
    amount: number;
    period: BudgetItemPeriod;
    startDate?: string | null;
    endDate?: string | null;
    categories?: string[];
    color?: string;
    icon?: string;
  }) =>
    request<BudgetItem>("/budgets", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateBudget: (
    budgetId: string,
    data: {
      name?: string;
      amount?: number;
      period?: BudgetItemPeriod;
      startDate?: string | null;
      endDate?: string | null;
      categories?: string[];
      color?: string;
      icon?: string;
      sortOrder?: number;
      archived?: boolean;
    },
  ) =>
    request<BudgetItem>(`/budgets/${budgetId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  archiveBudget: (budgetId: string) =>
    request<BudgetItem>(`/budgets/${budgetId}`, {
      method: "DELETE",
    }),

  restoreBudget: (budgetId: string) =>
    request<BudgetItem>(`/budgets/${budgetId}/restore`, {
      method: "POST",
    }),

  reorderBudgets: (budgetIds: string[]) =>
    request<BudgetsOverview>("/budgets/reorder", {
      method: "POST",
      body: JSON.stringify({ budgetIds }),
    }),

  getTransactions: () => request<Transaction[]>(apiPaths.transactions),

  createTransaction: (data: {
    type: "income" | "expense" | "transfer";
    amount: number;
    date: string;
    category?: string;
    budgetId?: string | null;
    excludeFromFlex?: boolean;
    isAdjustment?: boolean;
    note?: string;
    fromWalletId?: string;
    toWalletId?: string;
  }) =>
    request<Transaction>("/transactions", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateTransaction: (
    transactionId: string,
    data: {
      type?: "income" | "expense" | "transfer";
      amount?: number;
      date?: string;
      category?: string;
      budgetId?: string | null;
      excludeFromFlex?: boolean;
      isAdjustment?: boolean;
      note?: string | null;
      fromWalletId?: string | null;
      toWalletId?: string | null;
    },
  ) =>
    request<Transaction>(`/transactions/${transactionId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteTransaction: (transactionId: string) =>
    request<{ deleted: boolean; id: string }>(`/transactions/${transactionId}`, {
      method: "DELETE",
    }),

  getPlannedTransactions: () =>
    request<PlannedTransaction[]>(apiPaths.plannedTransactions),

  getPlannedQueue: () => request<PlannedQueueItem[]>(apiPaths.plannedQueue),

  getNetworkProjection: ({
    unit,
    count,
    includeEveryday = true,
  }: NetworkProjectionRange) =>
    request<NetworkProjectionResponse>(
      `/planned-transactions/projection?unit=${unit}&count=${count}&includeEveryday=${includeEveryday ? "true" : "false"}`,
    ),

  createPlannedTransaction: (data: {
    type: "income" | "expense" | "transfer";
    category?: string;
    autoPost?: boolean;
    amount: number;
    note?: string;
    fromWalletId?: string;
    toWalletId?: string;
    kind: PlannedKind;
    scheduledDate?: string;
    frequency?: PlannedFrequency;
    weeklyDays?: number[];
    monthlyDays?: number[];
    yearlyDays?: Array<{ month: number; day: number }>;
    startDate?: string;
    endDate?: string;
  }) =>
    request<PlannedTransaction>("/planned-transactions", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updatePlannedTransaction: (
    id: string,
    data: {
      amount?: number;
      note?: string;
      category?: string | null;
      autoPost?: boolean;
      fromWalletId?: string;
      toWalletId?: string;
      active?: boolean;
      scheduledDate?: string;
      frequency?: PlannedFrequency;
      weeklyDays?: number[];
      monthlyDays?: number[];
      yearlyDays?: Array<{ month: number; day: number }>;
      startDate?: string;
      endDate?: string;
    },
  ) =>
    request<PlannedTransaction>(`/planned-transactions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  receivePlannedOccurrence: (
    id: string,
    dueDate: string,
    data?: {
      amount?: number;
      date?: string;
      walletId?: string;
      note?: string;
    },
  ) =>
    request<{
      idempotent: boolean;
      occurrence: {
        id: string;
        plannedTransactionId: string;
        dueDate: string;
        transactionId: string;
        skippedAt: null;
      };
      transaction: Transaction;
    }>(
      `/planned-transactions/${id}/occurrences/${encodeURIComponent(dueDate)}/receive`,
      {
        method: "POST",
        body: JSON.stringify(data ?? {}),
      },
    ),

  skipPlannedOccurrence: (id: string, dueDate: string) =>
    request<{
      id: string;
      plannedTransactionId: string;
      dueDate: string;
      transactionId: string | null;
      skippedAt: string;
    }>(
      `/planned-transactions/${id}/occurrences/${encodeURIComponent(dueDate)}/skip`,
      {
        method: "POST",
      },
    ),

  deletePlannedTransaction: (id: string) =>
    request<void>(`/planned-transactions/${id}`, {
      method: "DELETE",
    }),

  updateSettings: (data: {
    name?: string | null;
    baseColor?: string;
    accentColor?: string;
    currency?: string;
    timezone?: string;
    budgetPeriod?: BudgetPeriod;
    periodAnchors?: PeriodAnchors;
    budgetTarget?: number | null;
    floorDayLabel?: string;
    completeOnboarding?: boolean;
    savingsFloor?: number | null;
    studySessionsPerWeek?: number | null;
    defaultSpendWallet?: string | null;
  }) =>
    request<UserSettings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  getStudyOverview: () => request<StudyOverview>(apiPaths.studyOverview),

  createStudyPlan: (data: {
    title: string;
    goal?: string;
    targetDate?: string | null;
    color?: string;
    icon?: string;
    linkedHabitId?: string | null;
    schedule?: StudyPlanSchedule | null;
  }) =>
    request<{ id: string }>("/study/plans", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateStudyPlan: (
    planId: string,
    data: {
      title?: string;
      goal?: string;
      targetDate?: string | null;
      color?: string;
      icon?: string;
      linkedHabitId?: string | null;
      schedule?: StudyPlanSchedule | null;
      archive?: boolean;
    },
  ) =>
    request<{ id: string }>(`/study/plans/${planId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  exportStudyPlanPack: (planId: string) =>
    request<Record<string, unknown>>(`/study/plans/${planId}/export-pack`),

  importStudyPlanPack: (pack: Record<string, unknown>) =>
    request<{
      planId: string;
      title: string;
      phasesCreated: number;
      sessionsCreated: number;
      materialsUpserted: number;
      cardsAdded: number;
    }>("/study/plans/import-pack", {
      method: "POST",
      body: JSON.stringify({ pack }),
    }),

  createStudyPhase: (
    planId: string,
    data: { title: string; order?: number; endsWithCheckpoint?: boolean },
  ) =>
    request<{ id: string }>(`/study/plans/${planId}/phases`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateStudyPhase: (
    phaseId: string,
    data: { title?: string; order?: number; endsWithCheckpoint?: boolean },
  ) =>
    request<{ id: string }>(`/study/phases/${phaseId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteStudyPhase: (phaseId: string) =>
    request<void>(`/study/phases/${phaseId}`, {
      method: "DELETE",
    }),

  passStudyCheckpoint: (phaseId: string) =>
    request<{
      phase: { id: string; checkpointPassedAt: string | null };
      progression: StudyProgression;
    }>(`/study/phases/${phaseId}/pass-checkpoint`, {
      method: "POST",
    }),

  createStudyFixSession: (
    phaseId: string,
    data?: { skills?: string[]; title?: string; minutes?: number },
  ) =>
    request<StudySessionItem>(`/study/phases/${phaseId}/fix-session`, {
      method: "POST",
      body: JSON.stringify(data ?? {}),
    }),

  getStudySession: (sessionId: string) =>
    request<StudySessionItem>(`/study/sessions/${sessionId}`),

  createStudySession: (
    phaseId: string,
    data: {
      title: string;
      kind: StudySessionKind;
      details?: string | null;
      minutes?: number;
      content?: StudySessionContentV1 | Record<string, unknown> | null;
      materials?: Array<Record<string, unknown>>;
      prefillSkills?: string[];
      order?: number;
    },
  ) =>
    request<StudySessionItem>(`/study/phases/${phaseId}/sessions`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateStudySession: (
    sessionId: string,
    data: {
      title?: string;
      kind?: StudySessionKind;
      details?: string | null;
      notes?: string | null;
      minutes?: number;
      content?: StudySessionContentV1 | Record<string, unknown> | null;
      materials?: Array<Record<string, unknown>>;
      applyTemplate?: boolean;
      order?: number;
    },
  ) =>
    request<StudySessionItem>(`/study/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  importStudySessionContent: (
    sessionId: string,
    data: {
      content: Record<string, unknown>;
      materials?: Array<Record<string, unknown>>;
      minutes?: number;
      mode?: "replace" | "merge";
    },
  ) =>
    request<{ session: StudySessionItem; warnings: string[] }>(
      `/study/sessions/${sessionId}/import-content`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),

  deleteStudySession: (sessionId: string) =>
    request<void>(`/study/sessions/${sessionId}`, {
      method: "DELETE",
    }),

  completeStudySession: (sessionId: string, notes?: string | null) =>
    request<{
      session: StudySessionItem;
      attemptId?: string | null;
      habitCompleted: string | null;
      progression: StudyProgression;
    }>(`/study/sessions/${sessionId}/complete`, {
      method: "POST",
      body: JSON.stringify({ notes }),
    }),

  startOrResumeStudyAttempt: (sessionId: string) =>
    request<{
      resumed: boolean;
      attempt: StudySessionAttemptItem;
      warmupDeckCards: StudyCardItem[];
      session: StudySessionItem;
    }>(`/study/sessions/${sessionId}/attempts`, {
      method: "POST",
    }),

  updateStudyAttempt: (
    attemptId: string,
    data: {
      confidenceBefore?: number | null;
      confidenceAfter?: number | null;
      warmupResults?: Record<string, unknown> | null;
      stepState?: StudyAttemptStepState[];
      aiUsed?: boolean;
      deliverable?: { url?: string; text?: string } | null;
      rubricScores?: StudyAttemptRubricScore[] | null;
      reflection?: string | null;
      minutesSpent?: number | null;
    },
  ) =>
    request<StudySessionAttemptItem>(`/study/attempts/${attemptId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  finishStudyAttempt: (
    attemptId: string,
    data?: {
      confidenceBefore?: number | null;
      confidenceAfter?: number | null;
      warmupResults?: Record<string, unknown> | null;
      stepState?: StudyAttemptStepState[];
      aiUsed?: boolean;
      deliverable?: { url?: string; text?: string } | null;
      rubricScores?: StudyAttemptRubricScore[] | null;
      reflection?: string | null;
      minutesSpent?: number | null;
    },
  ) =>
    request<{
      attempt: StudySessionAttemptItem;
      sessionCompletedFirstTime: boolean;
      xpEarned: number;
      habitCompleted: string | null;
      progression: StudyProgression;
    }>(`/study/attempts/${attemptId}/finish`, {
      method: "POST",
      body: JSON.stringify(data ?? {}),
    }),

  abandonStudyAttempt: (attemptId: string) =>
    request<StudySessionAttemptItem>(`/study/attempts/${attemptId}/abandon`, {
      method: "POST",
    }),

  addStudySessionCards: (
    sessionId: string,
    data: {
      attemptId?: string;
      cards?: Array<{ front: string; back: string; tags?: string[] }>;
      useCardSeeds?: boolean;
    },
  ) =>
    request<{
      deckId: string;
      deckTitle: string;
      deckCreated: boolean;
      added: number;
      duplicatesSkipped: number;
      cardsCreatedTotal: number | null;
    }>(`/study/sessions/${sessionId}/cards`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getStudyMaterials: (params?: {
    q?: string;
    kind?: string;
    includeArchived?: boolean;
  }) => {
    const search = new URLSearchParams();
    if (params?.q) search.set("q", params.q);
    if (params?.kind) search.set("kind", params.kind);
    if (params?.includeArchived) search.set("includeArchived", "true");
    const qs = search.toString();
    return request<StudyMaterialItem[]>(
      `${apiPaths.studyMaterials}${qs ? `?${qs}` : ""}`,
    );
  },

  createStudyMaterial: (data: {
    title: string;
    url?: string | null;
    kind: StudyMaterialKind;
    source?: string | null;
    minutes?: number | null;
    notes?: string | null;
  }) =>
    request<StudyMaterialItem>(apiPaths.studyMaterials, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateStudyMaterial: (
    materialId: string,
    data: {
      title?: string;
      url?: string | null;
      kind?: StudyMaterialKind;
      source?: string | null;
      minutes?: number | null;
      notes?: string | null;
      archived?: boolean;
    },
  ) =>
    request<StudyMaterialItem>(`/study/materials/${materialId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteStudyMaterial: (materialId: string) =>
    request<void>(`/study/materials/${materialId}`, {
      method: "DELETE",
    }),

  getStudyDecks: () => request<StudyDeckSummary[]>(apiPaths.studyDecks),

  createStudyDeck: (data: {
    title: string;
    planId?: string | null;
    completionHabitId?: string | null;
    newPerDay?: number;
  }) =>
    request<StudyDeckSummary>("/study/decks", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateStudyDeck: (
    deckId: string,
    data: {
      title?: string;
      planId?: string | null;
      completionHabitId?: string | null;
      newPerDay?: number;
    },
  ) =>
    request<StudyDeckSummary>(`/study/decks/${deckId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteStudyDeck: (deckId: string) =>
    request<void>(`/study/decks/${deckId}`, {
      method: "DELETE",
    }),

  getStudyReviewQueue: (params?: { deckId?: string; planId?: string }) => {
    const search = new URLSearchParams();
    if (params?.deckId) search.set("deckId", params.deckId);
    if (params?.planId) search.set("planId", params.planId);
    const qs = search.toString();
    return request<StudyReviewQueueResponse>(
      `/study/review-queue${qs ? `?${qs}` : ""}`,
    );
  },

  reviewStudyCard: (cardId: string, rating: 1 | 2 | 3 | 4) =>
    request<StudyReviewCardResponse>(`/study/cards/${cardId}/review`, {
      method: "POST",
      body: JSON.stringify({ rating }),
    }),

  getStudyDeckCards: (
    deckId: string,
    params?: { q?: string; filter?: string },
  ) => {
    const search = new URLSearchParams();
    if (params?.q) search.set("q", params.q);
    if (params?.filter) search.set("filter", params.filter);
    const qs = search.toString();
    return request<StudyCardItem[]>(
      `/study/decks/${deckId}/cards${qs ? `?${qs}` : ""}`,
    );
  },

  createStudyCard: (
    deckId: string,
    data: { front: string; back: string; tags?: string[] },
  ) =>
    request<StudyCardItem>(`/study/decks/${deckId}/cards`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateStudyCard: (
    cardId: string,
    data: {
      front?: string;
      back?: string;
      tags?: string[];
      suspended?: boolean;
    },
  ) =>
    request<StudyCardItem>(`/study/cards/${cardId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteStudyCard: (cardId: string) =>
    request<void>(`/study/cards/${cardId}`, {
      method: "DELETE",
    }),

  importStudyCards: (
    deckId: string,
    data: { content: string; format?: "txt" | "csv" },
  ) =>
    request<{ added: number; duplicatesSkipped: number }>(
      `/study/decks/${deckId}/import`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),

  exportStudyCards: (deckId: string, format: "txt" | "csv" = "txt") =>
    request<{
      filename: string;
      format: "txt" | "csv";
      count: number;
      content: string;
    }>(`/study/decks/${deckId}/export?format=${format}`),
};
