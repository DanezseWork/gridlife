"use client";

import { createElement, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface CollapsibleIconPickerProps {
  label?: string;
  iconIds: readonly string[];
  selectedIcon: string;
  onSelect: (iconId: string) => void;
  getIconComponent: (iconId: string) => LucideIcon;
  accentColor: string;
  columns?: 5 | 6 | 7;
  resetKey?: string | boolean;
}

export function CollapsibleIconPicker({
  label = "Icon",
  iconIds,
  selectedIcon,
  onSelect,
  getIconComponent,
  accentColor,
  columns = 7,
  resetKey,
}: CollapsibleIconPickerProps) {
  const [expandState, setExpandState] = useState<{
    open: boolean;
    key?: string | boolean;
  }>({ open: false, key: resetKey });
  const expanded = expandState.key === resetKey ? expandState.open : false;

  const gridCols =
    columns === 5 ? "grid-cols-5" : columns === 6 ? "grid-cols-6" : "grid-cols-7";

  function setExpanded(next: boolean) {
    setExpandState({ open: next, key: resetKey });
  }

  function handleSelect(iconId: string) {
    onSelect(iconId);
    setExpanded(false);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>{label}</Label>
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs opacity-60 transition-opacity hover:opacity-100"
        >
          {expanded ? "Hide icons" : `Browse ${iconIds.length} icons`}
          <ChevronDown
            className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")}
          />
        </button>
      </div>

      {!expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors"
          style={{
            background: "var(--color-surface-subtle)",
            border: "1px solid var(--color-border)",
          }}
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              background: `color-mix(in srgb, ${accentColor} 16%, transparent)`,
            }}
          >
            {createElement(getIconComponent(selectedIcon), {
              className: "h-5 w-5",
              style: { color: accentColor },
            })}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium capitalize">{selectedIcon.replace(/-/g, " ")}</p>
            <p className="text-xs opacity-50">Tap to choose a different icon</p>
          </div>
        </button>
      ) : (
        <div className={cn("grid gap-2", gridCols)}>
          {iconIds.map((iconId) => {
            const selected = selectedIcon === iconId;
            return (
              <button
                key={iconId}
                type="button"
                aria-label={`Select ${iconId} icon`}
                onClick={() => handleSelect(iconId)}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-xl transition-colors",
                  selected && "ring-2",
                )}
                style={{
                  background: selected
                    ? `color-mix(in srgb, ${accentColor} 18%, transparent)`
                    : "var(--color-surface-subtle)",
                  color: selected ? accentColor : "var(--color-inverse)",
                  ...(selected ? { boxShadow: `0 0 0 2px ${accentColor}` } : {}),
                }}
              >
                {createElement(getIconComponent(iconId), {
                  className: "h-4 w-4",
                })}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
