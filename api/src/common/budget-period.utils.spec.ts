import {
  computeBudgetPeriodBounds,
  validatePeriodAnchors,
} from './budget-period.utils';

describe('budget-period.utils', () => {
  describe('monthly periods', () => {
    it('handles standard 1st-of-month anchor across 28, 29, 30, and 31-day months', () => {
      // Non-leap February (28 days)
      expect(computeBudgetPeriodBounds('2026-02-15', 'monthly', [1])).toEqual({
        period: 'monthly',
        currStart: '2026-02-01',
        currEnd: '2026-02-28',
        prevStart: '2026-01-01',
        prevEnd: '2026-01-31',
      });

      // Leap February (29 days in 2028)
      expect(computeBudgetPeriodBounds('2028-02-29', 'monthly', [1])).toEqual({
        period: 'monthly',
        currStart: '2028-02-01',
        currEnd: '2028-02-29',
        prevStart: '2028-01-01',
        prevEnd: '2028-01-31',
      });

      // 30-day April
      expect(computeBudgetPeriodBounds('2026-04-30', 'monthly', [1])).toEqual({
        period: 'monthly',
        currStart: '2026-04-01',
        currEnd: '2026-04-30',
        prevStart: '2026-03-01',
        prevEnd: '2026-03-31',
      });
    });

    it('clamps anchor 31 and "last" to 28, 29, 30, and 31-day month ends', () => {
      // Day before clamped Feb 28 anchor
      expect(computeBudgetPeriodBounds('2026-02-27', 'monthly', [31])).toEqual({
        period: 'monthly',
        currStart: '2026-01-31',
        currEnd: '2026-02-27',
        prevStart: '2025-12-31',
        prevEnd: '2026-01-30',
      });

      // On clamped Feb 28 anchor -> opens Feb 28..Mar 30 period
      expect(computeBudgetPeriodBounds('2026-02-28', 'monthly', [31])).toEqual({
        period: 'monthly',
        currStart: '2026-02-28',
        currEnd: '2026-03-30',
        prevStart: '2026-01-31',
        prevEnd: '2026-02-27',
      });

      // Leap year Feb 29 with anchor 31
      expect(computeBudgetPeriodBounds('2028-02-28', 'monthly', [31])).toEqual({
        period: 'monthly',
        currStart: '2028-01-31',
        currEnd: '2028-02-28',
        prevStart: '2027-12-31',
        prevEnd: '2028-01-30',
      });
      expect(computeBudgetPeriodBounds('2028-02-29', 'monthly', [31])).toEqual({
        period: 'monthly',
        currStart: '2028-02-29',
        currEnd: '2028-03-30',
        prevStart: '2028-01-31',
        prevEnd: '2028-02-28',
      });

      // 30-day April with "last"
      expect(
        computeBudgetPeriodBounds('2026-04-30', 'monthly', ['last']),
      ).toEqual({
        period: 'monthly',
        currStart: '2026-04-30',
        currEnd: '2026-05-30',
        prevStart: '2026-03-31',
        prevEnd: '2026-04-29',
      });
    });
  });

  describe('semi_monthly periods', () => {
    it('handles [15, "last"] across 28, 29, 30, and 31-day months', () => {
      expect(
        computeBudgetPeriodBounds('2026-01-30', 'semi_monthly', [15, 'last']),
      ).toEqual({
        period: 'semi_monthly',
        currStart: '2026-01-15',
        currEnd: '2026-01-30',
        prevStart: '2025-12-31',
        prevEnd: '2026-01-14',
      });

      expect(
        computeBudgetPeriodBounds('2026-02-28', 'semi_monthly', [15, 'last']),
      ).toEqual({
        period: 'semi_monthly',
        currStart: '2026-02-28',
        currEnd: '2026-03-14',
        prevStart: '2026-02-15',
        prevEnd: '2026-02-27',
      });

      // Leap Feb 2028
      expect(
        computeBudgetPeriodBounds('2028-02-28', 'semi_monthly', [15, 31]),
      ).toEqual({
        period: 'semi_monthly',
        currStart: '2028-02-15',
        currEnd: '2028-02-28',
        prevStart: '2028-01-31',
        prevEnd: '2028-02-14',
      });
      expect(
        computeBudgetPeriodBounds('2028-02-29', 'semi_monthly', [15, 31]),
      ).toEqual({
        period: 'semi_monthly',
        currStart: '2028-02-29',
        currEnd: '2028-03-14',
        prevStart: '2028-02-15',
        prevEnd: '2028-02-28',
      });
    });

    it('handles [1, 15] semi-monthly anchors cleanly', () => {
      expect(
        computeBudgetPeriodBounds('2026-06-14', 'semi_monthly', [1, 15]),
      ).toEqual({
        period: 'semi_monthly',
        currStart: '2026-06-01',
        currEnd: '2026-06-14',
        prevStart: '2026-05-15',
        prevEnd: '2026-05-31',
      });
    });
  });

  describe('biweekly periods', () => {
    it('computes continuous 14-day windows on, after, and before the anchor date', () => {
      const anchors = { anchor: '2026-01-15' };

      // Exact anchor day
      expect(
        computeBudgetPeriodBounds('2026-01-15', 'biweekly', anchors),
      ).toEqual({
        period: 'biweekly',
        currStart: '2026-01-15',
        currEnd: '2026-01-28',
        prevStart: '2026-01-01',
        prevEnd: '2026-01-14',
      });

      // Day before anchor (negative offset)
      expect(
        computeBudgetPeriodBounds('2026-01-14', 'biweekly', anchors),
      ).toEqual({
        period: 'biweekly',
        currStart: '2026-01-01',
        currEnd: '2026-01-14',
        prevStart: '2025-12-18',
        prevEnd: '2025-12-31',
      });

      // Crossing leap-year Feb 29
      expect(
        computeBudgetPeriodBounds('2028-03-01', 'biweekly', {
          anchor: '2028-02-20',
        }),
      ).toEqual({
        period: 'biweekly',
        currStart: '2028-02-20',
        currEnd: '2028-03-04',
        prevStart: '2028-02-06',
        prevEnd: '2028-02-19',
      });
    });
  });

  describe('weekly and none periods', () => {
    it('computes weekly windows for Monday (1) and Sunday (0) starts', () => {
      // 2026-06-21 is a Sunday
      expect(
        computeBudgetPeriodBounds('2026-06-21', 'weekly', { weekStart: 1 }),
      ).toEqual({
        period: 'weekly',
        currStart: '2026-06-15',
        currEnd: '2026-06-21',
        prevStart: '2026-06-08',
        prevEnd: '2026-06-14',
      });

      expect(
        computeBudgetPeriodBounds('2026-06-21', 'weekly', { weekStart: 0 }),
      ).toEqual({
        period: 'weekly',
        currStart: '2026-06-21',
        currEnd: '2026-06-27',
        prevStart: '2026-06-14',
        prevEnd: '2026-06-20',
      });
    });

    it('returns null when budgetPeriod is none', () => {
      expect(computeBudgetPeriodBounds('2026-06-21', 'none', [])).toBeNull();
    });
  });

  describe('validatePeriodAnchors', () => {
    it('validates anchors by period type', () => {
      expect(validatePeriodAnchors('monthly', [31]).valid).toBe(true);
      expect(validatePeriodAnchors('monthly', ['last']).valid).toBe(true);
      expect(validatePeriodAnchors('monthly', [1, 15]).valid).toBe(false);
      expect(validatePeriodAnchors('semi_monthly', [15, 'last']).valid).toBe(
        true,
      );
      expect(validatePeriodAnchors('semi_monthly', [15, 15]).valid).toBe(false);
      expect(
        validatePeriodAnchors('biweekly', { anchor: '2026-02-29' }).valid,
      ).toBe(false);
      expect(
        validatePeriodAnchors('biweekly', { anchor: '2028-02-29' }).valid,
      ).toBe(true);
      expect(validatePeriodAnchors('weekly', { weekStart: 6 }).valid).toBe(
        true,
      );
      expect(validatePeriodAnchors('weekly', { weekStart: 7 }).valid).toBe(
        false,
      );
      expect(validatePeriodAnchors('none', null).valid).toBe(true);
    });
  });
});
