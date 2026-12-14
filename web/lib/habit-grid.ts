import { useEffect, useState } from "react";

export const HABIT_GRID_WEEKS_MOBILE = 12;
export const HABIT_GRID_WEEKS_YEAR = 52;
export const HABIT_GRID_WEEKS_DEFAULT = HABIT_GRID_WEEKS_MOBILE;

export function getHabitGridWeekCount(width: number): number {
  if (width >= 768) {
    return HABIT_GRID_WEEKS_YEAR;
  }
  return HABIT_GRID_WEEKS_MOBILE;
}

export function useHabitGridWeekCount(): {
  weekCount: number;
  isDesktop: boolean;
} {
  const [state, setState] = useState({
    weekCount: HABIT_GRID_WEEKS_DEFAULT,
    isDesktop: false,
  });

  useEffect(() => {
    const sync = () => {
      const width = window.innerWidth;
      setState({
        weekCount: getHabitGridWeekCount(width),
        isDesktop: width >= 768,
      });
    };

    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  return state;
}
