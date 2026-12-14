"use client";

import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { TaskCalendarDay } from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import {
  addMonths,
  getMonthCalendarDays,
  getTodayKey,
  toLocalDateKey,
} from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_HABIT_SQUARES = 4;

interface TaskCalendarProps {
  viewMonth: Date;
  onViewMonthChange: (month: Date) => void;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  days: TaskCalendarDay[];
}

function monthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function getCellStyle(
  total: number,
  completed: number,
  isSelected: boolean,
): React.CSSProperties {
  const selectionRing = isSelected
    ? { boxShadow: "0 0 0 2px var(--color-inverse)" }
    : {};

  if (total === 0) {
    return {
      background: "var(--color-surface-subtle)",
      ...selectionRing,
    };
  }

  const ratio = completed / total;
  const empty = "color-mix(in srgb, var(--color-inverse) 7%, transparent)";
  const partialFill =
    "color-mix(in srgb, var(--color-inverse) 20%, transparent)";
  const fullFill =
    "color-mix(in srgb, var(--color-inverse) 26%, transparent)";

  return {
    background:
      ratio >= 1
        ? fullFill
        : ratio > 0
          ? `linear-gradient(to top, ${partialFill} ${ratio * 100}%, ${empty} ${ratio * 100}%)`
          : empty,
    ...selectionRing,
  };
}

export function TaskCalendar({
  viewMonth,
  onViewMonthChange,
  selectedDate,
  onSelectDate,
  days,
}: TaskCalendarProps) {
  const mode = useThemeStore((state) => state.mode);
  const todayKey = getTodayKey();
  const monthLabel = viewMonth.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  const calendarDays = useMemo(
    () => getMonthCalendarDays(viewMonth),
    [viewMonth],
  );

  const dayMap = useMemo(
    () => new Map(days.map((day) => [day.date, day])),
    [days],
  );

  return (
    <section className="app-card rounded-2xl p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => onViewMonthChange(addMonths(viewMonth, -1))}
          className="flex h-11 w-11 items-center justify-center rounded-lg opacity-60 transition-opacity hover:opacity-100"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <span className="text-sm font-medium">{monthLabel}</span>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => onViewMonthChange(addMonths(viewMonth, 1))}
          className="flex h-11 w-11 items-center justify-center rounded-lg opacity-60 transition-opacity hover:opacity-100"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs opacity-50">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="py-1">
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {calendarDays.map((day, index) => {
          if (!day) {
            return <div key={`empty-${index}`} className="aspect-square" />;
          }

          const dateKey = toLocalDateKey(day);
          const summary = dayMap.get(dateKey);
          const total = summary?.total ?? 0;
          const completed = summary?.completed ?? 0;
          const completedHabits = summary?.completedHabits ?? [];
          const visibleHabits = completedHabits.slice(0, MAX_HABIT_SQUARES);
          const overflowCount = completedHabits.length - visibleHabits.length;
          const isToday = dateKey === todayKey;
          const isSelected = dateKey === selectedDate;
          const isFuture = dateKey > todayKey;

          return (
            <button
              key={dateKey}
              type="button"
              aria-label={`${dateKey}, ${completed} of ${total} tasks done`}
              aria-current={isSelected ? "date" : undefined}
              onClick={() => onSelectDate(dateKey)}
              className={cn(
                "relative flex aspect-square flex-col items-center justify-center rounded-lg text-sm transition-transform active:scale-95",
                isFuture && "opacity-45",
                isToday &&
                  !isSelected &&
                  "ring-1 ring-[color-mix(in_srgb,var(--color-inverse)_40%,transparent)]",
              )}
              style={getCellStyle(total, completed, isSelected)}
            >
              {visibleHabits.length > 0 && (
                <div className="absolute left-0.5 top-0.5 flex max-w-[calc(100%-1rem)] flex-wrap gap-px">
                  {visibleHabits.map((habit) => (
                    <span
                      key={habit.id}
                      aria-hidden
                      className="h-1.5 w-1.5 shrink-0 rounded-sm sm:h-2 sm:w-2"
                      style={{
                        background: getReadableItemColor(habit.color, mode),
                      }}
                    />
                  ))}
                  {overflowCount > 0 && (
                    <span className="text-[7px] leading-none opacity-55">
                      +{overflowCount}
                    </span>
                  )}
                </div>
              )}

              {total > 0 && (
                <span className="absolute right-1 top-0.5 text-[10px] leading-none opacity-50">
                  {total}
                </span>
              )}

              <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm font-medium leading-none tabular-nums">
                {day.getDate()}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export { monthKey };
