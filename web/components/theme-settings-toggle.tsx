"use client";

import { Moon, Sun } from "lucide-react";
import { useThemeStore, type ThemeMode } from "@/store/theme";

interface ThemeSettingsToggleProps {
  onChange?: (mode: ThemeMode) => void;
}

export function ThemeSettingsToggle({ onChange }: ThemeSettingsToggleProps) {
  const { mode, setMode } = useThemeStore();
  const nextMode: ThemeMode = mode === "dark" ? "light" : "dark";

  function handleToggle() {
    setMode(nextMode);
    onChange?.(nextMode);
  }

  return (
    <div
      className="fixed z-50"
      style={{
        bottom: "calc(1rem + env(safe-area-inset-bottom, 0px))",
        right: "calc(1rem + env(safe-area-inset-right, 0px))",
      }}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-label={`Switch to ${nextMode} mode`}
        title={`Switch to ${nextMode} mode`}
        className="flex h-11 w-11 items-center justify-center rounded-full border transition-all hover:opacity-90 active:scale-95 sm:h-12 sm:w-12"
        style={{
          background: "var(--color-surface)",
          borderColor: "var(--color-border)",
          color: "var(--color-inverse)",
          boxShadow: "var(--shadow-card)",
        }}
      >
        {mode === "dark" ? (
          <Sun className="h-5 w-5" />
        ) : (
          <Moon className="h-5 w-5" />
        )}
      </button>
    </div>
  );
}
