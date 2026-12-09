"use client";

import { Moon, Sun } from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { useThemeStore, type ThemeMode } from "@/store/theme";
import { cn } from "@/lib/utils";

interface ThemePickerProps {
  compact?: boolean;
  onChange?: (mode: ThemeMode) => void;
}

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  icon: typeof Moon;
}> = [
  { mode: "dark", label: "Dark", icon: Moon },
  { mode: "light", label: "Light", icon: Sun },
];

export function ThemePicker({ compact = false, onChange }: ThemePickerProps) {
  const { mode, setMode } = useThemeStore();

  function handleSelect(nextMode: ThemeMode) {
    if (mode === nextMode) return;
    setMode(nextMode);
    onChange?.(nextMode);
  }

  return (
    <HoloCard className={cn("space-y-3", compact && "space-y-2 p-3")}>
      <div>
        <h2 className={cn("font-medium", compact ? "text-xs" : "text-sm")}>
          Appearance
        </h2>
        {!compact && (
          <p className="mt-0.5 text-xs opacity-55">
            Choose between dark and light mode.
          </p>
        )}
      </div>

      <div
        className="grid grid-cols-2 gap-1.5 rounded-xl p-1"
        style={{
          background: "var(--color-surface-subtle)",
          border: "1px solid var(--color-border)",
        }}
      >
        {THEME_OPTIONS.map(({ mode: optionMode, label, icon: Icon }) => {
          const active = mode === optionMode;
          return (
            <button
              key={optionMode}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelect(optionMode)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-lg font-medium transition-all",
                compact ? "h-9 text-xs" : "h-11 text-sm",
                active
                  ? "btn-accent shadow-xs"
                  : "opacity-65 hover:opacity-100",
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </HoloCard>
  );
}
