"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import type { FinanceSummary } from "@/lib/api";
import { getReadableItemColor } from "@/lib/color-utils";
import { formatMoney, resolveCurrency } from "@/lib/currencies";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/store/theme";

interface CashFlowCardProps {
  summary: FinanceSummary | null;
}

export function CashFlowCard({ summary }: CashFlowCardProps) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const mode = useThemeStore((state) => state.mode);

  if (!summary) return null;

  const baseCurrency = resolveCurrency(summary.currency);
  const leftAmount = summary.netThisMonth;
  const paceNet = summary.perMonth.net;
  const paceSign = paceNet >= 0 ? "+" : "−";

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-60 sm:text-base">
          Cash flow
        </h2>
        <span className="font-data text-xs opacity-45">{summary.month}</span>
      </div>

      <HoloCard className="space-y-3.5">
        <div className="space-y-2">
          <p className="text-xs font-medium opacity-55">This month</p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-relaxed sm:gap-x-2 sm:text-base">
            <button
              type="button"
              onClick={() => setSourcesOpen((open) => !open)}
              aria-expanded={sourcesOpen}
              className="inline-flex min-h-11 items-center gap-1 rounded-xl border px-3 py-1.5 text-left transition-colors hover:bg-[var(--color-surface-subtle)]"
              style={{ borderColor: "var(--color-border)" }}
            >
              <span className="opacity-70">In</span>
              <span
                className="font-data font-semibold tabular-nums"
                style={{ color: "var(--color-income)" }}
              >
                {formatMoney(summary.received.total, baseCurrency)}
              </span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 opacity-60 transition-transform",
                  sourcesOpen && "rotate-180",
                )}
              />
            </button>

            <span className="hidden opacity-35 sm:inline" aria-hidden>
              ·
            </span>

            <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
              <span className="opacity-70">Out</span>
              <span
                className="font-data font-semibold tabular-nums"
                style={{ color: "var(--color-expense)" }}
              >
                {formatMoney(summary.spent.total, baseCurrency)}
              </span>
              <span className="font-data text-xs tabular-nums opacity-55">
                ({formatMoney(summary.spent.planned, baseCurrency)} planned /{" "}
                {formatMoney(summary.spent.everyday, baseCurrency)} everyday)
              </span>
            </span>

            <span className="hidden opacity-35 sm:inline" aria-hidden>
              ·
            </span>

            <span className="inline-flex items-baseline gap-1.5">
              <span className="opacity-70">Left</span>
              <span
                className="font-data font-semibold tabular-nums"
                style={{
                  color:
                    leftAmount >= 0
                      ? "var(--color-income)"
                      : "var(--color-expense)",
                }}
              >
                {leftAmount < 0 ? "−" : ""}
                {formatMoney(Math.abs(leftAmount), baseCurrency)}
              </span>
            </span>
          </div>
        </div>

        {sourcesOpen && (
          <div
            className="space-y-2 rounded-xl p-3 text-xs sm:text-sm"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            {summary.received.bySource.length === 0 ? (
              <p className="opacity-60">No income received yet this month.</p>
            ) : (
              <ul className="space-y-1.5">
                {summary.received.bySource.map((source) => (
                  <li
                    key={source.slug}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          background: getReadableItemColor(source.color, mode),
                        }}
                      />
                      <span className="truncate">{source.name}</span>
                    </span>
                    <span
                      className="font-data shrink-0 font-medium tabular-nums"
                      style={{ color: "var(--color-income)" }}
                    >
                      +{formatMoney(source.amount, baseCurrency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {summary.expected.total > 0 && (
              <div className="flex items-center justify-between gap-3 border-t border-[var(--color-border)] pt-2 opacity-75">
                <span>Still expected this month</span>
                <span className="font-data tabular-nums">
                  +{formatMoney(summary.expected.total, baseCurrency)}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="border-t border-[var(--color-border)] pt-3 text-xs leading-relaxed sm:text-sm">
          <span className="opacity-65">At this pace: </span>
          <span
            className="font-data font-semibold tabular-nums"
            style={{
              color:
                paceNet >= 0 ? "var(--color-income)" : "var(--color-expense)",
            }}
          >
            {paceSign}
            {formatMoney(Math.abs(paceNet), baseCurrency)} per month
          </span>
          <span className="opacity-45"> · </span>
          <span className="font-data font-medium tabular-nums">
            {formatMoney(summary.projected.m6, baseCurrency)}
          </span>
          <span className="opacity-65"> in 6 months</span>
          <span className="opacity-45"> · </span>
          <span className="font-data font-medium tabular-nums">
            {formatMoney(summary.projected.m12, baseCurrency)}
          </span>
          <span className="opacity-65"> in 12 months</span>
        </div>

        {summary.otherCurrencies.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--color-border)] pt-2.5 text-xs opacity-60">
            {summary.otherCurrencies.map((other) => {
              const cur = resolveCurrency(other.currency);
              return (
                <span key={other.currency} className="font-data tabular-nums">
                  {cur}: In {formatMoney(other.received.total, cur)} · Out{" "}
                  {formatMoney(other.spent.total, cur)}
                </span>
              );
            })}
          </div>
        )}
      </HoloCard>
    </section>
  );
}
