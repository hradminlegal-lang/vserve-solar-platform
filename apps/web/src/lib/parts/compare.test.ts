import { describe, expect, it } from 'vitest';
import {
  cheapestSplit,
  compareQuotes,
  lineTotal,
  type CompareLine,
  type CompareQuote,
} from './compare';

const lines: CompareLine[] = [
  { id: 'l1', qty: 10 },
  { id: 'l2', qty: 1 },
  { id: 'l3', qty: 40.5 },
];
const q = (
  over: Partial<CompareQuote> & Pick<CompareQuote, 'quoteId' | 'lines'>,
): CompareQuote => ({
  supplierId: over.quoteId,
  deliveryFeeCentavos: 0,
  deliveryDate: '2027-01-05',
  ...over,
});
const s1 = q({
  quoteId: 's1',
  deliveryFeeCentavos: 150000,
  lines: {
    l1: {
      quoteLineId: 'a1',
      unitPriceCentavos: 700000,
      qtyAvailable: 10,
      leadTimeDays: null,
      alternative: null,
      authorised: true,
    },
    l2: {
      quoteLineId: 'a2',
      unitPriceCentavos: 4500000,
      qtyAvailable: 0,
      leadTimeDays: 7,
      alternative: null,
      authorised: true,
    },
    l3: {
      quoteLineId: 'a3',
      unitPriceCentavos: 4500,
      qtyAvailable: 100,
      leadTimeDays: null,
      alternative: null,
      authorised: false,
    },
  },
});
const s2 = q({
  quoteId: 's2',
  deliveryDate: '2027-01-03',
  lines: {
    l1: {
      quoteLineId: 'b1',
      unitPriceCentavos: 650000,
      qtyAvailable: 10,
      leadTimeDays: null,
      alternative: null,
      authorised: true,
    },
    l2: {
      quoteLineId: 'b2',
      unitPriceCentavos: 4200000,
      qtyAvailable: 1,
      leadTimeDays: null,
      alternative: 'Solis 5 kW',
      authorised: true,
    },
    l3: {
      quoteLineId: 'b3',
      unitPriceCentavos: null,
      qtyAvailable: 0,
      leadTimeDays: null,
      alternative: null,
      authorised: false,
    },
  },
});

describe('compareQuotes', () => {
  it('rounds each line to the centavo like the database', () => {
    expect(lineTotal(40.5, 4500)).toBe(182250);
    expect(lineTotal(2.5, 1)).toBe(3);
  });

  it('adds landed totals, coverage and the earliest complete delivery', () => {
    const [a, b] = compareQuotes(lines, [s1, s2]);
    expect(a).toMatchObject({
      quoteId: 's1',
      landedCentavos: 7000000 + 4500000 + 182250 + 150000,
      pricedLines: 3,
      coversAll: true,
      inStockLines: 2,
      // Inverter has a 7-day lead time: Jan 5 + 7 days.
      fullDeliveryDate: '2027-01-12',
      alternatives: 0,
      allAuthorised: false,
    });
    expect(b).toMatchObject({
      landedCentavos: 6500000 + 4200000,
      pricedLines: 2,
      coversAll: false,
      fullDeliveryDate: null,
      alternatives: 1,
    });
  });

  it('a line short of stock with no lead time does not count as covered', () => {
    const short = q({
      quoteId: 's3',
      lines: {
        l1: {
          quoteLineId: 'c1',
          unitPriceCentavos: 1,
          qtyAvailable: 3,
          leadTimeDays: null,
          alternative: null,
          authorised: true,
        },
      },
    });
    expect(compareQuotes([lines[0]!], [short])[0]).toMatchObject({
      coversAll: false,
      pricedLines: 1,
      coveredLines: 0,
    });
  });

  it('suggests the cheapest priced offer per line, without alternatives unless needed', () => {
    expect(cheapestSplit(lines, [s1, s2])).toEqual({ l1: 'b1', l2: 'a2', l3: 'a3' });
    const onlyAlt = q({ quoteId: 's4', lines: { l2: s2.lines.l2! } });
    expect(cheapestSplit([lines[1]!], [onlyAlt])).toEqual({ l2: 'b2' });
  });
});
