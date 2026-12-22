import { describe, expect, it } from 'vitest';
import { bayesRating, rankListings, rankMarket, toRankInput, unitPrice } from './rank';
import type { MarketListing } from './types';

const listing = (id: string, p: Partial<MarketListing> = {}): MarketListing => ({
  listingId: id,
  productId: `p-${id}`,
  category: 'panel',
  brand: 'Sun',
  model: 'S-600',
  specs: { watts: 600 },
  datasheetUrl: null,
  certifications: [],
  priceCentavos: 900_000,
  tiers: [],
  stock: 10,
  leadTimeDays: 3,
  warrantyYears: 12,
  shipsFrom: 'Cabuyao',
  returnsPolicy: 'Returns within 7 days if unopened.',
  seller: {
    id: `s-${id}`,
    name: `Seller ${id}`,
    slug: `s-${id}`,
    level: 'verified',
    rating: 4.5,
    reviews: 10,
  },
  soldByVserve: false,
  updatedAt: '2026-12-22T00:00:00Z',
  deliveryFeeCentavos: 0,
  pickupOk: false,
  ...p,
});

describe('ranking never reads seller identity (docs/trust.md)', () => {
  it('the ranking input has no seller identity fields', () => {
    const input = toRankInput(listing('a', { soldByVserve: true }));
    expect(Object.keys(input).sort()).toEqual(
      [
        'inStock',
        'key',
        'leadTimeDays',
        'priceCentavos',
        'sellerRating',
        'sellerReviews',
        'unitCentavos',
      ].sort(),
    );
    const text = JSON.stringify(input);
    expect(text).not.toContain('s-a');
    expect(text).not.toContain('Seller a');
    expect(text).not.toContain('soldByVserve');
  });

  it('changing who the seller is, or marking it as VServe, never changes the order', () => {
    const base = [
      listing('a', { priceCentavos: 960_000 }),
      listing('b', { priceCentavos: 900_000, leadTimeDays: 7 }),
      listing('c', { priceCentavos: 900_000, leadTimeDays: 2 }),
      listing('d', { stock: 0, priceCentavos: 800_000 }),
    ];
    const order = rankMarket(base).map((l) => l.listingId);
    for (let i = 0; i < base.length; i++) {
      const swapped = base.map((l, j) =>
        j === i
          ? {
              ...l,
              soldByVserve: true,
              seller: { ...l.seller, id: 'vserve', name: 'VServe Trading', slug: 'vserve' },
            }
          : l,
      );
      expect(rankMarket(swapped).map((l) => l.listingId)).toEqual(order);
    }
  });
});

describe('best match', () => {
  it('puts items in stock first, then ₱/W, then delivery time', () => {
    const order = rankMarket([
      listing('a', { priceCentavos: 960_000 }),
      listing('b', { priceCentavos: 900_000, leadTimeDays: 7 }),
      listing('c', { priceCentavos: 900_000, leadTimeDays: 2 }),
      listing('d', { stock: 0, priceCentavos: 800_000 }),
    ]).map((l) => l.listingId);
    expect(order).toEqual(['c', 'b', 'a', 'd']);
  });

  it('compares panels by price per watt, not by sticker price', () => {
    const order = rankMarket([
      listing('small', { priceCentavos: 500_000, specs: { watts: 400 } }), // ₱12.50/W
      listing('big', { priceCentavos: 660_000, specs: { watts: 600 } }), // ₱11.00/W
    ]).map((l) => l.listingId);
    expect(order).toEqual(['big', 'small']);
  });

  it('breaks exact ties by listing id only', () => {
    expect(rankListings(['z', 'a', 'm'].map((k) => toRankInput(listing(k))))).toEqual([
      'a',
      'm',
      'z',
    ]);
  });
});

describe('other sorts', () => {
  const items = [
    listing('cheap', {
      priceCentavos: 800_000,
      leadTimeDays: 10,
      seller: { ...listing('x').seller, rating: 3, reviews: 20 },
    }),
    listing('fast', {
      priceCentavos: 950_000,
      leadTimeDays: 1,
      seller: { ...listing('x').seller, rating: 5, reviews: 30 },
    }),
    listing('new', {
      priceCentavos: 900_000,
      leadTimeDays: 5,
      seller: { ...listing('x').seller, rating: null, reviews: 0 },
    }),
  ];
  it('price', () => expect(rankMarket(items, 'price').map((l) => l.listingId)[0]).toBe('cheap'));
  it('delivery', () => expect(rankMarket(items, 'lead').map((l) => l.listingId)[0]).toBe('fast'));
  it('rating uses the Bayesian average', () => {
    expect(rankMarket(items, 'rating').map((l) => l.listingId)).toEqual(['fast', 'new', 'cheap']);
    expect(bayesRating(null, 0)).toBe(4);
    expect(bayesRating(5, 5)).toBe(4.5);
  });
});

describe('unitPrice', () => {
  it('₱/W for panels, ₱/kWh for batteries, none for the rest', () => {
    expect(unitPrice({ category: 'panel', specs: { watts: 600 }, priceCentavos: 660_000 })).toEqual(
      {
        centavos: 1100,
        unit: 'W',
      },
    );
    expect(
      unitPrice({ category: 'battery', specs: { usable_kwh: 10 }, priceCentavos: 8_000_000 }),
    ).toEqual({ centavos: 800_000, unit: 'kWh' });
    expect(unitPrice({ category: 'cable', specs: {}, priceCentavos: 4500 })).toBeNull();
  });
});
