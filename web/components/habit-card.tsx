"use client";

import { createElement, useMemo, type HTMLAttributes } from "react";
import { Check, Flame, GripVertical, PauseCircle, Plus } from "lucide-react";
import { HabitFrequencyBadge } from "@/components/habit-frequency-badge";
import type { Habit } from "@/lib/api";
import { getOnAccentColor, getReadableItemColor } from "@/lib/color-utils";
import { getTodayKey } from "@/lib/dates";
import { getHabitIconComponent } from "@/lib/habit-icons";
import {
  getCellBackground,
  getDayProgress,
  getManualCellOutline,
  getSkippedCellBackground,
} from "@/lib/habit-progress";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

interface HabitCardProps {
  habit: Habit;
  weeks: string[][];
  weekCount: number;
  onOpen: (habit: Habit) => void;
  onEdit: (habit: Habit) => void;
  onToggleToday: (habitId: string) => void;
  dragHandleProps?: HTMLAttributes<HTMLButtonElement>;
  isDragging?: boolean;
}

export function HabitCard({
  habit,
  weeks,
  weekCount,
  onOpen,
  onEdit,
  onToggleToday,
  dragHandleProps,
  isDragging = false,
}: HabitCardProps) {
  const mode = useThemeStore((state) => state.mode);
  const displayColor = getReadableItemColor(habit.color, mode);
  const onDisplayColor = getOnAccentColor(displayColor);
  const todayKey = getTodayKey();
  const todayProgress = getDayProgress(habit, todayKey);
  const denseGrid = weekCount > 26;
  const isTracking = habit.trackingEnabled;
  const isDueToday = todayProgress.due;
  const isSkippedToday = todayProgress.skipped && todayProgress.scheduled;

  const progressByDate = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getDayProgress>>();
    for (const week of weeks) {
      for (const date of week) {
        map.set(date, getDayProgress(habit, date));
      }
    }
    return map;
  }, [habit, weeks]);

  const statusText = (() => {
    if (!isTracking) return "Paused";
    if (isSkippedToday) return "Skipped today";
    if (!isDueToday) return "Off today";
    if (todayProgress.completed) return "Done today";
    if (todayProgress.count > 0) {
      return `${todayProgress.count}/${todayProgress.targetCount} today`;
    }
    return habit.targetCount > 1 ? `${habit.targetCount}× today` : null;
  })();

  return (
    <article
      className={cn(
        "app-card rounded-2xl p-3.5 sm:p-5",
        isDragging && "shadow-lg",
        !isTracking && "opacity-75",
      )}
    >
      {/* Row 1: Drag handle + Icon + Full Name (tap to edit) + Today's check button */}
      <div className="flex items-center gap-2">
        {dragHandleProps && (
          <button
            type="button"
            aria-label={`Reorder ${habit.name}`}
            className="flex h-11 w-7 shrink-0 cursor-grab items-center justify-center rounded-lg opacity-35 transition-opacity hover:opacity-75 active:cursor-grabbing"
            {...dragHandleProps}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onEdit(habit)}
          aria-label={`Edit ${habit.name}`}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl py-0.5 text-left transition-colors hover:bg-[var(--color-surface-subtle)]"
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11"
            style={{
              background: `color-mix(in srgb, ${displayColor} 15%, transparent)`,
            }}
          >
            {createElement(getHabitIconComponent(habit.icon), {
              className: "h-5 w-5",
              style: { color: displayColor },
            })}
          </div>

          <h2 className="min-w-0 flex-1 text-base font-semibold leading-snug break-words sm:text-lg">
            {habit.name}
          </h2>
        </button>

        <button
          type="button"
          disabled={!isDueToday || !isTracking}
          aria-label={
            !isTracking
              ? `${habit.name} tracking is paused`
              : isSkippedToday
                ? `${habit.name} is skipped today`
                : !isDueToday
                  ? `${habit.name} is not due today`
                  : todayProgress.completed
                    ? `Reset ${habit.name} for today`
                    : `Log progress for ${habit.name}`
          }
          onClick={() => onToggleToday(habit.id)}
          className={cn(
            "relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl transition-transform active:scale-95",
            !todayProgress.completed && isDueToday && isTracking && "border-2 bg-transparent",
            (!isDueToday || !isTracking) &&
              "border border-[var(--color-border)] opacity-55",
          )}
          style={{
            background: todayProgress.completed ? displayColor : "transparent",
            borderColor:
              isDueToday && isTracking ? displayColor : "var(--color-border)",
          }}
        >
          {!todayProgress.completed && todayProgress.count > 0 && isDueToday && (
            <div
              className="absolute inset-x-0 bottom-0"
              style={{
                height: `${todayProgress.ratio * 100}%`,
                background: `color-mix(in srgb, ${displayColor} 35%, transparent)`,
              }}
            />
          )}
          {!isTracking ? (
            <span className="relative text-[10px] font-medium uppercase">
              Paused
            </span>
          ) : isSkippedToday ? (
            <span className="relative text-[10px] font-medium uppercase">
              Skip
            </span>
          ) : !isDueToday ? (
            <span className="relative text-[10px] font-medium uppercase">
              Off
            </span>
          ) : todayProgress.completed ? (
            <Check
              className="relative h-5 w-5"
              style={{ color: onDisplayColor }}
              strokeWidth={2.5}
            />
          ) : todayProgress.count > 0 ? (
            <span
              className="relative font-data text-xs font-semibold"
              style={{ color: displayColor }}
            >
              {todayProgress.count}/{todayProgress.targetCount}
            </span>
          ) : (
            <Plus
              className="relative h-5 w-5"
              style={{ color: displayColor }}
              strokeWidth={2.5}
            />
          )}
        </button>
      </div>

      {/* Row 2: Schedule/frequency badge + streak + status */}
      <div className="mt-2 mb-3 flex flex-wrap items-center gap-2 pl-9">
        <HabitFrequencyBadge habit={habit} />

        {habit.streak > 0 && (
          <span
            className="font-data inline-flex items-center gap-1 text-xs font-medium opacity-75"
          >
            <Flame
              aria-hidden
              className="h-3.5 w-3.5"
              style={{ color: displayColor }}
            />
            {habit.streak}d streak
          </span>
        )}

        {!isTracking && (
          <span className="inline-flex items-center gap-1 text-xs opacity-65">
            <PauseCircle aria-hidden className="h-3.5 w-3.5" />
            Paused
          </span>
        )}

        {isTracking && statusText && (
          <span className="text-xs opacity-60">{statusText}</span>
        )}
      </div>

      {/* Contribution grid (tap to open per-habit calendar sheet) */}
      <button
        type="button"
        onClick={() => onOpen(habit)}
        aria-label={`Open calendar for ${habit.name}`}
        className="w-full rounded-lg text-left"
      >
        <div
          className={cn(
            "grid w-full",
            denseGrid ? "gap-px sm:gap-[2px]" : "gap-1",
          )}
          style={{
            gridTemplateRows: "repeat(7, minmax(0, auto))",
            gridAutoFlow: "column",
            gridAutoColumns: "minmax(0, 1fr)",
          }}
        >
          {weeks.map((week) =>
            week.map((date) => {
              const progress = progressByDate.get(date)!;
              const isToday = date === todayKey;
              const isSkipped = progress.skipped && progress.scheduled;
              const showProgress = isTracking
                ? progress.due
                : progress.ratio > 0;

              return (
                <div
                  key={date}
                  aria-hidden
                  className={cn(
                    "aspect-square w-full min-w-0",
                    denseGrid ? "rounded-[2px]" : "rounded-md",
                  )}
                  style={{
                    background: isSkipped
                      ? getSkippedCellBackground(displayColor)
                      : getCellBackground(
                          displayColor,
                          progress.ratio,
                          showProgress,
                        ),
                    ...(progress.manuallyAdded &&
                    !progress.scheduled &&
                    isTracking
                      ? { outline: getManualCellOutline(displayColor) }
                      : {}),
                    ...(isToday &&
                    isTracking &&
                    progress.due &&
                    !progress.completed
                      ? { boxShadow: `0 0 0 1px ${displayColor}` }
                      : {}),
                  }}
                />
              );
            }),
          )}
        </div>
      </button>
    </article>
  );
}
