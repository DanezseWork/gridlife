"use client";

import type { Habit } from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import {
  getHabitFrequencyLabel,
  getHabitFrequencyShortLabel,
  scheduleDaysFromHabit,
} from "@/lib/habit-schedule";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

interface HabitFrequencyBadgeProps {
  habit: Habit;
  className?: string;
  variant?: "short" | "full";
}

export function HabitFrequencyBadge({
  habit,
  className,
  variant = "short",
}: HabitFrequencyBadgeProps) {
  const mode = useThemeStore((state) => state.mode);
  const displayColor = getReadableItemColor(habit.color, mode);
  const scheduleDays = scheduleDaysFromHabit(habit.scheduleDays);
  const label =
    variant === "full"
      ? habit.scheduleSummary
      : habit.frequency === "daily"
        ? getHabitFrequencyLabel(habit.frequency)
        : getHabitFrequencyShortLabel(habit.frequency, scheduleDays);

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide sm:text-xs",
        className,
      )}
      style={{
        background: `color-mix(in srgb, ${displayColor} 14%, transparent)`,
        color: displayColor,
        border: `1px solid color-mix(in srgb, ${displayColor} 32%, transparent)`,
      }}
      title={habit.scheduleSummary}
    >
      <span className="truncate">{label}</span>
    </span>
  );
}
