/**
 * Shop ranking (docs/trust.md: published factors, VServe ranked by the same rules).
 * `RankInput` deliberately has no seller identity: no company id, name, slug or "Sold by VServe".
 * rank.test.ts checks this.
 */
import type { MarketListing, SortKey } from './types';

export interface RankInput {
  /** Listing id, used only to map results back and to break exact ties. */
  key: string;
  inStock: boolean;
  priceCentavos: number;
  /** ₱ per W (panels), ₱ per usable kWh (batteries), else the price. */
  unitCentavos: number;
  leadTimeDays: number;
  sellerRating: number | null;
  sellerReviews: number;
}

/** ₱ per W for panels and ₱ per usable kWh for batteries, in centavos; null for other categories. */
export function unitPrice(l: Pick<MarketListing, 'category' | 'specs' | 'priceCentavos'>) {
  const n = (k: string) => (typeof l.specs[k] === 'number' ? (l.specs[k] as number) : 0);
  if (l.category === 'panel' && n('watts') > 0)
    return { centavos: l.priceCentavos / n('watts'), unit: 'W' as const };
  if (l.category === 'battery' && n('usable_kwh') > 0)
    return { centavos: l.priceCentavos / n('usable_kwh'), unit: 'kWh' as const };
  return null;
}

export function toRankInput(l: MarketListing): RankInput {
  return {
    key: l.listingId,
    inStock: l.stock > 0,
    priceCentavos: l.priceCentavos,
    unitCentavos: unitPrice(l)?.centavos ?? l.priceCentavos,
    leadTimeDays: l.leadTimeDays,
    sellerRating: l.seller.rating,
    sellerReviews: l.seller.reviews,
  };
}

/** Bayesian average, prior 4.0 with weight 5 (docs/trust.md). */
export const bayesRating = (avg: number | null, n: number) => (4 * 5 + (avg ?? 0) * n) / (5 + n);

type Cmp = (a: RankInput, b: RankInput) => number;
const by =
  (...fs: Cmp[]): Cmp =>
  (a, b) => {
    for (const f of fs) {
      const d = f(a, b);
      if (d) return d;
    }
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  };
const stock: Cmp = (a, b) => Number(b.inStock) - Number(a.inStock);
const unit: Cmp = (a, b) => a.unitCentavos - b.unitCentavos;
const price: Cmp = (a, b) => a.priceCentavos - b.priceCentavos;
const lead: Cmp = (a, b) => a.leadTimeDays - b.leadTimeDays;
const rating: Cmp = (a, b) =>
  bayesRating(b.sellerRating, b.sellerReviews) - bayesRating(a.sellerRating, a.sellerReviews);

const ORDER: Record<SortKey, Cmp> = {
  // In stock first, then the lowest ₱/W or ₱/kWh (price for other items), fastest delivery, seller rating.
  best: by(stock, unit, lead, rating),
  price: by(price, stock, lead),
  unit: by(unit, stock, lead),
  lead: by(stock, lead, unit),
  rating: by(rating, stock, unit),
};

export const WHY_THIS_ORDER =
  'Best match puts items in stock first, then the lowest price per watt (panels) or per usable kWh (batteries), then the fastest delivery, then the seller rating (average of reviews, starting from 4.0 until a seller has several). No seller pays to rank higher, and VServe’s own listings follow the same rules.';

/** Returns the listing keys in display order. */
export function rankListings(items: RankInput[], sort: SortKey = 'best'): string[] {
  return [...items].sort(ORDER[sort]).map((i) => i.key);
}

export function rankMarket(listings: MarketListing[], sort: SortKey = 'best'): MarketListing[] {
  const byKey = new Map(listings.map((l) => [l.listingId, l]));
  return rankListings(listings.map(toRankInput), sort).map((k) => byKey.get(k)!);
}
