/** Quote lines and totals. No I/O: the server actions call these with data they loaded. */
import { type BomLine, type CalcConfig, DEFAULT_CONFIG, quoteTotals } from '@vserve/calc';
import type { VersionDetail } from '../studio/service';
import type {
  OptionTotals,
  PriceItem,
  QuoteFields,
  QuoteLine,
  QuoteLineInput,
  SystemType,
} from './types';

export const itemKey = (name: string) => `item:${name.trim().toLowerCase().slice(0, 120)}`;

/** Price list key for a parts-list line. */
export function matchKeyFor(line: BomLine, v: Pick<VersionDetail, 'content' | 'battery'>): string {
  if (line.key === 'panel' && v.content.panelModelId) return `product:${v.content.panelModelId}`;
  if (line.key.startsWith('inverter:')) return `product:${line.key.slice(9)}`;
  if (line.key === 'battery' && v.battery) return `product:${v.battery.product_id}`;
  if (line.key.startsWith('rule:')) return line.key;
  return itemKey(line.item);
}

/** Lines that every quote carries (docs/quotes-proposals.md), when the parts list has none. */
export const STANDARD_LINES = [
  { item: 'Labour and installation', category: 'labour' },
  { item: 'Permits', category: null },
  { item: 'Net-metering processing', category: null },
  { item: 'Delivery', category: null },
] as const;

export function linesFromVersion(
  v: Pick<VersionDetail, 'bom' | 'content' | 'battery'>,
  prices: Map<string, PriceItem>,
): QuoteLineInput[] {
  const lines: QuoteLineInput[] = v.bom
    .filter((l) => l.qty !== null && l.qty > 0)
    .map((l) => {
      const matchKey = matchKeyFor(l, v);
      return {
        key: l.key,
        matchKey,
        item: l.item,
        unit: l.unit,
        qty: l.qty!,
        unitCostCentavos: prices.get(matchKey)?.unitCostCentavos ?? null,
        battery: l.key === 'battery',
      };
    });
  const hasLabour = v.bom.some((l) => l.category === 'labour');
  for (const s of STANDARD_LINES) {
    if (s.category === 'labour' && hasLabour) continue;
    const matchKey = itemKey(s.item);
    lines.push({
      key: `std:${s.item.toLowerCase().replace(/\W+/g, '-')}`,
      matchKey,
      item: s.item,
      unit: prices.get(matchKey)?.unit ?? 'lot',
      qty: 1,
      unitCostCentavos: prices.get(matchKey)?.unitCostCentavos ?? null,
      battery: false,
    });
  }
  return lines;
}

/** Re-reads every line's cost from the price list (used when a quote is revised). */
export const refreshCosts = (lines: QuoteLineInput[], prices: Map<string, PriceItem>) =>
  lines.map((l) => ({
    ...l,
    unitCostCentavos: prices.get(l.matchKey)?.unitCostCentavos ?? l.unitCostCentavos,
  }));

export function priceOption(
  lines: QuoteLineInput[],
  marginPct: number,
  vat: boolean,
  kwp: number,
  discountCentavos: number,
  c: CalcConfig = DEFAULT_CONFIG,
): { lines: QuoteLine[]; totals: OptionTotals } {
  const t = quoteTotals(
    {
      lines: lines.map((l) => ({ key: l.key, qty: l.qty, unitCostCentavos: l.unitCostCentavos })),
      marginPct,
      vat,
      kwp,
      discountCentavos,
      batteryKeys: lines.filter((l) => l.battery).map((l) => l.key),
    },
    c,
  );
  return {
    lines: lines.map((l, i) => ({
      ...l,
      unitPriceCentavos: t.lines[i]!.unitPriceCentavos,
      lineTotalCentavos: t.lines[i]!.lineTotalCentavos,
    })),
    totals: {
      kwp,
      costCentavos: t.costCentavos,
      priceExVatCentavos: t.priceExVatCentavos,
      vatCentavos: t.vatCentavos,
      totalCentavos: t.totalCentavos,
      batteryCentavos: t.batteryCentavos,
      perKwpCentavos: t.perKwpCentavos,
      flag: t.flag,
      missingCosts: t.missingCost.length,
    },
  };
}

/** The 12 documentation items of docs/quote-format.md that a quote has in writing. */
export function documentationItems(
  f: QuoteFields,
  o: { systemType: SystemType; lines: Pick<QuoteLine, 'key' | 'battery'>[] },
): { label: string; done: boolean }[] {
  const has = (p: (l: Pick<QuoteLine, 'key' | 'battery'>) => boolean) => o.lines.some(p);
  return [
    { label: 'Panel brand and model', done: has((l) => l.key === 'panel') },
    { label: 'Panel count and wattage', done: has((l) => l.key === 'panel') },
    { label: 'Inverter brand and model', done: has((l) => l.key.startsWith('inverter:')) },
    {
      label: 'Battery brand, model and kWh',
      done: o.systemType === 'grid_tied' || has((l) => l.battery),
    },
    { label: 'Mounting system', done: f.mounting.trim().length > 0 },
    { label: 'Protection and wiring', done: f.protection.trim().length > 0 },
    { label: 'Labour and installation days', done: f.labourDays !== null },
    {
      label: 'Permits and net-metering processing',
      done:
        f.permitsIncluded !== '' && (f.permitsIncluded === 'no' || f.permitsFiledBy.trim() !== ''),
    },
    { label: 'Panel product warranty', done: f.panelWarrantyYears !== null },
    { label: 'Panel performance warranty', done: f.panelPerformanceWarranty.trim().length > 0 },
    { label: 'Inverter warranty', done: f.inverterWarrantyYears !== null },
    { label: 'Workmanship warranty', done: f.workmanshipWarrantyYears !== null },
  ];
}
