import { getFinanceService } from '../financing/service';

export interface LenderOfferRow {
  id: string;
  lender: string;
  productName: string;
  annualRatePct: number;
  termYears: number[];
  minLoanCentavos: number;
  maxLoanCentavos: number;
  minDownPct: number;
  feesPct: number;
  sourceUrl: string;
  checkedOn: string;
}

/** Current lender offers: active and checked in the last 60 days (docs/financing.md). */
export async function currentLenderOffers(): Promise<LenderOfferRow[]> {
  const svc = getFinanceService();
  if (!svc) return [];
  return (await svc.products()).map((p) => ({
    id: p.id,
    lender: p.lender,
    productName: p.productName,
    annualRatePct: p.annualRatePct,
    termYears: p.termYears,
    minLoanCentavos: p.minLoanCentavos,
    maxLoanCentavos: p.maxLoanCentavos,
    minDownPct: p.minDownPct,
    feesPct: p.feesPct,
    sourceUrl: p.sourceUrl,
    checkedOn: p.checkedOn,
  }));
}
