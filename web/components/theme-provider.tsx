"use client";

import { useEffect } from "react";
import { applyThemeMode } from "@/lib/theme-css";
import { useThemeStore } from "@/store/theme";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const mode = useThemeStore((state) => state.mode);

  useEffect(() => {
    applyThemeMode(document.documentElement, mode);
  }, [mode]);

  return <>{children}</>;
}
