import { billToSystem } from '@vserve/calc';
import { defaultsFor } from '../calculators';
import type { CalcSettings } from '../settings';
import { BILL_MAX, BILL_MIN, BILL_STEP, type BillEstimate } from './slider';

/**
 * One estimate for every stop of the bill slider, worked out on the server. The browser only picks
 * a row, so no formula or price runs in client code.
 */
export function billEstimates(s: CalcSettings): BillEstimate[] {
  const d = defaultsFor('bill', s);
  const rows: BillEstimate[] = [];
  for (let bill = BILL_MIN; bill <= BILL_MAX; bill += BILL_STEP) {
    const r = billToSystem(
      { monthlyBillPhp: bill, daytimeSharePct: d.daytime!, offsetPct: d.offset! },
      s.config,
    );
    rows.push({
      bill,
      usageKwh: r.usageKwh,
      panels: r.panels,
      kwp: r.kwp,
      roofM2: r.roofAreaM2,
      savings: r.savingsPhp,
      priceLow: r.priceLow,
      priceHigh: r.priceHigh,
      yearsLow: r.paybackYearsLow,
      yearsHigh: r.paybackYearsHigh,
    });
  }
  return rows;
}

export function assumptionsLine(s: CalcSettings): string {
  const peso = (n: number) => `₱${n.toLocaleString('en-PH')}`;
  return `₱${s.config.ratePhpPerKwh.toFixed(2)} per kWh and ${peso(s.config.priceLowPerKwp)} to ${peso(s.config.priceHighPerKwp)} per kWp`;
}
