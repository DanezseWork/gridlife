"use client";

import { useEffect, useMemo, useState } from "react";
import { HoloCard } from "@/components/holo-card";
import { ToggleSwitch } from "@/components/toggle-switch";
import {
  api,
  type NetworkProjectionAssumptions,
  type NetworkProjectionPoint,
  type ProjectionUnit,
  type Transaction,
  type Wallet,
} from "@/lib/api";
import {
  formatMoney,
  resolveCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import { parseDateKey } from "@/lib/dates";
import {
  computeNetworkHistory,
  getCurrencyLineColor,
} from "@/lib/network-history";
import { cn } from "@/lib/utils";

type TimelineRange = "month" | "year" | "5y";

const TIMELINE_RANGES: Array<{ value: TimelineRange; label: string }> = [
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "5y", label: "5Y" },
];

const CHART_WIDTH = 640;
const CHART_HEIGHT = 196;
const CHART_PADDING = { top: 18, right: 14, bottom: 28, left: 14 };

interface BalanceTimelineChartProps {
  wallets: Wallet[];
  transactions: Transaction[];
  refreshKey?: number | string;
}

interface TimelineSeriesPoint {
  date: string;
  ts: number;
  totals: Record<string, number>;
}

function dateTimestamp(dateKey: string): number {
  return parseDateKey(dateKey).getTime();
}

function formatAxisLabel(dateKey: string, range: TimelineRange): string {
  const date = parseDateKey(dateKey);
  if (range === "month") {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }
  if (range === "year") {
    return date.toLocaleDateString(undefined, { month: "short" });
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    year: "2-digit",
  });
}

function buildXyPath(
  points: Array<{ x: number; y: number }>,
): string {
  if (points.length === 0) return "";
  return points
    .map(
      (p, idx) =>
        `${idx === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
    )
    .join(" ");
}

export function BalanceTimelineChart({
  wallets,
  transactions,
  refreshKey = 0,
}: BalanceTimelineChartProps) {
  const [range, setRange] = useState<TimelineRange>("month");
  const [includeEveryday, setIncludeEveryday] = useState(true);

  const projQuery = useMemo<{ unit: ProjectionUnit; count: number }>(() => {
    if (range === "month") return { unit: "month", count: 1 };
    if (range === "year") return { unit: "year", count: 1 };
    return { unit: "year", count: 5 };
  }, [range]);

  const requestKey = `${range}:${includeEveryday ? "everyday" : "planned"}:${refreshKey}:${wallets.map((w) => `${w.id}:${w.balance}:${w.currency}`).join(",")}`;
  const [projectionState, setProjectionState] = useState<{
    key: string | null;
    points: NetworkProjectionPoint[];
    assumptions: NetworkProjectionAssumptions | null;
  }>({ key: null, points: [], assumptions: null });

  useEffect(() => {
    if (wallets.length === 0) return;
    let cancelled = false;
    api
      .getNetworkProjection({
        unit: projQuery.unit,
        count: projQuery.count,
        includeEveryday,
      })
      .then((projection) => {
        if (!cancelled) {
          setProjectionState({
            key: requestKey,
            points: projection.points,
            assumptions: projection.assumptions,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProjectionState({
            key: requestKey,
            points: [],
            assumptions: null,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [wallets.length, projQuery, includeEveryday, requestKey]);

  const historyPoints = useMemo<TimelineSeriesPoint[]>(() => {
    const historyRange = range === "month" ? "month" : "year";
    const raw = computeNetworkHistory(wallets, transactions, historyRange);
    return raw.map((pt) => ({
      date: pt.date,
      ts: dateTimestamp(pt.date),
      totals: Object.fromEntries(
        Object.entries(pt.totals).map(([k, v]) => [k, v ?? 0]),
      ),
    }));
  }, [wallets, transactions, range]);

  const projectedPoints = useMemo<TimelineSeriesPoint[]>(() => {
    return projectionState.points.map((pt) => ({
      date: pt.date,
      ts: dateTimestamp(pt.date),
      totals: pt.totals,
    }));
  }, [projectionState.points]);

  const currencies = useMemo<CurrencyCode[]>(() => {
    const set = new Set<CurrencyCode>();
    for (const w of wallets) set.add(resolveCurrency(w.currency));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [wallets]);

  const { minTs, maxTs, todayTs } = useMemo(() => {
    const allTs = [
      ...historyPoints.map((p) => p.ts),
      ...projectedPoints.map((p) => p.ts),
    ];
    const todayVal =
      projectedPoints[0]?.ts ?? historyPoints.at(-1)?.ts ?? 0;
    if (allTs.length === 0) {
      return { minTs: 0, maxTs: 1, todayTs: 0 };
    }
    const min = Math.min(...allTs);
    const max = Math.max(...allTs);
    return {
      minTs: min,
      maxTs: max === min ? min + 1 : max,
      todayTs: todayVal,
    };
  }, [historyPoints, projectedPoints]);

  if (wallets.length === 0) return null;

  const innerWidth = CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right;
  const innerHeight = CHART_HEIGHT - CHART_PADDING.top - CHART_PADDING.bottom;
  const xForTs = (ts: number) =>
    CHART_PADDING.left + ((ts - minTs) / (maxTs - minTs)) * innerWidth;
  const todayX = xForTs(todayTs);

  const loadingProjection =
    projectionState.key !== requestKey && projectedPoints.length === 0;
  const currentTotals = historyPoints.at(-1)?.totals ?? {};
  const endTotals = projectedPoints.at(-1)?.totals ?? currentTotals;
  const assumptions = projectionState.assumptions;
  const assumptionsCurrency = resolveCurrency(assumptions?.currency);

  const startDate = historyPoints[0]?.date;
  const todayDate = projectedPoints[0]?.date ?? historyPoints.at(-1)?.date;
  const endDate = projectedPoints.at(-1)?.date;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-70 sm:text-base">
          If nothing changes
        </h2>

        <div className="flex flex-wrap gap-1.5">
          {TIMELINE_RANGES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setRange(value)}
              className={cn(
                "min-h-11 rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm",
                range === value
                  ? "chip-active"
                  : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <HoloCard className="space-y-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs opacity-70">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 bg-current" />
              Past
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-0.5 w-4 border-t-2 border-dashed border-current"
              />
              Projected
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs opacity-70">Everyday spend</span>
            <ToggleSwitch
              checked={includeEveryday}
              onCheckedChange={setIncludeEveryday}
              aria-label="Include everyday spending in projection"
            />
          </div>
        </div>

        {loadingProjection ? (
          <p className="py-10 text-center text-sm opacity-60">
            Loading timeline…
          </p>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              className="h-[196px] w-full min-w-[280px]"
              role="img"
              aria-label="Past and projected balance chart"
            >
              {[0.25, 0.5, 0.75].map((ratio) => {
                const y = CHART_PADDING.top + innerHeight * ratio;
                return (
                  <line
                    key={ratio}
                    x1={CHART_PADDING.left}
                    x2={CHART_WIDTH - CHART_PADDING.right}
                    y1={y}
                    y2={y}
                    stroke="var(--color-border)"
                    strokeDasharray="4 6"
                  />
                );
              })}

              {/* Today vertical divider */}
              <line
                x1={todayX}
                x2={todayX}
                y1={CHART_PADDING.top}
                y2={CHART_HEIGHT - CHART_PADDING.bottom}
                stroke="var(--color-border)"
                strokeWidth={1.5}
              />
              <text
                x={todayX}
                y={11}
                textAnchor="middle"
                className="fill-current text-[10px] font-medium opacity-55"
              >
                Today
              </text>

              {currencies.map((currency) => {
                const pastVals = historyPoints.map(
                  (p) => p.totals[currency] ?? 0,
                );
                const futureVals = projectedPoints.map(
                  (p) => p.totals[currency] ?? 0,
                );
                const allVals = [...pastVals, ...futureVals];
                if (allVals.length === 0) return null;

                const min = Math.min(...allVals);
                const max = Math.max(...allVals);
                const paddedMin = min === max ? min - 1 : min;
                const paddedMax = min === max ? max + 1 : max;
                const span = paddedMax - paddedMin || 1;
                const yForVal = (val: number) =>
                  CHART_PADDING.top +
                  innerHeight -
                  ((val - paddedMin) / span) * innerHeight;

                const pastCoords = historyPoints.map((p) => ({
                  x: xForTs(p.ts),
                  y: yForVal(p.totals[currency] ?? 0),
                }));
                const futureCoords = projectedPoints.map((p) => ({
                  x: xForTs(p.ts),
                  y: yForVal(p.totals[currency] ?? 0),
                }));

                const color = getCurrencyLineColor(currency);
                const endCoord = futureCoords.at(-1) ?? pastCoords.at(-1);

                return (
                  <g key={currency}>
                    {pastCoords.length > 0 && (
                      <path
                        d={buildXyPath(pastCoords)}
                        fill="none"
                        stroke={color}
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {futureCoords.length > 0 && (
                      <path
                        d={buildXyPath(futureCoords)}
                        fill="none"
                        stroke={color}
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray="6 4"
                      />
                    )}
                    {endCoord && (
                      <circle cx={endCoord.x} cy={endCoord.y} r={4} fill={color} />
                    )}
                  </g>
                );
              })}

              {startDate && (
                <text
                  x={CHART_PADDING.left}
                  y={CHART_HEIGHT - 8}
                  textAnchor="start"
                  className="fill-current text-[10px] opacity-55"
                >
                  {formatAxisLabel(startDate, range)}
                </text>
              )}
              {todayDate && (
                <text
                  x={todayX}
                  y={CHART_HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-current text-[10px] opacity-55"
                >
                  {formatAxisLabel(todayDate, range)}
                </text>
              )}
              {endDate && endDate !== todayDate && (
                <text
                  x={CHART_WIDTH - CHART_PADDING.right}
                  y={CHART_HEIGHT - 8}
                  textAnchor="end"
                  className="fill-current text-[10px] opacity-55"
                >
                  {formatAxisLabel(endDate, range)}
                </text>
              )}
            </svg>
          </div>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {currencies.map((currency) => (
            <div
              key={currency}
              className="flex items-center gap-2 text-xs sm:text-sm"
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: getCurrencyLineColor(currency) }}
              />
              <span className="opacity-65">{currency}</span>
              <span className="font-data font-medium tabular-nums">
                {formatMoney(currentTotals[currency] ?? 0, currency)}
                {projectedPoints.length > 0 &&
                  ` → ${formatMoney(endTotals[currency] ?? 0, currency)}`}
              </span>
            </div>
          ))}
        </div>

        {assumptions && (
          <p className="border-t border-[var(--color-border)] pt-3 font-data text-xs leading-relaxed tabular-nums opacity-75 sm:text-sm">
            {formatMoney(assumptions.incomePerMonth, assumptionsCurrency)} in −{" "}
            {formatMoney(assumptions.billsPerMonth, assumptionsCurrency)} bills −{" "}
            {formatMoney(assumptions.everydayPerMonth, assumptionsCurrency)}{" "}
            everyday ={" "}
            <span
              className="font-semibold"
              style={{
                color:
                  assumptions.netPerMonth >= 0
                    ? "var(--color-income)"
                    : "var(--color-expense)",
              }}
            >
              {assumptions.netPerMonth >= 0 ? "+" : "−"}
              {formatMoney(
                Math.abs(assumptions.netPerMonth),
                assumptionsCurrency,
              )}
              /month
            </span>
          </p>
        )}
      </HoloCard>
    </section>
  );
}
