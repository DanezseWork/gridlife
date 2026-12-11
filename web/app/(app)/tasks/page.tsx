"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Plus } from "lucide-react";
import { AddTaskDialog, type NewTaskForm } from "@/components/add-task-dialog";
import { DailyCheckinCard } from "@/components/daily-checkin-card";
import { OverdueTasksSection } from "@/components/overdue-tasks-section";
import { PageContainer } from "@/components/page-container";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { SortableTaskList } from "@/components/sortable-task-list";
import { TaskCalendar, monthKey } from "@/components/task-calendar";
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

function formatSelectedDateLabel(dateKey: string): string {
  const todayKey = getTodayKey();
  const yesterdayKey = getYesterdayKey();
  if (dateKey === todayKey) return "Today";
  if (dateKey === yesterdayKey) return "Yesterday";

  const date = parseDateKey(dateKey);
  return date.toLocaleDateString(undefined, {
    weekday: "long",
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
  const [transferringTaskId, setTransferringTaskId] = useState<string | null>(
    null,
  );

  const completedCount = useMemo(
    () => tasks.filter((task) => task.completed).length,
    [tasks],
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

  async function refreshAll() {
    await Promise.all([
      loadTasks(selectedDate, { silent: true }),
      loadOverdue(),
      loadCalendar(viewMonth, { silent: true }),
    ]);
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
    await api.toggleTask(taskId);
    await refreshAll();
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
  }

  async function handleCreateHabit(habitId: string) {
    await api.createHabitTask({ habitId, date: selectedDate });
    await refreshAll();
  }

  async function handleDelete(taskId: string) {
    await api.deleteTask(taskId);
    await refreshAll();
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
    } finally {
      setTransferringTaskId(null);
    }
  }

  async function handleOverdueDone(taskId: string) {
    await api.updateTask(taskId, { status: "done" });
    await refreshAll();
  }

  async function handleOverdueDrop(taskId: string, reason: string) {
    await api.updateTask(taskId, { status: "dropped", dropReason: reason });
    await refreshAll();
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
  }

  async function handleUpdateSubtask(
    taskId: string,
    subtaskId: string,
    title: string,
  ) {
    await api.updateSubtask(taskId, subtaskId, title);
    await refreshAll();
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

  return (
    <PageContainer className="pb-8 lg:max-w-6xl xl:max-w-7xl">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-6 flex items-center justify-between gap-3 sm:mb-8">
          <div className="w-10" aria-hidden />

          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Tasks
            </h1>
            <p className="mt-0.5 text-xs opacity-50 sm:text-sm">
              {formatSelectedDateLabel(selectedDate)}
              {!loadingTasks && tasks.length > 0
                ? ` · ${completedCount}/${tasks.length} done`
                : ""}
            </p>
          </div>

          {isPastDate ? (
            <div className="w-10" aria-hidden />
          ) : (
            <button
              type="button"
              aria-label="Add task or habit"
              onClick={() => setDialogOpen(true)}
              className="btn-accent flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-95"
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
            tasks={overdueTasks}
            onDone={handleOverdueDone}
            onMoveToToday={handleTransferToToday}
            onDrop={handleOverdueDrop}
          />
        )}

        <div className="mb-6 flex flex-col gap-3 sm:gap-4">
          {loadingTasks ? (
            <>
              <ScanlineSkeleton className="h-20 rounded-2xl" />
              <ScanlineSkeleton className="h-20 rounded-2xl" />
            </>
          ) : tasks.length === 0 ? (
            <div className="app-card rounded-2xl p-8 text-center">
              <p className="text-sm opacity-60 sm:text-base">
                {selectedDate === todayKey
                  ? "Nothing on the list today. Habits due today appear here automatically, or tap + to add a task."
                  : isReadOnlyDate
                    ? "No tasks were recorded for this day."
                    : "No tasks for this day."}
              </p>
            </div>
          ) : (
            <SortableTaskList
              tasks={tasks}
              canToggle={canToggleTask}
              onToggle={handleToggle}
              onDelete={isReadOnlyDate ? undefined : handleDelete}
              onUntrack={!isPastDate ? handleUntrack : undefined}
              allowHabitUntrack={!isPastDate}
              onUpdate={isReadOnlyDate ? undefined : handleUpdate}
              onCreateSubtask={isReadOnlyDate ? undefined : handleCreateSubtask}
              onToggleSubtask={isReadOnlyDate ? undefined : handleToggleSubtask}
              onUpdateSubtask={isReadOnlyDate ? undefined : handleUpdateSubtask}
              onDeleteSubtask={isReadOnlyDate ? undefined : handleDeleteSubtask}
              onTransfer={isYesterday ? handleTransferToToday : undefined}
              transferringTaskId={transferringTaskId}
              onReorder={handleReorder}
              readOnly={isReadOnlyDate}
            />
          )}
        </div>

        {loadingCalendar ? (
          <ScanlineSkeleton className="h-80 rounded-2xl" />
        ) : (
          <TaskCalendar
            viewMonth={viewMonth}
            onViewMonthChange={handleViewMonthChange}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            days={calendarDays}
          />
        )}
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
