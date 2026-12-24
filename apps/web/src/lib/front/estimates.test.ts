import { billToSystem } from '@vserve/calc';
import { describe, expect, it } from 'vitest';
import { SEED_SETTINGS } from '../settings';
import { assumptionsLine, billEstimates, usageEstimate } from './estimates';
import { BILL_MAX, BILL_MIN, estimateFor } from './slider';

const rows = billEstimates(SEED_SETTINGS);

describe('bill slider estimates', () => {
  it('has one row for each stop, from the calculator engine', () => {
    expect(rows[0]!.bill).toBe(BILL_MIN);
    expect(rows.at(-1)!.bill).toBe(BILL_MAX);
    const r = billToSystem(
      { monthlyBillPhp: 6000, daytimeSharePct: 60, offsetPct: 80 },
      SEED_SETTINGS.config,
    );
    expect(estimateFor(rows, 6000)).toMatchObject({
      bill: 6000,
      panels: r.panels,
      savings: r.savingsPhp,
      priceLow: r.priceLow,
    });
  });
  it('shows the approved mockup numbers for a 6,000 peso bill', () => {
    const r = estimateFor(rows, 6000);
    expect(r.panels).toBe(5);
    expect(Math.round(r.savings)).toBe(4265);
    expect([r.priceLow, r.priceHigh]).toEqual([150_000, 210_000]);
  });
  it('keeps odd and out-of-range bills on the slider', () => {
    expect(estimateFor(rows, 0).bill).toBe(BILL_MIN);
    expect(estimateFor(rows, 6240).bill).toBe(6000);
    expect(estimateFor(rows, 99_999).bill).toBe(BILL_MAX);
  });
  it('names the rate and price range from settings', () => {
    expect(assumptionsLine(SEED_SETTINGS)).toBe('₱15.06 per kWh and ₱50,000 to ₱70,000 per kWp');
  });
});

describe('usageEstimate', () => {
  it('gives back the numbers of the bill the person picked, for every stop', () => {
    for (const row of billEstimates(SEED_SETTINGS)) {
      const kwh = Math.round(row.bill / SEED_SETTINGS.config.ratePhpPerKwh);
      expect(usageEstimate(kwh, SEED_SETTINGS)).toEqual(row);
    }
  });
});
