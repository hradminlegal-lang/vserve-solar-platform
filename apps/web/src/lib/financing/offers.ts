/** Screen C4: lender offers for one system price (server only). Numbers come from @vserve/calc. */
import { affordability, loanCompare, loanEligibility, type IneligibleReason } from '@vserve/calc';
import { type BorrowerType, type LenderProduct, STALE_DAYS } from './types';

export interface OfferCard {
  productId: string;
  lender: string;
  productName: string;
  annualRatePct: number;
  rateType: 'fixed' | 'variable';
  fixedYears: number | null;
  termYears: number;
  otherTerms: number[];
  minDownPct: number;
  downPhp: number;
  feesPhp: number;
  upfrontPhp: number;
  loanPhp: number;
  monthlyPaymentPhp: number;
  monthlyCashFlowPhp: number;
  totalCostPhp: number;
  eligible: boolean;
  reasons: string[];
  checkedOn: string;
  sourceUrl: string;
  referralFeeNote: string | null;
  membershipRequired: string | null;
}

const php = (v: number) => `₱${Math.round(v).toLocaleString('en-PH')}`;

export function reasonText(r: IneligibleReason): string {
  if (r.code === 'min_loan') return `Minimum loan ${php(r.amountPhp)}`;
  if (r.code === 'max_loan') return `Maximum loan ${php(r.amountPhp)}`;
  return 'Not open to your type of work';
}

/** Manila calendar date (YYYY-MM-DD) for a moment. */
export const manilaDate = (at: Date) =>
  new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);

/** Shown to customers only when active and checked in the last 60 days (the database applies the same rule). */
export function isVisible(p: Pick<LenderProduct, 'active' | 'checkedOn'>, today: string): boolean {
  if (!p.active) return false;
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - STALE_DAYS);
  return p.checkedOn >= cutoff.toISOString().slice(0, 10);
}

/**
 * One card per product, at the term with the best monthly cash flow; eligible offers first, best
 * cash flow first; ineligible ones last with their reasons.
 */
export function buildOffers(
  products: LenderProduct[],
  pricePhp: number,
  monthlySavingsPhp: number,
  borrowerType: BorrowerType | null = null,
): OfferCard[] {
  const cards = products.map((p): OfferCard => {
    const runs = loanCompare(
      pricePhp,
      monthlySavingsPhp,
      p.termYears.map((t) => ({
        lender: String(t),
        annualRatePct: p.annualRatePct,
        termYears: t,
        minDownPct: p.minDownPct,
        feesPct: p.feesPct,
        minLoanPhp: p.minLoanCentavos / 100,
        maxLoanPhp: p.maxLoanCentavos / 100,
      })),
    );
    const best = runs.reduce((a, b) => (b.monthlyCashFlowPhp > a.monthlyCashFlowPhp ? b : a));
    const term = Number(best.lender);
    const reasons = loanEligibility({
      principalPhp: best.principalPhp,
      minLoanPhp: p.minLoanCentavos / 100,
      maxLoanPhp: p.maxLoanCentavos / 100,
      borrowerTypes: p.borrowerTypes,
      borrowerType,
    }).map(reasonText);
    return {
      productId: p.id,
      lender: p.lender,
      productName: p.productName,
      annualRatePct: p.annualRatePct,
      rateType: p.rateType,
      fixedYears: p.fixedYears,
      termYears: term,
      otherTerms: p.termYears.filter((t) => t !== term).sort((a, b) => a - b),
      minDownPct: p.minDownPct,
      downPhp: best.downPaymentPhp,
      feesPhp: best.upfrontPhp - best.downPaymentPhp,
      upfrontPhp: best.upfrontPhp,
      loanPhp: best.principalPhp,
      monthlyPaymentPhp: best.monthlyPaymentPhp,
      monthlyCashFlowPhp: best.monthlyCashFlowPhp,
      totalCostPhp: best.totalCostPhp,
      eligible: reasons.length === 0,
      reasons,
      checkedOn: p.checkedOn,
      sourceUrl: p.sourceUrl,
      referralFeeNote: p.referralFeeNote,
      membershipRequired: p.membershipRequired,
    };
  });
  return cards.sort((a, b) =>
    a.eligible !== b.eligible
      ? a.eligible
        ? -1
        : 1
      : b.monthlyCashFlowPhp - a.monthlyCashFlowPhp || a.lender.localeCompare(b.lender),
  );
}

export interface AffordabilityView {
  maxMonthlyPaymentPhp: number;
  maxLoanPhp: number;
  affordsSystem: boolean;
  basis: { lender: string; annualRatePct: number; termYears: number } | null;
}

/**
 * Indicative maximum, at the rate and term of the best eligible offer (or 0% over 5 years when
 * none apply, which only caps the monthly amount). The lender decides.
 */
export function affordabilityView(
  input: {
    grossMonthlyIncomePhp: number;
    existingMonthlyDebtPhp: number;
    cashAvailablePhp: number;
    systemPricePhp: number;
  },
  offers: OfferCard[],
  maxDtiPct: number,
): AffordabilityView {
  const best = offers.find((o) => o.eligible) ?? null;
  const r = affordability({
    ...input,
    maxDtiPct,
    annualRatePct: best?.annualRatePct ?? 0,
    termYears: best?.termYears ?? 5,
  });
  return {
    maxMonthlyPaymentPhp: r.maxMonthlyPaymentPhp,
    maxLoanPhp: r.maxLoanPhp,
    affordsSystem: r.affordsSystem,
    basis: best
      ? { lender: best.lender, annualRatePct: best.annualRatePct, termYears: best.termYears }
      : null,
  };
}
