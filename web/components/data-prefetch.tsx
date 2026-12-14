"use client";

import { useEffect } from "react";
import { monthKey } from "@/components/task-calendar";
import { api } from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import { getTodayKey } from "@/lib/dates";
import { useThemeStore } from "@/store/theme";

/**
 * Warms the response cache for every tab shortly after the app opens, so the
 * first switch to Tasks, Habits or Finance renders from cache instead of
 * waiting on the network. Failures are ignored: each page fetches on its own.
 */
export function DataPrefetch() {
  const applyFromBaseColor = useThemeStore((state) => state.applyFromBaseColor);

  useEffect(() => {
    if (!isAuthenticated()) return;
    const ignore = () => undefined;
    api
      .getMe()
      .then((me) => {
        if (me.settings) {
          applyFromBaseColor(me.settings.baseColor);
        }
      })
      .catch(ignore);

    const timer = window.setTimeout(() => {
      const todayKey = getTodayKey();
      api.getCategories().catch(ignore);
      api.getAreas().catch(ignore);
      api.getCheckinFields().catch(ignore);
      api.getTasks(todayKey).catch(ignore);
      api.getOverdueTasks().catch(ignore);
      api.getCheckin(todayKey).catch(ignore);
      api.getTaskCalendar(monthKey(new Date())).catch(ignore);
      api.getHabits().catch(ignore);
      api.getWallets().catch(ignore);
      api.getBudgets().catch(ignore);
      api.getTransactions().catch(ignore);
      api.getPlannedTransactions().catch(ignore);
      api.getPlannedQueue().catch(ignore);
      api.getFinanceSummary(todayKey.slice(0, 7)).catch(ignore);
      api.getStudyOverview().catch(ignore);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [applyFromBaseColor]);

  return null;
}
