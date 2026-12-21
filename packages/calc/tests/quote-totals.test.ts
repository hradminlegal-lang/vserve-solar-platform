import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, milestoneAmounts, quoteMargin, quoteTotals } from '../src/index';

describe('quoteTotals (centavos)', () => {
  it('matches quoteMargin on the same costs', () => {
    // 9 panels × ₱6,000, inverter ₱45,000, mounting ₱1,500/panel, BOS ₱12,000, labour ₱8,000/kWp, permits ₱15,000.
    const m = quoteMargin({
      panels: 9,
      panelCost: 6000,
      inverterCost: 45000,
      mountingPerPanel: 1500,
      bosCost: 12000,
      labourPerKwp: 8000,
      permitsCost: 15000,
      marginPct: 25,
      vat: true,
    });
    const t = quoteTotals({
      lines: [
        { key: 'panel', qty: 9, unitCostCentavos: 600000 },
        { key: 'inverter', qty: 1, unitCostCentavos: 4500000 },
        { key: 'mount', qty: 9, unitCostCentavos: 150000 },
        { key: 'bos', qty: 1, unitCostCentavos: 1200000 },
        { key: 'labour', qty: 5.4, unitCostCentavos: 800000 },
        { key: 'permits', qty: 1, unitCostCentavos: 1500000 },
      ],
      marginPct: 25,
      vat: true,
      kwp: 5.4,
      discountCentavos: 0,
      batteryKeys: [],
    });
    expect(t.costCentavos).toBe(Math.round(m.cost * 100));
    expect(Math.abs(t.totalCentavos - m.price * 100)).toBeLessThan(100);
    expect(Math.abs(t.perKwpCentavos - m.perKwp * 100)).toBeLessThan(100);
    expect(t.flag).toBe(m.flag);
    expect(Number.isInteger(t.totalCentavos)).toBe(true);
  });

  it('adds VAT only when registered, takes the discount before VAT, and splits out the battery', () => {
    const base = {
      lines: [
        { key: 'a', qty: 2, unitCostCentavos: 7500 },
        { key: 'bat', qty: 1, unitCostCentavos: 10000 },
      ],
      marginPct: 20,
      kwp: 1,
      discountCentavos: 1000,
      batteryKeys: ['bat'],
    };
    const noVat = quoteTotals({ ...base, vat: false });
    expect(noVat.lines).toEqual([
      { key: 'a', unitPriceCentavos: 9375, lineTotalCentavos: 18750 },
      { key: 'bat', unitPriceCentavos: 12500, lineTotalCentavos: 12500 },
    ]);
    expect(noVat.priceExVatCentavos).toBe(30250);
    expect(noVat.vatCentavos).toBe(0);
    expect(noVat.totalCentavos).toBe(30250);
    expect(noVat.grossProfitCentavos).toBe(30250 - 25000);
    expect(noVat.batteryCentavos).toBe(12500);
    const vat = quoteTotals({ ...base, vat: true });
    expect(vat.vatCentavos).toBe(3630);
    expect(vat.totalCentavos).toBe(33880);
    expect(vat.batteryCentavos).toBe(14000);
  });

  it('lists lines with no cost yet and caps the margin at 95%', () => {
    const t = quoteTotals({
      lines: [
        { key: 'a', qty: 1, unitCostCentavos: null },
        { key: 'b', qty: 1, unitCostCentavos: 100 },
      ],
      marginPct: 99,
      vat: false,
      kwp: 0,
      discountCentavos: 0,
      batteryKeys: [],
    });
    expect(t.missingCost).toEqual(['a']);
    expect(t.lines[1]!.unitPriceCentavos).toBe(2000);
    expect(t.perKwpCentavos).toBe(0);
    expect(t.flag).toBe('below_range');
  });

  it('flags price per kWp against the configured range', () => {
    const run = (cost: number) =>
      quoteTotals({
        lines: [{ key: 'x', qty: 1, unitCostCentavos: cost }],
        marginPct: 0,
        vat: false,
        kwp: 1,
        discountCentavos: 0,
        batteryKeys: [],
      }).flag;
    expect(run(DEFAULT_CONFIG.priceLowPerKwp * 100 - 1)).toBe('below_range');
    expect(run(DEFAULT_CONFIG.priceLowPerKwp * 100)).toBe('in_range');
    expect(run(DEFAULT_CONFIG.priceHighPerKwp * 100 + 1)).toBe('above_range');
  });
});

describe('milestoneAmounts', () => {
  it('splits the total exactly, the last milestone taking the rounding', () => {
    expect(milestoneAmounts(100001, [30, 60, 10])).toEqual([30000, 60000, 10001]);
    expect(milestoneAmounts(333, [33.3, 33.3, 33.4]).reduce((a, b) => a + b, 0)).toBe(333);
  });
  it('rejects milestones that do not add up to 100%', () => {
    expect(() => milestoneAmounts(1000, [50, 40])).toThrow();
  });
});
