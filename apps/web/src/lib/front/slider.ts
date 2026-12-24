/** Bill slider stops. Shared by the server (estimates) and the browser (the slider). */
export const BILL_MIN = 1500;
export const BILL_MAX = 25_000;
export const BILL_STEP = 500;
export const BILL_START = 6000;
export const QUICK_BILLS = [3000, 6000, 10_000, 15_000] as const;

export interface BillEstimate {
  bill: number;
  usageKwh: number;
  panels: number;
  kwp: number;
  roofM2: number;
  savings: number;
  priceLow: number;
  priceHigh: number;
  yearsLow: number | null;
  yearsHigh: number | null;
}

/** The row for a bill, moved to the nearest stop and kept inside the slider. */
export function estimateFor(rows: BillEstimate[], bill: number): BillEstimate {
  const i = Math.round((Math.min(BILL_MAX, Math.max(BILL_MIN, bill)) - BILL_MIN) / BILL_STEP);
  return rows[i]!;
}
