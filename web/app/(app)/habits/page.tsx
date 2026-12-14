"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ListChecks, Plus } from "lucide-react";
import { AddHabitDialog, type NewHabitForm } from "@/components/add-habit-dialog";
import { HabitCalendarDialog } from "@/components/habit-calendar-dialog";
import { PageContainer } from "@/components/page-container";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { SortableHabitList } from "@/components/sortable-habit-list";
import { EmptyState } from "@/components/ui/empty-state";
import { api, apiPaths, peekCached, type Habit } from "@/lib/api";
import { getTodayKey, toLocalDateKey } from "@/lib/dates";
import { nextHabitColor } from "@/lib/habit-colors";
import {
  HABIT_GRID_WEEKS_MOBILE,
  HABIT_GRID_WEEKS_YEAR,
  useHabitGridWeekCount,
} from "@/lib/habit-grid";
import { getDayProgress } from "@/lib/habit-progress";
import { cn } from "@/lib/utils";
import { showToast } from "@/store/toast";

const DAYS_PER_WEEK = 7;

function getGridWeeks(weekCount: number): string[][] {
  const weeks: string[][] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - (weekCount * DAYS_PER_WEEK - 1));

  const cursor = new Date(start);
  let currentWeek: string[] = [];

  while (cursor <= today) {
    currentWeek.push(toLocalDateKey(cursor));
    if (currentWeek.length === DAYS_PER_WEEK) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  if (currentWeek.length > 0) {
    weeks.push(currentWeek);
  }

  return weeks;
}

function habitCompletedOn(habit: Habit, dateKey: string): boolean {
  const progress = getDayProgress(habit, dateKey);
  return progress.due && progress.completed;
}

function habitDueOn(habit: Habit, dateKey: string): boolean {
  return getDayProgress(habit, dateKey).due;
}

export default function HabitsPage() {
  const [habits, setHabits] = useState<Habit[]>(
    () => peekCached<Habit[]>(apiPaths.habits) ?? [],
  );
  const [loading, setLoading] = useState(
    () => peekCached(apiPaths.habits) === undefined,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [calendarHabit, setCalendarHabit] = useState<Habit | null>(null);
  const [gridRangeOverride, setGridRangeOverride] = useState<
    "12w" | "year" | null
  >(null);
  const { weekCount: responsiveWeekCount } = useHabitGridWeekCount();
  const weekCount =
    gridRangeOverride === "12w"
      ? HABIT_GRID_WEEKS_MOBILE
      : gridRangeOverride === "year"
        ? HABIT_GRID_WEEKS_YEAR
        : responsiveWeekCount;
  const weeks = useMemo(() => getGridWeeks(weekCount), [weekCount]);
  const todayKey = getTodayKey();

  const dueTodayCount = useMemo(
    () => habits.filter((h) => habitDueOn(h, todayKey)).length,
    [habits, todayKey],
  );

  const completedTodayCount = useMemo(
    () => habits.filter((h) => habitCompletedOn(h, todayKey)).length,
    [habits, todayKey],
  );

  const loadHabits = useCallback(async (options?: { silent?: boolean }) => {
    const showSkeleton =
      !options?.silent && peekCached(apiPaths.habits) === undefined;
    if (showSkeleton) {
      setLoading(true);
    }
    try {
      const data = await api.getHabits();
      setHabits(data);
      setCalendarHabit((current) =>
        current ? (data.find((h) => h.id === current.id) ?? null) : null,
      );
    } finally {
      if (showSkeleton) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getHabits()
      .then((data) => {
        if (cancelled) return;
        setHabits(data);
        setCalendarHabit((current) =>
          current ? (data.find((h) => h.id === current.id) ?? null) : null,
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleToggleDate(habitId: string, dateKey: string) {
    await api.toggleHabit(habitId, dateKey);
    await loadHabits({ silent: true });
  }

  async function handleSkipDate(habitId: string, dateKey: string) {
    await api.skipHabitDay(habitId, dateKey);
    await loadHabits({ silent: true });
  }

  async function handleRestoreDate(habitId: string, dateKey: string) {
    await api.restoreHabitDay(habitId, dateKey);
    await loadHabits({ silent: true });
  }

  async function handleTrackToday(habitId: string) {
    const habit = habits.find((entry) => entry.id === habitId);
    if (!habit) return;

    const progress = getDayProgress(habit, todayKey);
    if (progress.skipped && progress.scheduled) {
      await api.restoreHabitDay(habitId, todayKey);
    } else {
      await api.createHabitTask({ habitId, date: todayKey });
    }
    await loadHabits({ silent: true });
  }

  async function handleCreate(form: NewHabitForm) {
    await api.createHabit({
      name: form.name,
      color: form.color,
      icon: form.icon,
      targetCount: form.targetCount,
      frequency: form.frequency,
      weeklyDays: form.frequency === "weekly" ? form.weeklyDays : undefined,
      monthlyDays: form.frequency === "monthly" ? form.monthlyDays : undefined,
      yearlyDays: form.frequency === "yearly" ? form.yearlyDays : undefined,
      intervalDays: form.frequency === "custom" ? form.intervalDays : undefined,
      trackingEnabled: form.trackingEnabled,
    });
    await loadHabits({ silent: true });
    showToast({ message: "Habit created", tone: "success" });
  }

  async function handleUpdate(habitId: string, form: NewHabitForm) {
    await api.updateHabit(habitId, {
      name: form.name,
      color: form.color,
      icon: form.icon,
      targetCount: form.targetCount,
      frequency: form.frequency,
      weeklyDays: form.frequency === "weekly" ? form.weeklyDays : undefined,
      monthlyDays: form.frequency === "monthly" ? form.monthlyDays : undefined,
      yearlyDays: form.frequency === "yearly" ? form.yearlyDays : undefined,
      intervalDays: form.frequency === "custom" ? form.intervalDays : undefined,
      trackingEnabled: form.trackingEnabled,
    });
    await loadHabits({ silent: true });
    showToast({ message: "Habit saved", tone: "success" });
  }

  async function handleDelete(habitId: string) {
    await api.deleteHabit(habitId);
    setEditingHabit(null);
    await loadHabits({ silent: true });
    showToast({ message: "Habit deleted" });
  }

  async function handleReorder(habitIds: string[]) {
    const reordered = await api.reorderHabits(habitIds);
    setHabits(reordered);
  }

  const isYearSelected = weekCount >= HABIT_GRID_WEEKS_YEAR;

  return (
    <PageContainer className="pb-8 lg:max-w-6xl xl:max-w-7xl">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-5 flex items-center justify-between gap-3 sm:mb-7">
          <div className="w-11" aria-hidden />

          <div className="min-w-0 flex-1 text-center">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Habits
            </h1>
            {!loading && habits.length > 0 && (
              <p className="mt-0.5 text-xs opacity-60 sm:text-sm">
                {dueTodayCount > 0
                  ? `${completedTodayCount}/${dueTodayCount} due today`
                  : "Nothing due today"}
              </p>
            )}
          </div>

          <button
            type="button"
            aria-label="Add habit"
            onClick={() => setDialogOpen(true)}
            className="btn-accent flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-95"
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} />
          </button>
        </header>

        {!loading && habits.length > 0 && (
          <div className="mb-3 flex items-center justify-end gap-1.5">
            {(
              [
                { key: "12w", label: "12 weeks", active: !isYearSelected },
                { key: "year", label: "Year", active: isYearSelected },
              ] as const
            ).map(({ key, label, active }) => (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setGridRangeOverride(key)}
                className={cn(
                  "min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors",
                  active
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-70 hover:opacity-100",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="flex flex-col gap-3 sm:gap-4">
            <ScanlineSkeleton className="h-36 rounded-2xl sm:h-40" />
            <ScanlineSkeleton className="h-36 rounded-2xl sm:h-40" />
          </div>
        ) : habits.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="No habits yet"
            description="Build daily or weekly streaks and see your progress over time."
            actionLabel="Add habit"
            onAction={() => setDialogOpen(true)}
          />
        ) : (
          <SortableHabitList
            habits={habits}
            weeks={weeks}
            weekCount={weekCount}
            onOpen={setCalendarHabit}
            onEdit={setEditingHabit}
            onToggleToday={(habitId) => handleToggleDate(habitId, todayKey)}
            onReorder={handleReorder}
          />
        )}
      </motion.div>

      <AddHabitDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onCreate={handleCreate}
        defaultColor={nextHabitColor(habits.length)}
      />

      <AddHabitDialog
        open={editingHabit !== null}
        onOpenChange={(open) => {
          if (!open) setEditingHabit(null);
        }}
        habit={editingHabit}
        onUpdate={handleUpdate}
        onDelete={handleDelete}
        defaultColor={editingHabit?.color ?? nextHabitColor(0)}
      />

      <HabitCalendarDialog
        habit={calendarHabit}
        open={calendarHabit !== null}
        onOpenChange={(open) => {
          if (!open) setCalendarHabit(null);
        }}
        onToggleDate={handleToggleDate}
        onSkipDate={handleSkipDate}
        onRestoreDate={handleRestoreDate}
        onTrackToday={handleTrackToday}
      />
    </PageContainer>
  );
}
