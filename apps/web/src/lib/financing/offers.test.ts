import { afterEach, describe, expect, it, vi } from 'vitest';
import { affordabilityView, buildOffers, isVisible, manilaDate } from './offers';
import type { LenderProduct } from './types';

const product = (p: Partial<LenderProduct>): LenderProduct => ({
  id: p.lender ?? 'x',
  lender: 'Lender',
  productName: 'Loan',
  productType: 'personal',
  annualRatePct: 10,
  rateType: 'fixed',
  fixedYears: null,
  termYears: [5],
  minLoanCentavos: 0,
  maxLoanCentavos: 100_000_000_00,
  minDownPct: 0,
  feesPct: 0,
  borrowerTypes: [],
  requiredDocuments: [],
  membershipRequired: null,
  sourceUrl: 'https://lender.test',
  checkedOn: '2026-12-01',
  active: true,
  referralFeeNote: null,
  adminNote: null,
  lenderContact: null,
  ...p,
});

// Mockup C4: ₱290,000 system saving about ₱7,060 a month.
const housing = product({
  lender: 'Housing fund',
  annualRatePct: 9,
  minDownPct: 10,
  termYears: [5],
});
const personal = product({ lender: 'Personal', annualRatePct: 14, feesPct: 2, termYears: [3] });
const bank = product({ lender: 'Bank solar', annualRatePct: 7, minLoanCentavos: 400_000_00 });

describe('buildOffers (screen C4)', () => {
  const cards = buildOffers([bank, personal, housing], 290_000, 7_060);

  it('matches the mockup numbers', () => {
    const h = cards.find((c) => c.lender === 'Housing fund')!;
    expect(Math.round(h.monthlyPaymentPhp)).toBe(5_418);
    expect(Math.round(h.monthlyCashFlowPhp)).toBe(1_642);
    expect(h.downPhp).toBe(29_000);
    const p = cards.find((c) => c.lender === 'Personal')!;
    expect(Math.round(p.monthlyPaymentPhp)).toBe(9_912);
    expect(p.feesPhp).toBe(5_800);
    expect(Math.round(p.monthlyCashFlowPhp)).toBe(-2_852);
  });

  it('sorts by monthly cash flow, ineligible last with the reason', () => {
    expect(cards.map((c) => c.lender)).toEqual(['Housing fund', 'Personal', 'Bank solar']);
    expect(cards[2]).toMatchObject({ eligible: false, reasons: ['Minimum loan ₱400,000'] });
  });

  it('picks the term with the best cash flow and lists the others', () => {
    const [c] = buildOffers([product({ termYears: [3, 10, 5] })], 290_000, 7_060);
    expect(c).toMatchObject({ termYears: 10, otherTerms: [3, 5] });
  });

  it('checks the borrower type when given', () => {
    const only = product({ lender: 'Members', borrowerTypes: ['employed'] });
    expect(buildOffers([only], 290_000, 7_060)[0]!.eligible).toBe(true);
    expect(buildOffers([only], 290_000, 7_060, 'ofw')[0]!.reasons).toEqual([
      'Not open to your type of work',
    ]);
  });

  it('keeps each rate with its checked-on date and source', () => {
    for (const c of cards) {
      expect(c.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.sourceUrl).toMatch(/^https:\/\//);
    }
  });
});

describe('isVisible: products older than 60 days are hidden', () => {
  afterEach(() => vi.useRealTimers());

  it('hides a product 61 days after it was checked (time travel)', () => {
    const p = { active: true, checkedOn: '2026-12-01' };
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-30T03:00:00Z')); // 60 days later, Manila
    expect(isVisible(p, manilaDate(new Date()))).toBe(true);
    vi.setSystemTime(new Date('2027-01-31T03:00:00Z')); // 61 days later
    expect(isVisible(p, manilaDate(new Date()))).toBe(false);
  });

  it('uses the Manila date, not UTC', () => {
    // 2027-01-30 17:00 UTC is already 31 January in Manila.
    expect(manilaDate(new Date('2027-01-30T17:00:00Z'))).toBe('2027-01-31');
  });

  it('never shows a paused product', () => {
    expect(isVisible({ active: false, checkedOn: '2026-12-20' }, '2026-12-21')).toBe(false);
  });
});

describe('affordabilityView', () => {
  const cards = buildOffers([housing, personal, bank], 290_000, 7_060);

  it('uses the best eligible offer and the 35% guide', () => {
    const a = affordabilityView(
      {
        grossMonthlyIncomePhp: 40_000,
        existingMonthlyDebtPhp: 5_000,
        cashAvailablePhp: 30_000,
        systemPricePhp: 290_000,
      },
      cards,
      35,
    );
    expect(a.maxMonthlyPaymentPhp).toBe(9_000);
    expect(a.basis).toEqual({ lender: 'Housing fund', annualRatePct: 9, termYears: 5 });
    expect(Math.round(a.maxLoanPhp)).toBe(433_560);
    expect(a.affordsSystem).toBe(true);
  });

  it('shows zero when debts already use the guide', () => {
    const a = affordabilityView(
      {
        grossMonthlyIncomePhp: 20_000,
        existingMonthlyDebtPhp: 9_000,
        cashAvailablePhp: 0,
        systemPricePhp: 290_000,
      },
      [],
      35,
    );
    expect(a).toMatchObject({ maxMonthlyPaymentPhp: 0, maxLoanPhp: 0, basis: null });
    expect(a.affordsSystem).toBe(false);
  });
});
