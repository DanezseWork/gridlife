"use client";

import {
  apiPaths,
  peekCached,
  type Area,
  type TaskKind,
  type TaskStatus,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface TaskMetaChipsProps {
  kind?: TaskKind;
  area?: string | null;
  areas?: Area[];
  status?: TaskStatus;
  className?: string;
}

const KIND_LABELS: Record<Exclude<TaskKind, "task">, string> = {
  decision: "Decision",
  waiting: "Waiting",
};

function formatAreaSlugFallback(slug: string): string {
  const words = slug.replace(/_/g, " ").trim();
  if (!words) return slug;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function TaskMetaChips({
  kind,
  area,
  areas,
  status,
  className,
}: TaskMetaChipsProps) {
  const showDoing = status === "doing";
  const showKind = kind && kind !== "task";
  const showArea = Boolean(area);

  if (!showDoing && !showKind && !showArea) {
    return null;
  }

  const areaPool =
    areas ??
    peekCached<Area[]>(apiPaths.allAreas) ??
    peekCached<Area[]>(apiPaths.areas) ??
    [];
  const matchedArea = area ? areaPool.find((a) => a.slug === area) : undefined;
  const areaLabel = area
    ? (matchedArea?.name ?? formatAreaSlugFallback(area))
    : null;

  return (
    <span
      className={cn("inline-flex flex-wrap items-center gap-1.5", className)}
    >
      {showDoing && (
        <span
          className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase sm:text-[11px]"
          style={{
            background: "var(--color-accent-surface)",
            color: "var(--color-inverse)",
            border:
              "1px solid color-mix(in srgb, var(--color-inverse) 24%, transparent)",
          }}
        >
          Doing
        </span>
      )}
      {showKind && (
        <span
          className="rounded-md px-1.5 py-0.5 text-[10px] font-medium sm:text-[11px]"
          style={{
            background: "var(--color-surface-subtle)",
            border: "1px solid var(--color-border)",
          }}
        >
          {KIND_LABELS[kind]}
        </span>
      )}
      {areaLabel && (
        <span
          className="rounded-md px-1.5 py-0.5 text-[10px] opacity-75 sm:text-[11px]"
          style={{
            background: "var(--color-surface-subtle)",
            border: "1px solid var(--color-border)",
          }}
        >
          {areaLabel}
        </span>
      )}
    </span>
  );
}
