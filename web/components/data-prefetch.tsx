"use client";

import { useEffect } from "react";
import { monthKey } from "@/components/task-calendar";
import { api } from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import { getTodayKey } from "@/lib/dates";

/**
 * Warms the response cache for every tab shortly after the app opens, so the
 * first switch to Tasks, Habits or Finance renders from cache instead of
 * waiting on the network. Failures are ignored: each page fetches on its own.
 */
export function DataPrefetch() {
  useEffect(() => {
    if (!isAuthenticated()) return;
    const timer = window.setTimeout(() => {
      const ignore = () => undefined;
      api.getTasks(getTodayKey()).catch(ignore);
      api.getTaskCalendar(monthKey(new Date())).catch(ignore);
      api.getHabits().catch(ignore);
      api.getWallets().catch(ignore);
      api.getTransactions().catch(ignore);
      api.getPlannedQueue().catch(ignore);
    }, 800);
    return () => window.clearTimeout(timer);
  }, []);

  return null;
}
