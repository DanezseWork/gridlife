import type { PlannedFrequency, PlannedKind } from "@/lib/api";

const WEEKDAY_LABELS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function ordinal(day: number): string {
  if (day >= 11 && day <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

function joinNatural(parts: string[]): string {
  if (parts.length === 0) return "—";
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/**
 * Formats a planned rule's schedule in concise natural words
 * (e.g. "15th and last day", "Every Mon, Wed", "One-time").
 */
export function formatPlannedScheduleWords(
  kind: PlannedKind,
  frequency: PlannedFrequency | null,
  scheduleDays: Record<string, unknown> | null,
  fallbackSummary?: string,
): string {
  if (kind === "scheduled") {
    return "One-time";
  }

  if (!frequency || !scheduleDays) {
    return fallbackSummary || "Recurring";
  }

  if (frequency === "weekly" && Array.isArray(scheduleDays.weekly)) {
    const days = (scheduleDays.weekly as number[])
      .slice()
      .sort((a, b) => a - b);
    if (days.length === 7) return "Every day";
    if (days.length === 0) return "Weekly";
    return `Every ${days.map((d) => WEEKDAY_LABELS[d] ?? String(d)).join(", ")}`;
  }

  if (frequency === "monthly" && Array.isArray(scheduleDays.monthly)) {
    const days = (scheduleDays.monthly as number[])
      .slice()
      .sort((a, b) => a - b);
    if (days.length === 0) return "Monthly";
    const labels = days.map((d) => (d >= 31 ? "last day" : ordinal(d)));
    if (labels.length === 1) {
      return `${labels[0]} of each month`;
    }
    return joinNatural(labels);
  }

  if (frequency === "yearly" && Array.isArray(scheduleDays.yearly)) {
    const entries = scheduleDays.yearly as Array<{ month: number; day: number }>;
    if (entries.length === 0) return "Yearly";
    const labels = entries.map(
      (e) => `${MONTH_LABELS[e.month - 1] ?? e.month} ${e.day}`,
    );
    return `Every ${labels.join(", ")}`;
  }

  return fallbackSummary || "Recurring";
}
