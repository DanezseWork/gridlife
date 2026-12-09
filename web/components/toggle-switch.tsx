"use client";

import { getOnAccentColor } from "@/lib/color-utils";
import { cn } from "@/lib/utils";

interface ToggleSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  id?: string;
  className?: string;
  /** When set, used for the checked track background instead of the global accent color. */
  color?: string;
}

export function ToggleSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  label,
  id,
  className,
  color,
}: ToggleSwitchProps) {
  const thumbColor = !checked
    ? "#ffffff"
    : color
      ? getOnAccentColor(color)
      : "var(--color-on-accent)";

  return (
    <label
      htmlFor={id}
      className={cn(
        "inline-flex items-center gap-2",
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
        className,
      )}
    >
      {label && (
        <span className="text-xs font-medium opacity-60 sm:text-sm">{label}</span>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label ?? (checked ? "Tracking on" : "Tracking off")}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full transition-colors",
          !checked &&
            "bg-[color-mix(in_srgb,var(--color-inverse)_18%,transparent)]",
          !color && checked && "bg-[var(--color-accent)]",
        )}
        style={color && checked ? { background: color } : undefined}
      >
        <span
          aria-hidden
          className={cn(
            "absolute top-0.5 left-0.5 h-6 w-6 rounded-full shadow-sm transition-transform",
            checked && "translate-x-5",
          )}
          style={{ background: thumbColor }}
        />
      </button>
    </label>
  );
}
