/**
 * Quote pricing in integer centavos (docs/quotes-proposals.md). Same rule as `quoteMargin`:
 * price = cost ÷ (1 − margin), margin capped at 95%, plus 12% VAT when VAT-registered, and the
 * price per kWp flagged against the configured range. Applied per line so each line has a price.
 */
import { type CalcConfig, DEFAULT_CONFIG } from './config';
import type { PriceFlag } from './quote-score';

export interface QuoteTotalsInput {
  lines: { key: string; qty: number; unitCostCentavos: number | null }[];
  marginPct: number;
  vat: boolean;
  kwp: number;
  /** Before VAT. */
  discountCentavos: number;
  /** Lines that make up the battery, shown separately (docs/quote-format.md). */
  batteryKeys: string[];
}

export interface QuoteTotalsResult {
  lines: { key: string; unitPriceCentavos: number; lineTotalCentavos: number }[];
  costCentavos: number;
  priceExVatCentavos: number;
  vatCentavos: number;
  totalCentavos: number;
  grossProfitCentavos: number;
  perKwpCentavos: number;
  batteryCentavos: number;
  flag: PriceFlag;
  missingCost: string[];
}

export const VAT_RATE = 0.12;

export function quoteTotals(
  i: QuoteTotalsInput,
  c: CalcConfig = DEFAULT_CONFIG,
): QuoteTotalsResult {
  const m = Math.min(95, Math.max(0, i.marginPct)) / 100;
  let cost = 0;
  let battery = 0;
  const missingCost: string[] = [];
  const lines = i.lines.map((l) => {
    if (l.unitCostCentavos === null) missingCost.push(l.key);
    const unitCost = l.unitCostCentavos ?? 0;
    cost += Math.round(unitCost * l.qty);
    const unitPriceCentavos = Math.round(unitCost / (1 - m));
    const lineTotalCentavos = Math.round(unitPriceCentavos * l.qty);
    if (i.batteryKeys.includes(l.key)) battery += lineTotalCentavos;
    return { key: l.key, unitPriceCentavos, lineTotalCentavos };
  });
  const sum = lines.reduce((a, l) => a + l.lineTotalCentavos, 0);
  const exVat = Math.max(0, sum - Math.max(0, Math.round(i.discountCentavos)));
  const vatCentavos = i.vat ? Math.round(exVat * VAT_RATE) : 0;
  const total = exVat + vatCentavos;
  const perKwp = i.kwp > 0 ? Math.round(total / i.kwp) : 0;
  return {
    lines,
    costCentavos: cost,
    priceExVatCentavos: exVat,
    vatCentavos,
    totalCentavos: total,
    grossProfitCentavos: exVat - cost,
    perKwpCentavos: perKwp,
    batteryCentavos: i.vat ? Math.round(battery * (1 + VAT_RATE)) : battery,
    flag:
      perKwp < c.priceLowPerKwp * 100
        ? 'below_range'
        : perKwp > c.priceHighPerKwp * 100
          ? 'above_range'
          : 'in_range',
    missingCost,
  };
}

/** Milestone amounts that add up to the total exactly; percentages must add up to 100. */
export function milestoneAmounts(totalCentavos: number, pcts: number[]): number[] {
  const sum = pcts.reduce((a, b) => a + b, 0);
  if (pcts.length === 0 || Math.abs(sum - 100) > 1e-6)
    throw new Error('milestones must add up to 100%');
  const out = pcts.map((p) => Math.floor((totalCentavos * p) / 100));
  out[out.length - 1] = totalCentavos - out.slice(0, -1).reduce((a, b) => a + b, 0);
  return out;
}
