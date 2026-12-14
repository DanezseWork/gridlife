"use client";

import type { ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  compact?: boolean;
  className?: string;
}

/**
 * Shared empty state explaining what to do next, with a primary action button.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "rounded-2xl text-center",
        compact
          ? "border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5"
          : "app-card px-5 py-8",
        className,
      )}
    >
      {Icon && (
        <div
          className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl"
          style={{ background: "var(--color-surface-subtle)" }}
        >
          <Icon className="h-5 w-5 opacity-70" />
        </div>
      )}
      <p className="text-sm font-medium sm:text-base">{title}</p>
      {description && (
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed opacity-65 sm:text-sm">
          {description}
        </p>
      )}
      {(actionLabel || secondaryActionLabel) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {actionLabel && onAction && (
            <Button
              type="button"
              variant="accent"
              onClick={onAction}
              className="min-h-11 rounded-xl px-4 text-xs sm:text-sm"
            >
              {actionLabel}
            </Button>
          )}
          {secondaryActionLabel && onSecondaryAction && (
            <Button
              type="button"
              variant="outline"
              onClick={onSecondaryAction}
              className="min-h-11 rounded-xl px-4 text-xs sm:text-sm"
            >
              {secondaryActionLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
