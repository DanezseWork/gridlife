import {
  computeMonthlyDiscretionary,
  findEarliestAutoLinkOccurrence,
  normalizeRuleToMonthly,
  round2,
  type AutoLinkRuleCandidate,
} from './finance.utils';

describe('finance.utils', () => {
  describe('normalizeRuleToMonthly', () => {
    it('normalizes weekly, monthly, semi-monthly, yearly, and scheduled rules to per-month', () => {
      // Weekly: 1 day/week -> amount * 52 / 12
      expect(
        round2(
          normalizeRuleToMonthly({
            kind: 'recurring',
            amount: 120,
            frequency: 'weekly',
            scheduleDays: { weekly: [5] },
          }),
        ),
      ).toBe(520);

      // Weekly: 3 days/week (with duplicate weekday deduplicated) -> 3 * 100 * 52 / 12 = 1300
      expect(
        round2(
          normalizeRuleToMonthly({
            kind: 'recurring',
            amount: 100,
            frequency: 'weekly',
            scheduleDays: { weekly: [1, 3, 5, 5] },
          }),
        ),
      ).toBe(1300);

      // Monthly: 1 day/month -> amount * 1
      expect(
        normalizeRuleToMonthly({
          kind: 'recurring',
          amount: 1200,
          frequency: 'monthly',
          scheduleDays: { monthly: [5] },
        }),
      ).toBe(1200);

      // Semi-monthly: monthly with 2 days ([1, 15] or [15, 30]) -> amount * 2
      expect(
        normalizeRuleToMonthly({
          kind: 'recurring',
          amount: 2400,
          frequency: 'monthly',
          scheduleDays: { monthly: [1, 15] },
        }),
      ).toBe(4800);

      // Yearly: 1 date/year -> amount / 12; 2 dates/year -> 2 * amount / 12
      expect(
        normalizeRuleToMonthly({
          kind: 'recurring',
          amount: 600,
          frequency: 'yearly',
          scheduleDays: { yearly: [{ month: 6, day: 15 }] },
        }),
      ).toBe(50);

      expect(
        normalizeRuleToMonthly({
          kind: 'recurring',
          amount: 180,
          frequency: 'yearly',
          scheduleDays: {
            yearly: [
              { month: 6, day: 20 },
              { month: 12, day: 1 },
            ],
          },
        }),
      ).toBe(30);

      // One-off scheduled -> 0
      expect(
        normalizeRuleToMonthly({
          kind: 'scheduled',
          amount: 2400,
          frequency: null,
          scheduleDays: null,
        }),
      ).toBe(0);

      // Inactive or ended before refDateKey -> 0
      expect(
        normalizeRuleToMonthly({
          kind: 'recurring',
          amount: 1000,
          frequency: 'monthly',
          scheduleDays: { monthly: [1] },
          active: false,
        }),
      ).toBe(0);

      expect(
        normalizeRuleToMonthly(
          {
            kind: 'recurring',
            amount: 1000,
            frequency: 'monthly',
            scheduleDays: { monthly: [1] },
            endDate: '2026-05-31',
          },
          '2026-06-01',
        ),
      ).toBe(0);
    });
  });

  describe('computeMonthlyDiscretionary', () => {
    it('multiplies budgetTarget by periods per month across monthly, semi_monthly, biweekly, and weekly', () => {
      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'monthly',
          budgetTarget: 1500,
          trailing90DayBudgetableSpend: 9999,
        }),
      ).toBe(1500);

      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'semi_monthly',
          budgetTarget: 800,
          trailing90DayBudgetableSpend: 9999,
        }),
      ).toBe(1600);

      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'biweekly',
          budgetTarget: 600,
          trailing90DayBudgetableSpend: 9999,
        }),
      ).toBe(1300);

      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'weekly',
          budgetTarget: 300,
          trailing90DayBudgetableSpend: 9999,
        }),
      ).toBe(1300);
    });

    it('falls back to trailing 90-day everyday budgetable average (0 if no history) when budgetPeriod is none or budgetTarget is null', () => {
      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'none',
          budgetTarget: 1500,
          trailing90DayBudgetableSpend: 900,
        }),
      ).toBe(300);

      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'monthly',
          budgetTarget: null,
          trailing90DayBudgetableSpend: 750,
        }),
      ).toBe(250);

      expect(
        computeMonthlyDiscretionary({
          budgetPeriod: 'none',
          budgetTarget: null,
          trailing90DayBudgetableSpend: 0,
        }),
      ).toBe(0);
    });
  });

  describe('findEarliestAutoLinkOccurrence', () => {
    function makeRule(
      overrides: Partial<AutoLinkRuleCandidate> = {},
    ): AutoLinkRuleCandidate {
      return {
        id: 'rule-1',
        kind: 'recurring',
        type: 'income',
        amount: 2400,
        note: 'Paycheck',
        category: 'paycheck',
        autoPost: false,
        toWalletId: 'wallet-checking',
        scheduledDate: null,
        frequency: 'monthly',
        scheduleDays: { monthly: [15] },
        startDate: '2026-06-01',
        endDate: null,
        active: true,
        createdAt: new Date('2026-06-01T00:00:00Z'),
        resolvedDates: new Set<string>(),
        ...overrides,
      };
    }

    it('links within ±7 days inclusive and rejects ±8 days', () => {
      const rule = makeRule();

      // Payday slipped +7 days (due Jun 15, received Jun 22) -> matches
      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-22',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
        }),
      ).toEqual({
        plannedTransactionId: 'rule-1',
        dueDate: '2026-06-15',
        note: 'Paycheck',
      });

      // Early arrival -7 days (due Jun 15, received Jun 08) -> matches
      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-08',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
        }),
      ).toEqual({
        plannedTransactionId: 'rule-1',
        dueDate: '2026-06-15',
        note: 'Paycheck',
      });

      // +8 days (Jun 23) and -8 days (Jun 07) -> outside window
      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-23',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
        }),
      ).toBeNull();

      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-07',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
        }),
      ).toBeNull();
    });

    it('requires matching category and toWalletId, ignores autoPost=true and adjustments', () => {
      const rule = makeRule();

      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-15',
          category: 'freelance',
          toWalletId: 'wallet-checking',
        }),
      ).toBeNull();

      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-15',
          category: 'paycheck',
          toWalletId: 'wallet-other',
        }),
      ).toBeNull();

      expect(
        findEarliestAutoLinkOccurrence({
          rules: [makeRule({ autoPost: true })],
          txDateKey: '2026-06-15',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
        }),
      ).toBeNull();

      expect(
        findEarliestAutoLinkOccurrence({
          rules: [rule],
          txDateKey: '2026-06-15',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
          isAdjustment: true,
        }),
      ).toBeNull();
    });

    it('picks the earliest unreceived occurrence and never links an already-received or skipped occurrence twice', () => {
      const weeklyRule = makeRule({
        frequency: 'weekly',
        scheduleDays: { weekly: [5] }, // Fridays: Jun 12, Jun 19
        startDate: '2026-06-01',
      });

      // First payment on Jun 16 (within ±7d of BOTH Jun 12 and Jun 19) -> picks earliest: Jun 12
      const firstMatch = findEarliestAutoLinkOccurrence({
        rules: [weeklyRule],
        txDateKey: '2026-06-16',
        category: 'paycheck',
        toWalletId: 'wallet-checking',
      });
      expect(firstMatch?.dueDate).toBe('2026-06-12');

      // Once Jun 12 is resolved, a second payment on Jun 16 picks Jun 19 instead of re-linking Jun 12
      const afterFirstResolved = makeRule({
        frequency: 'weekly',
        scheduleDays: { weekly: [5] },
        startDate: '2026-06-01',
        resolvedDates: new Set(['2026-06-12']),
      });
      const secondMatch = findEarliestAutoLinkOccurrence({
        rules: [afterFirstResolved],
        txDateKey: '2026-06-16',
        category: 'paycheck',
        toWalletId: 'wallet-checking',
      });
      expect(secondMatch?.dueDate).toBe('2026-06-19');

      // Once both Jun 12 and Jun 19 are resolved, returns null
      const allResolved = makeRule({
        frequency: 'weekly',
        scheduleDays: { weekly: [5] },
        startDate: '2026-06-01',
        resolvedDates: new Set(['2026-06-12', '2026-06-19']),
      });
      expect(
        findEarliestAutoLinkOccurrence({
          rules: [allResolved],
          txDateKey: '2026-06-16',
          category: 'paycheck',
          toWalletId: 'wallet-checking',
        }),
      ).toBeNull();
    });
  });
});
