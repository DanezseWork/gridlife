"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ListRowProps {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
  showChevron?: boolean;
}

/**
 * Shared mobile-first list row: optional leading icon/control, title + one
 * secondary line, and a right-aligned value or action.
 */
export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  className,
  disabled = false,
  ariaLabel,
  showChevron = false,
}: ListRowProps) {
  const content = (
    <>
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium leading-snug break-words">
          {title}
        </div>
        {subtitle && (
          <div className="mt-0.5 text-xs leading-snug opacity-65">
            {subtitle}
          </div>
        )}
      </div>
      {(trailing || showChevron) && (
        <div className="flex shrink-0 items-center gap-2">
          {trailing}
          {showChevron && (
            <ChevronRight
              aria-hidden
              className="h-4 w-4 shrink-0 opacity-45"
            />
          )}
        </div>
      )}
    </>
  );

  const sharedClass = cn(
    "flex min-h-11 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors",
    onClick &&
      !disabled &&
      "cursor-pointer hover:bg-[var(--color-surface-subtle)] active:bg-[var(--color-accent-surface)]",
    disabled && "opacity-50",
    className,
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel}
        className={sharedClass}
      >
        {content}
      </button>
    );
  }

  return <div className={sharedClass}>{content}</div>;
}
