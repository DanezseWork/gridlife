"use client";

import { useEffect, useMemo, useState } from "react";
import { HoloCard } from "@/components/holo-card";
import { CurrencyPicker } from "@/components/currency-picker";
import type { FinanceSummary, Wallet } from "@/lib/api";
import {
  DEFAULT_CURRENCY,
  formatMoney,
  resolveCurrency,
  totalsByCurrency,
  type CurrencyCode,
} from "@/lib/currencies";
import {
  combineTotalsInCurrency,
  convertAmountToBase,
  fetchExchangeRates,
  formatExchangeRate,
  formatRateUpdatedAt,
  type ExchangeRates,
} from "@/lib/exchange-rates";
import { cn } from "@/lib/utils";

type NetworkView = "split" | "combined";

interface NetworkTotalsProps {
  wallets: Wallet[];
  summary?: FinanceSummary | null;
}

function formatMonthDelta(amount: number, currency: CurrencyCode): string {
  const sign = amount >= 0 ? "+" : "−";
  return `${sign}${formatMoney(Math.abs(amount), currency)} this month`;
}

export function NetworkTotals({ wallets, summary }: NetworkTotalsProps) {
  const totals = useMemo(() => totalsByCurrency(wallets), [wallets]);
  const presentCurrencies = useMemo(
    () => totals.map(({ currency }) => currency),
    [totals],
  );
  const [view, setView] = useState<NetworkView>("split");
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(
    () => presentCurrencies[0] ?? DEFAULT_CURRENCY,
  );
  const targetCurrency: CurrencyCode = presentCurrencies.includes(
    selectedCurrency,
  )
    ? selectedCurrency
    : (presentCurrencies[0] ?? DEFAULT_CURRENCY);

  const [rateState, setRateState] = useState<{
    currency: CurrencyCode | null;
    rates: ExchangeRates | null;
    error: string | null;
  }>({
    currency: null,
    rates: null,
    error: null,
  });

  const canCombine = totals.length > 1;
  const activeRateMatch = rateState.currency === targetCurrency;
  const rates = activeRateMatch ? rateState.rates : null;
  const ratesError = activeRateMatch ? rateState.error : null;
  const ratesLoading = view === "combined" && canCombine && !activeRateMatch;

  useEffect(() => {
    if (view !== "combined" || !canCombine) return;

    let cancelled = false;

    fetchExchangeRates(targetCurrency)
      .then((nextRates) => {
        if (!cancelled) {
          setRateState({
            currency: targetCurrency,
            rates: nextRates,
            error: null,
          });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setRateState({
            currency: targetCurrency,
            rates: null,
            error:
              error instanceof Error
                ? error.message
                : "Could not load exchange rates",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [view, targetCurrency, canCombine]);

  const monthNetByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, number>();
    if (!summary) return map;
    map.set(resolveCurrency(summary.currency), summary.netThisMonth);
    for (const other of summary.otherCurrencies) {
      map.set(resolveCurrency(other.currency), other.netThisMonth);
    }
    return map;
  }, [summary]);

  const combinedTotal = useMemo(() => {
    if (!rates || totals.length === 0) return null;
    try {
      return combineTotalsInCurrency(totals, targetCurrency, rates.rates);
    } catch {
      return null;
    }
  }, [rates, totals, targetCurrency]);

  const combinedMonthNet = useMemo(() => {
    if (!rates || monthNetByCurrency.size === 0) return null;
    try {
      let sum = 0;
      for (const [currency, delta] of monthNetByCurrency) {
        sum += convertAmountToBase(delta, currency, targetCurrency, rates.rates);
      }
      return Math.round(sum * 100) / 100;
    } catch {
      return null;
    }
  }, [rates, monthNetByCurrency, targetCurrency]);

  const breakdown = useMemo(() => {
    if (!rates || view !== "combined") return [];

    return totals.map(({ currency, total }) => {
      try {
        return {
          currency,
          original: total,
          converted: convertAmountToBase(
            total,
            currency,
            targetCurrency,
            rates.rates,
          ),
          rateLabel:
            currency === targetCurrency
              ? null
              : formatExchangeRate(currency, targetCurrency, rates.rates),
        };
      } catch {
        return {
          currency,
          original: total,
          converted: null,
          rateLabel: null,
        };
      }
    });
  }, [rates, totals, targetCurrency, view]);

  if (totals.length === 0) return null;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium opacity-65 sm:text-base">
          Net worth
        </h2>
        {canCombine && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { value: "split", label: "By currency" },
                { value: "combined", label: "Combined" },
              ] as const
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => setView(value)}
                className={cn(
                  "min-h-11 rounded-xl border px-3 py-1.5 text-xs transition-colors sm:text-sm",
                  view === value
                    ? "chip-active"
                    : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <HoloCard>
        {view === "split" || !canCombine ? (
          <div className="divide-y divide-[var(--color-border)]">
            {totals.map(({ currency, total }) => {
              const monthDelta = monthNetByCurrency.get(currency);
              return (
                <div
                  key={currency}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0 sm:py-3.5"
                >
                  <div>
                    <span className="text-sm font-medium opacity-70 sm:text-base">
                      {currency}
                    </span>
                    {monthDelta !== undefined && (
                      <p
                        className="font-data mt-0.5 text-xs font-medium tabular-nums"
                        style={{
                          color:
                            monthDelta >= 0
                              ? "var(--color-income)"
                              : "var(--color-expense)",
                        }}
                      >
                        {formatMonthDelta(monthDelta, currency)}
                      </p>
                    )}
                  </div>
                  <span className="font-data text-xl font-bold tabular-nums sm:text-2xl">
                    {formatMoney(total, currency)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-2">
                <p className="text-xs opacity-65 sm:text-sm">Display total in</p>
                <CurrencyPicker
                  value={targetCurrency}
                  onChange={setSelectedCurrency}
                  currencies={presentCurrencies}
                  disabled={ratesLoading}
                  className="min-h-11 w-full sm:w-auto"
                />
              </div>
              <div className="text-right">
                {ratesLoading ? (
                  <p className="text-sm opacity-60">Loading rates…</p>
                ) : combinedTotal != null ? (
                  <>
                    <p className="font-data text-2xl font-bold tabular-nums sm:text-3xl">
                      {formatMoney(combinedTotal, targetCurrency)}
                    </p>
                    {combinedMonthNet !== null && (
                      <p
                        className="font-data mt-0.5 text-xs font-medium tabular-nums"
                        style={{
                          color:
                            combinedMonthNet >= 0
                              ? "var(--color-income)"
                              : "var(--color-expense)",
                        }}
                      >
                        {formatMonthDelta(combinedMonthNet, targetCurrency)}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-[var(--color-expense)]">
                    {ratesError ?? "Could not calculate combined total"}
                  </p>
                )}
              </div>
            </div>

            {rates && combinedTotal != null && (
              <p className="text-xs opacity-55 sm:text-sm">
                Exchange rates as of {formatRateUpdatedAt(rates.updatedAt)}
              </p>
            )}

            {ratesError && (
              <p className="text-xs text-[var(--color-expense)] sm:text-sm">
                {ratesError}
              </p>
            )}

            {breakdown.length > 0 && combinedTotal != null && (
              <div className="space-y-2 border-t border-[var(--color-border)] pt-4">
                {breakdown.map(({ currency, original, converted, rateLabel }) => (
                  <div
                    key={currency}
                    className="flex items-start justify-between gap-4 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <span className="opacity-65">{currency}</span>
                      {rateLabel && (
                        <p className="mt-0.5 font-data text-[11px] tabular-nums opacity-50 sm:text-xs">
                          {rateLabel}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <span className="font-data tabular-nums opacity-85">
                        {formatMoney(original, currency)}
                      </span>
                      {converted != null && currency !== targetCurrency && (
                        <span className="ml-2 font-data tabular-nums opacity-55">
                          → {formatMoney(converted, targetCurrency)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </HoloCard>
    </section>
  );
}
