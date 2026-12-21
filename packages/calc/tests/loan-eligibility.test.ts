import { describe, expect, it } from 'vitest';
import { loanEligibility } from '../src/loans';

const base = { minLoanPhp: 10_000, maxLoanPhp: 2_000_000, borrowerTypes: [] as string[] };

describe('loanEligibility', () => {
  it('is empty when the loan fits', () => {
    expect(loanEligibility({ ...base, principalPhp: 261_000 })).toEqual([]);
  });
  it('gives the minimum loan when the loan is too small', () => {
    expect(loanEligibility({ ...base, minLoanPhp: 400_000, principalPhp: 290_000 })).toEqual([
      { code: 'min_loan', amountPhp: 400_000 },
    ]);
  });
  it('gives the maximum loan when the loan is too big', () => {
    expect(loanEligibility({ ...base, maxLoanPhp: 500_000, principalPhp: 600_000 })).toEqual([
      { code: 'max_loan', amountPhp: 500_000 },
    ]);
  });
  it('checks the borrower type only when the customer gave one', () => {
    const p = { ...base, principalPhp: 261_000, borrowerTypes: ['employed', 'ofw'] };
    expect(loanEligibility(p)).toEqual([]);
    expect(loanEligibility({ ...p, borrowerType: 'ofw' })).toEqual([]);
    expect(loanEligibility({ ...p, borrowerType: 'business' })).toEqual([
      { code: 'borrower_type' },
    ]);
  });
  it('any borrower type when the lender lists none', () => {
    expect(loanEligibility({ ...base, principalPhp: 261_000, borrowerType: 'business' })).toEqual(
      [],
    );
  });
  it('lists every reason that applies', () => {
    expect(
      loanEligibility({
        principalPhp: 5_000,
        minLoanPhp: 10_000,
        maxLoanPhp: 20_000,
        borrowerTypes: ['employed'],
        borrowerType: 'self_employed',
      }),
    ).toEqual([{ code: 'min_loan', amountPhp: 10_000 }, { code: 'borrower_type' }]);
  });
});
