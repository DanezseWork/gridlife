import { BadRequestException, Injectable } from '@nestjs/common';
import {
  formatDateKeyUtc,
  parseDateKey,
  todayDateKey,
} from '../common/date.utils';
import { PlannedTransactionsService } from '../planned-transactions/planned-transactions.service';
import { generateOccurrenceDates } from '../planned-transactions/schedule.utils';
import { PrismaService } from '../prisma.service';
import { WalletsService } from '../wallets/wallets.service';
import {
  computeMonthlyDiscretionary,
  normalizeRuleToMonthly,
  round2,
} from './finance.utils';

export interface FinanceSourceBreakdownItem {
  slug: string;
  name: string;
  color: string;
  icon: string;
  amount: number;
}

export interface FinanceOtherCurrencySummary {
  currency: string;
  balance: number;
  received: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  expected: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  spent: {
    planned: number;
    everyday: number;
    total: number;
  };
  netThisMonth: number;
  perMonth: {
    income: number;
    bills: number;
    net: number;
  };
}

export interface FinanceSummaryResponse {
  month: string;
  currency: string;
  balance: number;
  received: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  expected: {
    total: number;
    bySource: FinanceSourceBreakdownItem[];
  };
  spent: {
    planned: number;
    everyday: number;
    total: number;
  };
  netThisMonth: number;
  perMonth: {
    income: number;
    bills: number;
    discretionary: number;
    net: number;
    savingsRate: number | null;
  };
  projected: {
    m3: number;
    m6: number;
    m12: number;
  };
  otherCurrencies: FinanceOtherCurrencySummary[];
}

function monthBounds(month: string): { monthStart: string; monthEnd: string } {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr);
  const monthNum = Number(mStr);
  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  return {
    monthStart: `${month}-01`,
    monthEnd: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
}

function humanizeSlug(slug: string): string {
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plannedTransactionsService: PlannedTransactionsService,
    private readonly walletsService: WalletsService,
  ) {}

  async getSummary(
    userId: string,
    monthParam?: string,
  ): Promise<FinanceSummaryResponse> {
    await this.plannedTransactionsService.materializeDue(userId);

    const today = todayDateKey();
    const month = monthParam?.trim() || today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('Invalid month format (expected YYYY-MM)');
    }

    const { monthStart, monthEnd } = monthBounds(month);

    const [settings, wallets, categories, monthTransactions, activeRules] =
      await Promise.all([
        this.prisma.userSettings.findUnique({
          where: { userId },
          select: {
            currency: true,
            budgetPeriod: true,
            budgetTarget: true,
          },
        }),
        this.walletsService.findAll(userId),
        this.prisma.category.findMany({
          where: { userId },
          select: {
            slug: true,
            name: true,
            color: true,
            icon: true,
            countsTowardBudget: true,
          },
        }),
        this.prisma.transaction.findMany({
          where: {
            userId,
            isAdjustment: false,
            date: {
              gte: parseDateKey(monthStart),
              lte: parseDateKey(monthEnd),
            },
          },
          include: {
            fromWallet: { select: { currency: true } },
            toWallet: { select: { currency: true } },
            occurrence: { select: { id: true } },
          },
        }),
        this.prisma.plannedTransaction.findMany({
          where: { userId, active: true },
          include: {
            fromWallet: { select: { currency: true } },
            toWallet: { select: { currency: true } },
            occurrences: {
              select: {
                dueDate: true,
                transactionId: true,
                skippedAt: true,
              },
            },
          },
        }),
      ]);

    const baseCurrency = settings?.currency?.trim() || 'USD';
    const budgetPeriod = settings?.budgetPeriod?.trim() || 'monthly';
    const budgetTarget =
      settings?.budgetTarget != null ? Number(settings.budgetTarget) : null;

    let trailing90DaySpend = 0;
    if (budgetPeriod === 'none' || budgetTarget === null) {
      trailing90DaySpend =
        await this.plannedTransactionsService.computeTrailing90DayEverydaySpend(
          userId,
          baseCurrency,
          today,
        );
    }

    const discretionaryPerMonth = computeMonthlyDiscretionary({
      budgetPeriod,
      budgetTarget,
      trailing90DayBudgetableSpend: trailing90DaySpend,
    });

    const categoryMetaBySlug = new Map(categories.map((c) => [c.slug, c]));

    const buildSourceBreakdown = (
      amountsBySlug: Map<string, number>,
    ): FinanceSourceBreakdownItem[] => {
      return Array.from(amountsBySlug.entries())
        .map(([slug, rawAmount]) => {
          const meta = categoryMetaBySlug.get(slug);
          return {
            slug,
            name: meta?.name ?? humanizeSlug(slug),
            color: meta?.color ?? '#22c55e',
            icon: meta?.icon ?? 'wallet',
            amount: round2(rawAmount),
          };
        })
        .filter((item) => item.amount > 0)
        .sort(
          (left, right) =>
            right.amount - left.amount || left.slug.localeCompare(right.slug),
        );
    };

    const computeForCurrency = (currency: string) => {
      const balance = round2(
        wallets
          .filter((w) => w.currency === currency)
          .reduce((sum, w) => sum + Number(w.balance), 0),
      );

      const receivedBySlug = new Map<string, number>();
      let receivedRaw = 0;
      let spentPlannedRaw = 0;
      let spentEverydayRaw = 0;

      for (const tx of monthTransactions) {
        const amount = Number(tx.amount);
        if (tx.type === 'income') {
          const txCur = tx.toWallet?.currency ?? baseCurrency;
          if (txCur !== currency) continue;
          const slug = tx.category?.trim().toLowerCase() || 'income';
          receivedBySlug.set(slug, (receivedBySlug.get(slug) ?? 0) + amount);
          receivedRaw += amount;
        } else if (tx.type === 'expense') {
          const txCur = tx.fromWallet?.currency ?? baseCurrency;
          if (txCur !== currency) continue;
          if (tx.occurrence !== null) {
            spentPlannedRaw += amount;
          } else {
            spentEverydayRaw += amount;
          }
        }
      }

      const expectedBySlug = new Map<string, number>();
      let expectedRaw = 0;
      let pmIncomeRaw = 0;
      let pmBillsRaw = 0;

      for (const rule of activeRules) {
        const input = this.plannedTransactionsService.toRuleInput(rule);

        if (rule.type === 'income') {
          const ruleCur = rule.toWallet?.currency ?? baseCurrency;
          if (ruleCur !== currency) continue;

          pmIncomeRaw += normalizeRuleToMonthly(input, today);

          const occDates = generateOccurrenceDates(input, monthStart, monthEnd);
          if (occDates.length === 0) continue;

          const slug = rule.category?.trim().toLowerCase() || 'income';
          const amount = Number(rule.amount);

          if (rule.autoPost === false) {
            const resolved = new Set(
              rule.occurrences
                .filter((o) => o.transactionId !== null || o.skippedAt !== null)
                .map((o) => formatDateKeyUtc(o.dueDate)),
            );
            for (const dueDate of occDates) {
              if (resolved.has(dueDate)) continue;
              expectedBySlug.set(
                slug,
                (expectedBySlug.get(slug) ?? 0) + amount,
              );
              expectedRaw += amount;
            }
          } else {
            const posted = new Set(
              rule.occurrences.map((o) => formatDateKeyUtc(o.dueDate)),
            );
            for (const dueDate of occDates) {
              if (dueDate <= today || posted.has(dueDate)) continue;
              expectedBySlug.set(
                slug,
                (expectedBySlug.get(slug) ?? 0) + amount,
              );
              expectedRaw += amount;
            }
          }
        } else if (rule.type === 'expense') {
          const ruleCur = rule.fromWallet?.currency ?? baseCurrency;
          if (ruleCur !== currency) continue;
          pmBillsRaw += normalizeRuleToMonthly(input, today);
        }
      }

      const receivedTotal = round2(receivedRaw);
      const expectedTotal = round2(expectedRaw);
      const spentPlanned = round2(spentPlannedRaw);
      const spentEveryday = round2(spentEverydayRaw);
      const spentTotal = round2(spentPlanned + spentEveryday);
      const netThisMonth = round2(receivedTotal - spentTotal);
      const pmIncome = round2(pmIncomeRaw);
      const pmBills = round2(pmBillsRaw);

      return {
        balance,
        received: {
          total: receivedTotal,
          bySource: buildSourceBreakdown(receivedBySlug),
        },
        expected: {
          total: expectedTotal,
          bySource: buildSourceBreakdown(expectedBySlug),
        },
        spent: {
          planned: spentPlanned,
          everyday: spentEveryday,
          total: spentTotal,
        },
        netThisMonth,
        pmIncome,
        pmBills,
      };
    };

    const baseStats = computeForCurrency(baseCurrency);
    const pmNet = round2(
      baseStats.pmIncome - baseStats.pmBills - discretionaryPerMonth,
    );
    const savingsRate =
      baseStats.pmIncome > 0 ? round2(pmNet / baseStats.pmIncome) : null;

    const nonBaseSet = new Set<string>();
    for (const w of wallets) {
      if (w.currency !== baseCurrency) nonBaseSet.add(w.currency);
    }
    for (const tx of monthTransactions) {
      if (
        tx.type === 'income' &&
        tx.toWallet?.currency &&
        tx.toWallet.currency !== baseCurrency
      ) {
        nonBaseSet.add(tx.toWallet.currency);
      }
      if (
        tx.type === 'expense' &&
        tx.fromWallet?.currency &&
        tx.fromWallet.currency !== baseCurrency
      ) {
        nonBaseSet.add(tx.fromWallet.currency);
      }
    }
    for (const rule of activeRules) {
      if (
        rule.type === 'income' &&
        rule.toWallet?.currency &&
        rule.toWallet.currency !== baseCurrency
      ) {
        nonBaseSet.add(rule.toWallet.currency);
      }
      if (
        rule.type === 'expense' &&
        rule.fromWallet?.currency &&
        rule.fromWallet.currency !== baseCurrency
      ) {
        nonBaseSet.add(rule.fromWallet.currency);
      }
    }

    const otherCurrencies: FinanceOtherCurrencySummary[] = Array.from(
      nonBaseSet,
    )
      .sort((a, b) => a.localeCompare(b))
      .map((cur) => {
        const stats = computeForCurrency(cur);
        return {
          currency: cur,
          balance: stats.balance,
          received: stats.received,
          expected: stats.expected,
          spent: stats.spent,
          netThisMonth: stats.netThisMonth,
          perMonth: {
            income: stats.pmIncome,
            bills: stats.pmBills,
            net: round2(stats.pmIncome - stats.pmBills),
          },
        };
      });

    return {
      month,
      currency: baseCurrency,
      balance: baseStats.balance,
      received: baseStats.received,
      expected: baseStats.expected,
      spent: baseStats.spent,
      netThisMonth: baseStats.netThisMonth,
      perMonth: {
        income: baseStats.pmIncome,
        bills: baseStats.pmBills,
        discretionary: discretionaryPerMonth,
        net: pmNet,
        savingsRate,
      },
      projected: {
        m3: round2(baseStats.balance + 3 * pmNet),
        m6: round2(baseStats.balance + 6 * pmNet),
        m12: round2(baseStats.balance + 12 * pmNet),
      },
      otherCurrencies,
    };
  }
}
