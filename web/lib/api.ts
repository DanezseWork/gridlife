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

export const TRANSACTION_CATEGORIES = [
  "food",
  "transport",
  "relationship",
  "church",
  "personal",
  "treat",
  "care",
  "bills",
  "savings",
  "investment",
  "income",
  "other",
] as const;

export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number];

export const TASK_STATUSES = ["todo", "doing", "done", "dropped"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_KINDS = ["task", "decision", "waiting"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_AREAS = [
  "church",
  "career",
  "money",
  "relationship",
  "personal",
] as const;
export type TaskArea = (typeof TASK_AREAS)[number];

export type PaydayMarker = number | "last";

export interface UserSettings {
  id: string;
  userId: string;
  baseColor: string;
  accentColor: string;
  currency: string;
  timezone: string;
  flexTargetPerHalf: string | null;
  paydays: PaydayMarker[];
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
  area: TaskArea | null;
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
  bibleRecapDay: number | null;
  runKm: string | null;
  runSeconds: number | null;
  studySession: string | null;
  floorDay: boolean;
  phoneOut: boolean;
  notes: string | null;
}

export interface DailyCheckinResponse {
  date: string;
  checkin: DailyCheckin | null;
  spendingLogged: boolean;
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

export interface Transaction {
  id: string;
  userId: string;
  fromWalletId: string | null;
  toWalletId: string | null;
  amount: string;
  type: "income" | "expense" | "transfer";
  category: TransactionCategory;
  excludeFromFlex: boolean;
  note: string | null;
  date: string;
  createdAt: string;
  fromWallet: { id: string; name: string; currency: string } | null;
  toWallet: { id: string; name: string; currency: string } | null;
}

export type PlannedKind = "scheduled" | "recurring";
export type PlannedFrequency = "weekly" | "monthly" | "yearly";

export interface PlannedTransaction {
  id: string;
  type: "income" | "expense" | "transfer";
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
  nextDueDate: string | null;
  scheduleSummary: string;
}

export type ProjectionUnit = "week" | "month" | "year";

export interface NetworkProjectionRange {
  unit: ProjectionUnit;
  count: number;
}

export interface NetworkProjectionPoint {
  date: string;
  label: string;
  totals: Record<string, number>;
}

export const apiPaths = {
  me: "/me",
  habits: "/habits",
  tasks: (date: string) => `/tasks?date=${encodeURIComponent(date)}`,
  overdueTasks: "/tasks/overdue",
  taskCalendar: (month: string) =>
    `/tasks/calendar?month=${encodeURIComponent(month)}`,
  checkin: (date: string) => `/checkins?date=${encodeURIComponent(date)}`,
  wallets: "/wallets",
  transactions: "/transactions",
  plannedQueue: "/planned-transactions/queue",
} as const;

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  getMe: () => request<User>(apiPaths.me),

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
    area?: TaskArea | null;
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
      area?: TaskArea | null;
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
      bibleRecapDay?: number | null;
      runKm?: number | null;
      runSeconds?: number | null;
      studySession?: string | null;
      floorDay?: boolean;
      phoneOut?: boolean;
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

  getTransactions: () => request<Transaction[]>(apiPaths.transactions),

  createTransaction: (data: {
    type: "income" | "expense" | "transfer";
    amount: number;
    date: string;
    category?: TransactionCategory;
    excludeFromFlex?: boolean;
    note?: string;
    fromWalletId?: string;
    toWalletId?: string;
  }) =>
    request<Transaction>("/transactions", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getPlannedTransactions: () =>
    request<PlannedTransaction[]>("/planned-transactions"),

  getPlannedQueue: () => request<PlannedQueueItem[]>(apiPaths.plannedQueue),

  getNetworkProjection: ({ unit, count }: NetworkProjectionRange) =>
    request<NetworkProjectionPoint[]>(
      `/planned-transactions/projection?unit=${unit}&count=${count}`,
    ),

  createPlannedTransaction: (data: {
    type: "income" | "expense" | "transfer";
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

  deletePlannedTransaction: (id: string) =>
    request<void>(`/planned-transactions/${id}`, {
      method: "DELETE",
    }),

  updateSettings: (data: {
    baseColor?: string;
    accentColor?: string;
    currency?: string;
    timezone?: string;
    flexTargetPerHalf?: number | null;
    paydays?: PaydayMarker[];
    savingsFloor?: number | null;
    studySessionsPerWeek?: number | null;
    defaultSpendWallet?: string | null;
  }) =>
    request<UserSettings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};
