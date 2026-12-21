import { accountDriver } from '../auth';
import { createSupabaseServerClient } from '../supabase/server';

export interface LenderOfferRow {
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

/** Current lender offers (the database shows only active ones checked in the last 60 days). */
export async function currentLenderOffers(): Promise<LenderOfferRow[]> {
  if (accountDriver() !== 'supabase') return [];
  const db = await createSupabaseServerClient();
  const { data } = await db
    .from('lender_products')
    .select(
      'lender, product_name, annual_rate_pct, term_years_options, min_loan_centavos, max_loan_centavos, min_down_pct, fees_pct, source_url, checked_on, active',
    )
    .eq('active', true)
    .limit(50);
  return (data ?? []).map((r) => ({
    lender: r.lender,
    productName: r.product_name,
    annualRatePct: Number(r.annual_rate_pct),
    termYears: r.term_years_options,
    minLoanCentavos: Number(r.min_loan_centavos),
    maxLoanCentavos: Number(r.max_loan_centavos),
    minDownPct: Number(r.min_down_pct),
    feesPct: Number(r.fees_pct),
    sourceUrl: r.source_url,
    checkedOn: r.checked_on,
  }));
}
