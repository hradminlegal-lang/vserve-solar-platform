/** Supplier quote comparison for the buyer (W8). Money in integer centavos; display only, the
 * database computes the purchase order totals the same way (round(qty × unit price) per line). */

export interface CompareLine {
  id: string;
  qty: number;
}
export interface CompareOffer {
  quoteLineId: string;
  unitPriceCentavos: number | null;
  qtyAvailable: number;
  leadTimeDays: number | null;
  alternative: string | null;
  authorised: boolean;
}
export interface CompareQuote {
  quoteId: string;
  supplierId: string;
  deliveryFeeCentavos: number;
  deliveryDate: string;
  lines: Record<string, CompareOffer | undefined>;
}
export interface QuoteSummaryRow {
  quoteId: string;
  supplierId: string;
  itemsCentavos: number;
  landedCentavos: number;
  pricedLines: number;
  coveredLines: number;
  inStockLines: number;
  coversAll: boolean;
  /** Delivery date plus the longest lead time of lines short of stock; null if not every line is covered. */
  fullDeliveryDate: string | null;
  alternatives: number;
  allAuthorised: boolean;
}

/** Half away from zero, as Postgres numeric round(). */
export const lineTotal = (qty: number, unitCentavos: number) => {
  const v = Math.round(qty * unitCentavos * 1e6) / 1e6;
  return Math.sign(v) * Math.round(Math.abs(v));
};

const addDays = (iso: string, d: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

export function compareQuotes(lines: CompareLine[], quotes: CompareQuote[]): QuoteSummaryRow[] {
  return quotes.map((q) => {
    let items = 0;
    let priced = 0;
    let covered = 0;
    let inStock = 0;
    let alternatives = 0;
    let allAuthorised = true;
    let maxLead = 0;
    for (const l of lines) {
      const o = q.lines[l.id];
      if (!o || o.unitPriceCentavos === null) continue;
      priced++;
      items += lineTotal(l.qty, o.unitPriceCentavos);
      if (o.alternative) alternatives++;
      if (!o.authorised) allAuthorised = false;
      if (o.qtyAvailable >= l.qty) {
        inStock++;
        covered++;
      } else if (o.leadTimeDays !== null) {
        covered++;
        maxLead = Math.max(maxLead, o.leadTimeDays);
      }
    }
    const coversAll = covered === lines.length && lines.length > 0;
    return {
      quoteId: q.quoteId,
      supplierId: q.supplierId,
      itemsCentavos: items,
      landedCentavos: items + q.deliveryFeeCentavos,
      pricedLines: priced,
      coveredLines: covered,
      inStockLines: inStock,
      coversAll,
      fullDeliveryDate: coversAll ? addDays(q.deliveryDate, maxLead) : null,
      alternatives,
      allAuthorised: priced > 0 && allAuthorised,
    };
  });
}

/** Cheapest priced offer per line. Exact matches come first: an alternative is suggested only when
 * nobody offers the item asked for, since each alternative needs the buyer's confirmation.
 * Delivery fees are not split here; the buyer sees each supplier's fee before awarding. */
export function cheapestSplit(
  lines: CompareLine[],
  quotes: CompareQuote[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of lines) {
    const offers = quotes
      .map((q) => q.lines[l.id])
      .filter((o): o is CompareOffer => Boolean(o && o.unitPriceCentavos !== null));
    const exact = offers.filter((o) => !o.alternative);
    const pool = exact.length ? exact : offers;
    const best = pool.reduce<CompareOffer | null>(
      (b, o) => (!b || o.unitPriceCentavos! < b.unitPriceCentavos! ? o : b),
      null,
    );
    if (best) out[l.id] = best.quoteLineId;
  }
  return out;
}
