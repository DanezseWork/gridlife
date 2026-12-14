"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Calendar, CheckSquare, ChevronDown, Plus } from "lucide-react";
import { AddTaskDialog, type NewTaskForm } from "@/components/add-task-dialog";
import { DailyCheckinCard } from "@/components/daily-checkin-card";
import { OverdueTasksSection } from "@/components/overdue-tasks-section";
import { PageContainer } from "@/components/page-container";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { SortableTaskList } from "@/components/sortable-task-list";
import { TaskCalendar, monthKey } from "@/components/task-calendar";
import { EmptyState } from "@/components/ui/empty-state";
import {
  api,
  apiPaths,
  peekCached,
  type Area,
  type BudgetsOverview,
  type CheckinField,
  type DailyCheckinResponse,
  type Task,
  type TaskCalendarDay,
  type TaskKind,
  type TaskStatus,
  type User,
} from "@/lib/api";
import {
  getTodayKey,
  getYesterdayKey,
  isLoggableHabitDateKey,
  isPastDateKey,
  isReadOnlyTaskDateKey,
  parseDateKey,
} from "@/lib/dates";
import { cn } from "@/lib/utils";
import { showToast } from "@/store/toast";

function formatSelectedDateLabel(dateKey: string): string {
  const todayKey = getTodayKey();
  const yesterdayKey = getYesterdayKey();
  if (dateKey === todayKey) return "Today";
  if (dateKey === yesterdayKey) return "Yesterday";

  const date = parseDateKey(dateKey);
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatShortDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export default function TasksPage() {
  const todayKey = getTodayKey();
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [viewMonth, setViewMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [tasks, setTasks] = useState<Task[]>(
    () => peekCached<Task[]>(apiPaths.tasks(todayKey)) ?? [],
  );
  const [overdueTasks, setOverdueTasks] = useState<Task[]>(
    () => peekCached<Task[]>(apiPaths.overdueTasks) ?? [],
  );
  const [pendingHiddenIds, setPendingHiddenIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [checkinData, setCheckinData] = useState<DailyCheckinResponse | null>(
    () => peekCached<DailyCheckinResponse>(apiPaths.checkin(todayKey)) ?? null,
  );
  const [checkinFields, setCheckinFields] = useState<CheckinField[]>(
    () => peekCached<CheckinField[]>(apiPaths.checkinFields) ?? [],
  );
  const [areas, setAreas] = useState<Area[]>(
    () => peekCached<Area[]>(apiPaths.areas) ?? [],
  );
  const [floorDayLabel, setFloorDayLabel] = useState<string>(
    () =>
      peekCached<User>(apiPaths.me)?.settings?.floorDayLabel ?? "Rest day",
  );
  const [budgetsOverview, setBudgetsOverview] =
    useState<BudgetsOverview | null>(
      () =>
        peekCached<BudgetsOverview>(apiPaths.budgets) ??
        peekCached<BudgetsOverview>(apiPaths.allBudgets) ??
        null,
    );
  const [calendarDays, setCalendarDays] = useState<TaskCalendarDay[]>(
    () =>
      peekCached<TaskCalendarDay[]>(
        apiPaths.taskCalendar(monthKey(new Date())),
      ) ?? [],
  );
  const [loadingTasks, setLoadingTasks] = useState(
    () => peekCached(apiPaths.tasks(todayKey)) === undefined,
  );
  const [loadingCalendar, setLoadingCalendar] = useState(
    () => peekCached(apiPaths.taskCalendar(monthKey(new Date()))) === undefined,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [transferringTaskId, setTransferringTaskId] = useState<string | null>(
    null,
  );

  const visibleTasks = useMemo(
    () => tasks.filter((t) => !pendingHiddenIds.has(t.id)),
    [tasks, pendingHiddenIds],
  );
  const visibleOverdue = useMemo(
    () => overdueTasks.filter((t) => !pendingHiddenIds.has(t.id)),
    [overdueTasks, pendingHiddenIds],
  );

  const completedCount = useMemo(
    () => visibleTasks.filter((task) => task.completed).length,
    [visibleTasks],
  );

  const loadTasks = useCallback(
    async (date: string, options?: { silent?: boolean }) => {
      const cached = peekCached<Task[]>(apiPaths.tasks(date));
      if (cached && !options?.silent) setTasks(cached);
      const showSkeleton = !options?.silent && !cached;
      if (showSkeleton) {
        setLoadingTasks(true);
      }
      try {
        const data = await api.getTasks(date);
        setTasks(data);
      } finally {
        if (showSkeleton) {
          setLoadingTasks(false);
        }
      }
    },
    [],
  );

  const loadOverdue = useCallback(async () => {
    const data = await api.getOverdueTasks();
    setOverdueTasks(data);
  }, []);

  const loadCalendar = useCallback(
    async (month: Date, options?: { silent?: boolean }) => {
      const cached = peekCached<TaskCalendarDay[]>(
        apiPaths.taskCalendar(monthKey(month)),
      );
      if (cached && !options?.silent) setCalendarDays(cached);
      const showSkeleton = !options?.silent && !cached;
      if (showSkeleton) {
        setLoadingCalendar(true);
      }
      try {
        const data = await api.getTaskCalendar(monthKey(month));
        setCalendarDays(data);
      } finally {
        if (showSkeleton) {
          setLoadingCalendar(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    api
      .getTasks(selectedDate)
      .then((data) => {
        if (!cancelled) setTasks(data);
      })
      .finally(() => {
        if (!cancelled) setLoadingTasks(false);
      });
    api
      .getCheckin(selectedDate)
      .then((data) => {
        if (!cancelled) setCheckinData(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  useEffect(() => {
    api
      .getOverdueTasks()
      .then((data) => setOverdueTasks(data))
      .catch(() => undefined);
    api
      .getCheckinFields()
      .then((fields) => setCheckinFields(fields))
      .catch(() => undefined);
    api
      .getAreas()
      .then((list) => setAreas(list))
      .catch(() => undefined);
    api
      .getMe()
      .then((me) => {
        if (me.settings?.floorDayLabel) {
          setFloorDayLabel(me.settings.floorDayLabel);
        }
      })
      .catch(() => undefined);
    api
      .getBudgets()
      .then((overview) => setBudgetsOverview(overview))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getTaskCalendar(monthKey(viewMonth))
      .then((data) => {
        if (!cancelled) setCalendarDays(data);
      })
      .finally(() => {
        if (!cancelled) setLoadingCalendar(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMonth]);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadTasks(selectedDate, { silent: true }),
      loadOverdue(),
      loadCalendar(viewMonth, { silent: true }),
    ]);
  }, [loadTasks, loadOverdue, loadCalendar, selectedDate, viewMonth]);

  function hideTaskId(taskId: string) {
    setPendingHiddenIds((prev) => new Set(prev).add(taskId));
  }

  function unhideTaskId(taskId: string) {
    setPendingHiddenIds((prev) => {
      const next = new Set(prev);
      next.delete(taskId);
      return next;
    });
  }

  async function handleSaveCheckin(payload: {
    values: Record<string, unknown>;
    noSpend: boolean;
    floorDay: boolean;
    notes: string | null;
  }) {
    const saved = await api.saveCheckin(selectedDate, payload);
    setCheckinData(saved);
    void api
      .getBudgets()
      .then((overview) => setBudgetsOverview(overview))
      .catch(() => undefined);
  }

  async function handleToggle(taskId: string) {
    const target = tasks.find((t) => t.id === taskId);
    const wasCompletingStandalone =
      target && !target.habitId && !target.completed;
    await api.toggleTask(taskId);
    await refreshAll();
    if (wasCompletingStandalone) {
      showToast({
        message: "Task completed",
        onUndo: async () => {
          await api.toggleTask(taskId);
          await refreshAll();
        },
      });
    }
  }

  async function handleCreate(form: NewTaskForm) {
    await api.createTask({
      title: form.title,
      details: form.details || undefined,
      date: selectedDate,
      kind: form.kind,
      area: form.area,
    });
    await refreshAll();
    showToast({ message: "Task added", tone: "success" });
  }

  async function handleCreateHabit(habitId: string) {
    await api.createHabitTask({ habitId, date: selectedDate });
    await refreshAll();
    showToast({ message: "Habit added to day", tone: "success" });
  }

  function handleDeleteWithUndo(taskId: string) {
    hideTaskId(taskId);
    showToast({
      message: "Task deleted",
      onUndo: () => unhideTaskId(taskId),
      onCommit: async () => {
        try {
          await api.deleteTask(taskId);
        } finally {
          unhideTaskId(taskId);
          await refreshAll();
        }
      },
    });
  }

  function handleDropTaskWithUndo(taskId: string) {
    hideTaskId(taskId);
    showToast({
      message: "Task dropped",
      onUndo: () => unhideTaskId(taskId),
      onCommit: async () => {
        try {
          await api.updateTask(taskId, { status: "dropped" });
        } finally {
          unhideTaskId(taskId);
          await refreshAll();
        }
      },
    });
  }

  async function handleUntrack(taskId: string) {
    await api.untrackHabitTask(taskId);
    await refreshAll();
  }

  async function handleReorder(taskIds: string[]) {
    const reordered = await api.reorderTasks(selectedDate, taskIds);
    setTasks(reordered);
  }

  async function handleTransferToToday(taskId: string) {
    setTransferringTaskId(taskId);
    try {
      await api.transferTaskToToday(taskId);
      await refreshAll();
      showToast({ message: "Moved to today" });
    } finally {
      setTransferringTaskId(null);
    }
  }

  async function handleMoveAllOverdueToToday() {
    const targets = visibleOverdue;
    if (targets.length === 0) return;
    await Promise.all(targets.map((t) => api.transferTaskToToday(t.id)));
    await refreshAll();
    showToast({
      message: `Moved ${targets.length} ${targets.length === 1 ? "task" : "tasks"} to today`,
      tone: "success",
    });
  }

  function handleOverdueDone(task: Task) {
    hideTaskId(task.id);
    showToast({
      message: `Done: ${task.title}`,
      onUndo: () => unhideTaskId(task.id),
      onCommit: async () => {
        try {
          await api.updateTask(task.id, { status: "done" });
        } finally {
          unhideTaskId(task.id);
          await refreshAll();
        }
      },
    });
  }

  function handleOverdueDrop(task: Task) {
    hideTaskId(task.id);
    showToast({
      message: `Dropped: ${task.title}`,
      onUndo: () => unhideTaskId(task.id),
      onCommit: async () => {
        try {
          await api.updateTask(task.id, { status: "dropped" });
        } finally {
          unhideTaskId(task.id);
          await refreshAll();
        }
      },
    });
  }

  async function handleCreateSubtask(taskId: string, title: string) {
    await api.createSubtask(taskId, title);
    await refreshAll();
  }

  async function handleToggleSubtask(taskId: string, subtaskId: string) {
    await api.toggleSubtask(taskId, subtaskId);
    await refreshAll();
  }

  async function handleDeleteSubtask(taskId: string, subtaskId: string) {
    await api.deleteSubtask(taskId, subtaskId);
    await refreshAll();
  }

  async function handleUpdate(
    taskId: string,
    data: {
      title: string;
      details?: string;
      status?: TaskStatus;
      kind?: TaskKind;
      area?: string | null;
      dropReason?: string;
    },
  ) {
    await api.updateTask(taskId, data);
    await refreshAll();
    showToast({ message: "Task saved", tone: "success" });
  }

  function handleViewMonthChange(nextMonth: Date) {
    setViewMonth(nextMonth);
    const cachedCal = peekCached<TaskCalendarDay[]>(
      apiPaths.taskCalendar(monthKey(nextMonth)),
    );
    if (cachedCal) {
      setCalendarDays(cachedCal);
      setLoadingCalendar(false);
    } else {
      setLoadingCalendar(true);
    }
  }

  function handleSelectDate(dateKey: string) {
    setSelectedDate(dateKey);
    const cachedTasks = peekCached<Task[]>(apiPaths.tasks(dateKey));
    if (cachedTasks) {
      setTasks(cachedTasks);
      setLoadingTasks(false);
    } else {
      setLoadingTasks(true);
    }
    const cachedCheckin = peekCached<DailyCheckinResponse>(
      apiPaths.checkin(dateKey),
    );
    setCheckinData(cachedCheckin ?? null);
    const date = parseDateKey(dateKey);
    handleViewMonthChange(new Date(date.getFullYear(), date.getMonth(), 1));
  }

  const isReadOnlyDate = isReadOnlyTaskDateKey(selectedDate);
  const isPastDate = isPastDateKey(selectedDate);
  const isYesterday = selectedDate === getYesterdayKey();
  const isCheckinEditable = isLoggableHabitDateKey(selectedDate);

  const canToggleTask = (task: Task) => {
    if (isReadOnlyDate) return false;
    if (task.habitId) return isLoggableHabitDateKey(selectedDate);
    if (!task.completed && task.subtasks.length > 0) {
      return task.subtasks.every((subtask) => subtask.completed);
    }
    return true;
  };

  const monthLabel = viewMonth.toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });

  return (
    <PageContainer className="pb-8 lg:max-w-6xl xl:max-w-7xl">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-5 flex items-center justify-between gap-3 sm:mb-7">
          {selectedDate !== todayKey ? (
            <button
              type="button"
              onClick={() => handleSelectDate(todayKey)}
              className="btn-accent-outline min-h-11 rounded-xl px-3 text-xs font-medium"
            >
              Today
            </button>
          ) : (
            <div className="w-11" aria-hidden />
          )}

          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              {formatSelectedDateLabel(selectedDate)}
            </h1>
            <p className="mt-0.5 text-xs opacity-60 sm:text-sm">
              {formatShortDate(selectedDate)}
              {!loadingTasks && visibleTasks.length > 0
                ? ` · ${completedCount}/${visibleTasks.length} done`
                : ""}
            </p>
          </div>

          {isPastDate ? (
            <div className="w-11" aria-hidden />
          ) : (
            <button
              type="button"
              aria-label="Add task or habit"
              onClick={() => setDialogOpen(true)}
              className="btn-accent flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-95"
            >
              <Plus className="h-5 w-5" strokeWidth={2.5} />
            </button>
          )}
        </header>

        <DailyCheckinCard
          date={selectedDate}
          data={checkinData}
          fields={checkinFields}
          floorDayLabel={floorDayLabel}
          flexBudget={budgetsOverview?.flex ?? null}
          currency={budgetsOverview?.currency}
          editable={isCheckinEditable}
          onSave={handleSaveCheckin}
        />

        {selectedDate === todayKey && (
          <OverdueTasksSection
            tasks={visibleOverdue}
            onDone={handleOverdueDone}
            onMoveToToday={handleTransferToToday}
            onMoveAllToToday={handleMoveAllOverdueToToday}
            onDrop={handleOverdueDrop}
          />
        )}

        <div className="mb-4 flex flex-col gap-3">
          {loadingTasks ? (
            <>
              <ScanlineSkeleton className="h-16 rounded-2xl" />
              <ScanlineSkeleton className="h-16 rounded-2xl" />
            </>
          ) : visibleTasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title={
                selectedDate === todayKey
                  ? "Nothing on the list today"
                  : isReadOnlyDate
                    ? "No tasks recorded"
                    : "No tasks for this day"
              }
              description={
                selectedDate === todayKey
                  ? "Due habits appear here automatically, or add a task for today."
                  : isReadOnlyDate
                    ? "Past days are read-only."
                    : "Add a task or habit to plan this day."
              }
              actionLabel={!isPastDate ? "Add task" : undefined}
              onAction={!isPastDate ? () => setDialogOpen(true) : undefined}
            />
          ) : (
            <SortableTaskList
              tasks={visibleTasks}
              canToggle={canToggleTask}
              onToggle={handleToggle}
              onDelete={isReadOnlyDate ? undefined : handleDeleteWithUndo}
              onDrop={isReadOnlyDate ? undefined : handleDropTaskWithUndo}
              onUntrack={!isPastDate ? handleUntrack : undefined}
              allowHabitUntrack={!isPastDate}
              onUpdate={isReadOnlyDate ? undefined : handleUpdate}
              onCreateSubtask={isReadOnlyDate ? undefined : handleCreateSubtask}
              onToggleSubtask={isReadOnlyDate ? undefined : handleToggleSubtask}
              onDeleteSubtask={isReadOnlyDate ? undefined : handleDeleteSubtask}
              onTransfer={isYesterday ? handleTransferToToday : undefined}
              transferringTaskId={transferringTaskId}
              onReorder={handleReorder}
              readOnly={isReadOnlyDate}
            />
          )}
        </div>

        <section className="space-y-3">
          <button
            type="button"
            aria-expanded={calendarOpen}
            onClick={() => setCalendarOpen((v) => !v)}
            className="app-card flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-subtle)]"
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Calendar aria-hidden className="h-4 w-4 opacity-70" />
              <span>Calendar</span>
              <span className="text-xs font-normal opacity-60">
                {monthLabel}
              </span>
            </span>
            <ChevronDown
              aria-hidden
              className={cn(
                "h-4 w-4 opacity-60 transition-transform",
                calendarOpen && "rotate-180",
              )}
            />
          </button>

          {calendarOpen &&
            (loadingCalendar ? (
              <ScanlineSkeleton className="h-80 rounded-2xl" />
            ) : (
              <TaskCalendar
                viewMonth={viewMonth}
                onViewMonthChange={handleViewMonthChange}
                selectedDate={selectedDate}
                onSelectDate={handleSelectDate}
                days={calendarDays}
              />
            ))}
        </section>
      </motion.div>

      <AddTaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        date={selectedDate}
        areas={areas}
        onCreateTask={handleCreate}
        onCreateHabit={handleCreateHabit}
      />
    </PageContainer>
  );
}
