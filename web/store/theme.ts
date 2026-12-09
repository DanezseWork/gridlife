import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  applyThemeMode,
  modeFromBaseColor,
  type ThemeMode,
} from "@/lib/theme-css";

interface ThemeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  applyFromBaseColor: (baseColor?: string | null) => void;
}

export type { ThemeMode } from "@/lib/theme-css";
export { modeFromBaseColor, settingsColorsForMode } from "@/lib/theme-css";

function syncDocumentMode(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  applyThemeMode(document.documentElement, mode);
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: "dark",
      setMode: (mode) => {
        syncDocumentMode(mode);
        set({ mode });
      },
      toggleMode: () => {
        set((state) => {
          const nextMode: ThemeMode = state.mode === "dark" ? "light" : "dark";
          syncDocumentMode(nextMode);
          return { mode: nextMode };
        });
      },
      applyFromBaseColor: (baseColor) => {
        const mode = modeFromBaseColor(baseColor);
        syncDocumentMode(mode);
        set({ mode });
      },
    }),
    {
      name: "gridlife-theme",
      version: 1,
      migrate: (persistedState: unknown) => {
        const raw = persistedState as {
          mode?: ThemeMode;
          baseColor?: string;
        } | null;
        if (raw?.mode === "light" || raw?.mode === "dark") {
          return { mode: raw.mode };
        }
        return { mode: modeFromBaseColor(raw?.baseColor) };
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          syncDocumentMode(state.mode);
        }
      },
    },
  ),
);
