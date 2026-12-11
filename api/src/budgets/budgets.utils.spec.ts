import {
  computeBudgetMetrics,
  computeBudgetStatus,
  computeFlexBudgetSummary,
  doesExpenseMatchBudget,
  resolveBudgetWindow,
  resolveTodayInUserTimezone,
  type BudgetExpenseCandidate,
} from './budgets.utils';

describe('budgets.utils', () => {
  describe('resolveBudgetWindow', () => {
    it('resolves calendar monthly bounds and remaining days', () => {
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-02-20',
          period: 'monthly',
        }),
      ).toEqual({
        start: '2026-02-01',
        end: '2026-02-28',
        daysLeft: 9,
        ended: false,
      });
    });

    it('resolves budget_period bounds including semi_monthly with "last" anchor across 28, 30, and 31-day months', () => {
      // Jan 31 (31-day month): starts new window Jan 31 .. Feb 14
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-01-31',
          period: 'budget_period',
          userBudgetPeriod: 'semi_monthly',
          userPeriodAnchors: [15, 'last'],
        }),
      ).toEqual({
        start: '2026-01-31',
        end: '2026-02-14',
        daysLeft: 15,
        ended: false,
      });

      // Feb 27 (day before Feb 28 "last" anchor): still in Feb 15 .. Feb 27
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-02-27',
          period: 'budget_period',
          userBudgetPeriod: 'semi_monthly',
          userPeriodAnchors: [15, 'last'],
        }),
      ).toEqual({
        start: '2026-02-15',
        end: '2026-02-27',
        daysLeft: 1,
        ended: false,
      });

      // Feb 28 (on "last" anchor of 28-day month): rolls into Feb 28 .. Mar 14
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-02-28',
          period: 'budget_period',
          userBudgetPeriod: 'semi_monthly',
          userPeriodAnchors: [15, 'last'],
        }),
      ).toEqual({
        start: '2026-02-28',
        end: '2026-03-14',
        daysLeft: 15,
        ended: false,
      });

      // Apr 30 (on "last" anchor of 30-day month): rolls into Apr 30 .. May 14
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-04-30',
          period: 'budget_period',
          userBudgetPeriod: 'semi_monthly',
          userPeriodAnchors: [15, 'last'],
        }),
      ).toEqual({
        start: '2026-04-30',
        end: '2026-05-14',
        daysLeft: 15,
        ended: false,
      });

      // Falls back cleanly to calendar month when userBudgetPeriod = 'none'
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-06-10',
          period: 'budget_period',
          userBudgetPeriod: 'none',
          userPeriodAnchors: [],
        }),
      ).toEqual({
        start: '2026-06-01',
        end: '2026-06-30',
        daysLeft: 21,
        ended: false,
      });
    });

    it('resolves weekly Monday–Sunday bounds in non-UTC timezones across the Sunday/Monday boundary', () => {
      // 2026-06-14T20:30:00Z is:
      // - Sunday 2026-06-14 16:30 in America/New_York (week: Mon Jun 8 .. Sun Jun 14)
      // - Monday 2026-06-15 04:30 in Asia/Manila (week: Mon Jun 15 .. Sun Jun 21)
      const instant = new Date('2026-06-14T20:30:00.000Z');

      const nyToday = resolveTodayInUserTimezone('America/New_York', instant);
      expect(nyToday).toBe('2026-06-14');
      expect(
        resolveBudgetWindow({
          refDateKey: nyToday,
          period: 'weekly',
        }),
      ).toEqual({
        start: '2026-06-08',
        end: '2026-06-14',
        daysLeft: 1,
        ended: false,
      });

      const manilaToday = resolveTodayInUserTimezone('Asia/Manila', instant);
      expect(manilaToday).toBe('2026-06-15');
      expect(
        resolveBudgetWindow({
          refDateKey: manilaToday,
          period: 'weekly',
        }),
      ).toEqual({
        start: '2026-06-15',
        end: '2026-06-21',
        daysLeft: 7,
        ended: false,
      });
    });

    it('resolves one-off ("once") budgets before startDate, during the window, and after endDate', () => {
      // Upcoming trip: full trip duration (6 days) remaining
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-07-01',
          period: 'once',
          startDate: '2026-07-10',
          endDate: '2026-07-15',
        }),
      ).toEqual({
        start: '2026-07-10',
        end: '2026-07-15',
        daysLeft: 6,
        ended: false,
      });

      // Mid-trip: inclusive remaining days
      expect(
        resolveBudgetWindow({
          refDateKey: '2026-07-13',
          period: 'once',
          startDate: '2026-07-10',
          endDate: '2026-07-15',
        }),
      ).toEqual({
        start: '2026-07-10',
        end: '2026-07-15',
        daysLeft: 3,
        ended: false,
      });

      // After endDate: marked as ended with 0 daysLeft and 0 perDayLeft
      const endedWin = resolveBudgetWindow({
        refDateKey: '2026-07-16',
        period: 'once',
        startDate: '2026-07-10',
        endDate: '2026-07-15',
      });
      expect(endedWin).toEqual({
        start: '2026-07-10',
        end: '2026-07-15',
        daysLeft: 0,
        ended: true,
      });

      const metrics = computeBudgetMetrics({
        amount: 600,
        spent: 420,
        daysLeft: endedWin.daysLeft,
      });
      expect(metrics).toEqual({
        amount: 600,
        spent: 420,
        left: 180,
        pct: 70,
        perDayLeft: 0,
        status: 'ok',
      });
    });
  });

  describe('doesExpenseMatchBudget, status thresholds, and no-double-counting invariants', () => {
    const window = { start: '2026-06-01', end: '2026-06-30' };
    const foodBudget = {
      id: 'budget-food',
      categories: ['food', 'groceries'],
      archivedAt: null,
    };
    const tripBudget = {
      id: 'budget-trip',
      categories: [] as string[],
      archivedAt: null,
    };
    const archivedFoodBudget = {
      id: 'budget-archived',
      categories: ['food'],
      archivedAt: '2026-06-02T00:00:00.000Z',
    };

    it('explicit budgetId beats category match and assigns expense exclusively to that budget', () => {
      const tripDinner = {
        type: 'expense',
        isAdjustment: false,
        dateKey: '2026-06-12',
        category: 'food',
        budgetId: 'budget-trip',
      };

      expect(doesExpenseMatchBudget(tripDinner, tripBudget, window)).toBe(true);
      expect(doesExpenseMatchBudget(tripDinner, foodBudget, window)).toBe(
        false,
      );
    });

    it('does not double count when budgetId is set and category also matches the same budget', () => {
      const txs: BudgetExpenseCandidate[] = [
        {
          id: 'tx-1',
          type: 'expense',
          amount: 50,
          dateKey: '2026-06-10',
          category: 'food',
          budgetId: 'budget-food',
          isAdjustment: false,
          excludeFromFlex: false,
          hasOccurrence: false,
        },
        {
          id: 'tx-2',
          type: 'expense',
          amount: 30,
          dateKey: '2026-06-11',
          category: 'groceries',
          budgetId: null,
          isAdjustment: false,
          excludeFromFlex: true, // excludeFromFlex does NOT exclude from category budgets
          hasOccurrence: false,
        },
      ];

      const spent = txs
        .filter((tx) => doesExpenseMatchBudget(tx, foodBudget, window))
        .reduce((sum, tx) => sum + tx.amount, 0);

      expect(spent).toBe(80);

      // Meanwhile flex excludes tx-2 because excludeFromFlex = true
      const flex = computeFlexBudgetSummary({
        refDateKey: '2026-06-15',
        budgetPeriod: 'monthly',
        periodAnchors: [1],
        budgetTarget: 500,
        expenses: txs,
        countsTowardBudgetBySlug: new Map([
          ['food', true],
          ['groceries', true],
        ]),
      });
      expect(flex?.spent).toBe(50);
    });

    it('excludes adjustments, non-expenses, out-of-window dates, and archived budgets', () => {
      const adjustment = {
        type: 'expense',
        isAdjustment: true,
        dateKey: '2026-06-10',
        category: 'food',
        budgetId: 'budget-food',
      };
      expect(doesExpenseMatchBudget(adjustment, foodBudget, window)).toBe(
        false,
      );

      const normalFood = {
        type: 'expense',
        isAdjustment: false,
        dateKey: '2026-06-10',
        category: 'food',
        budgetId: null,
      };
      expect(
        doesExpenseMatchBudget(normalFood, archivedFoodBudget, window),
      ).toBe(false);

      const outOfWindow = {
        ...normalFood,
        dateKey: '2026-05-31',
      };
      expect(doesExpenseMatchBudget(outOfWindow, foodBudget, window)).toBe(
        false,
      );

      const incomeTx = {
        ...normalFood,
        type: 'income',
      };
      expect(doesExpenseMatchBudget(incomeTx, foodBudget, window)).toBe(false);
    });

    it('computes status thresholds accurately at < 80% (ok), >= 80% (warning), and > 100% (over)', () => {
      expect(computeBudgetStatus(239.99, 300)).toBe('ok');
      expect(computeBudgetStatus(240, 300)).toBe('warning');
      expect(computeBudgetStatus(300, 300)).toBe('warning');
      expect(computeBudgetStatus(300.01, 300)).toBe('over');
    });
  });
});
