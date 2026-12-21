import { DEFAULT_CONFIG } from '@vserve/calc';
import { describe, expect, it } from 'vitest';
import { SEED_SETTINGS } from '../settings';
import { emptyElectrical, emptyParts } from '../studio/content';
import type { VersionDetail } from '../studio/service';
import { documentationItems, linesFromVersion, priceOption, refreshCosts } from './pricing';
import { buildSnapshot } from './snapshot';
import { emptyFields, type PriceItem } from './types';

const version: Pick<VersionDetail, 'bom' | 'content' | 'battery'> = {
  content: {
    roofPlanes: [],
    obstructions: [],
    panelModelId: '00000000-0000-4000-8000-00000000000p'.replace('p', '1'),
    panels: [],
    gapM: 0.02,
    electrical: emptyElectrical(),
    parts: emptyParts(),
  },
  battery: null,
  bom: [
    {
      key: 'panel',
      item: 'Test TP-600 (600 W)',
      category: 'equipment',
      qty: 9,
      unit: 'pc',
      source: 'design',
      edited: false,
    },
    {
      key: 'inverter:inv1',
      item: 'Test TI-5 (5 kW)',
      category: 'equipment',
      qty: 1,
      unit: 'pc',
      source: 'design',
      edited: false,
    },
    {
      key: 'rule:r1',
      item: 'Mid clamp',
      category: 'mounting',
      qty: 18,
      unit: 'pc',
      source: 'rule',
      edited: false,
    },
    {
      key: 'rule:r2',
      item: 'PV cable',
      category: 'cable',
      qty: null,
      unit: 'm',
      source: 'rule',
      edited: false,
      needs: 'dc_length',
    },
    {
      key: 'manual:1',
      item: 'Cable ties',
      category: 'other',
      qty: 100,
      unit: 'pc',
      source: 'manual',
      edited: true,
    },
  ],
};
const prices = new Map<string, PriceItem>([
  [
    'product:00000000-0000-4000-8000-000000000001',
    { matchKey: 'x', item: 'P', unit: 'pc', unitCostCentavos: 600000 },
  ],
  ['rule:r1', { matchKey: 'rule:r1', item: 'Mid clamp', unit: 'pc', unitCostCentavos: 5000 }],
  [
    'item:permits',
    { matchKey: 'item:permits', item: 'Permits', unit: 'lot', unitCostCentavos: 1500000 },
  ],
]);

describe('quote lines from a signed design', () => {
  it('maps parts-list lines to price list keys and adds the standard lines', () => {
    const lines = linesFromVersion(version, prices);
    expect(lines.map((l) => [l.key, l.matchKey, l.qty, l.unitCostCentavos])).toEqual([
      ['panel', 'product:00000000-0000-4000-8000-000000000001', 9, 600000],
      ['inverter:inv1', 'product:inv1', 1, null],
      ['rule:r1', 'rule:r1', 18, 5000],
      ['manual:1', 'item:cable ties', 100, null],
      ['std:labour-and-installation', 'item:labour and installation', 1, null],
      ['std:permits', 'item:permits', 1, 1500000],
      ['std:net-metering-processing', 'item:net-metering processing', 1, null],
      ['std:delivery', 'item:delivery', 1, null],
    ]);
  });

  it('skips the standard labour line when the parts list has labour', () => {
    const v = {
      ...version,
      bom: [
        ...version.bom,
        {
          key: 'rule:l',
          item: 'Install',
          category: 'labour' as const,
          qty: 5.4,
          unit: 'kWp',
          source: 'rule' as const,
          edited: false,
        },
      ],
    };
    expect(linesFromVersion(v, prices).some((l) => l.key === 'std:labour-and-installation')).toBe(
      false,
    );
  });

  it('re-reads costs when a quote is revised', () => {
    const lines = linesFromVersion(version, new Map());
    expect(refreshCosts(lines, prices).find((l) => l.key === 'rule:r1')!.unitCostCentavos).toBe(
      5000,
    );
  });

  it('prices an option and counts lines without a cost', () => {
    const p = priceOption(linesFromVersion(version, prices), 20, true, 5.4, 0, DEFAULT_CONFIG);
    expect(p.totals.missingCosts).toBe(5);
    expect(p.lines[0]!.unitPriceCentavos).toBe(750000);
  });
});

describe('documentation items', () => {
  it('counts the 12 items, with the battery counted for grid-tied quotes', () => {
    const lines = [
      { key: 'panel', battery: false },
      { key: 'inverter:x', battery: false },
    ];
    const empty = documentationItems(emptyFields(), { systemType: 'grid_tied', lines });
    expect(empty).toHaveLength(12);
    expect(empty.filter((x) => x.done)).toHaveLength(4);
    const hybrid = documentationItems(emptyFields(), { systemType: 'hybrid', lines });
    expect(hybrid.filter((x) => x.done)).toHaveLength(3);
    const full = documentationItems(
      {
        mounting: 'Rails',
        protection: 'SPD',
        labourDays: 2,
        permitsIncluded: 'yes',
        permitsFiledBy: 'Us',
        panelWarrantyYears: 12,
        panelPerformanceWarranty: '80% at 25 years',
        inverterWarrantyYears: 10,
        workmanshipWarrantyYears: 2,
      },
      { systemType: 'grid_tied', lines },
    );
    expect(full.every((x) => x.done)).toBe(true);
  });
});

describe('proposal snapshot', () => {
  const snap = buildSnapshot({
    quote: {
      version: 1,
      validUntil: '2027-01-15',
      vat: true,
      milestones: [
        { label: 'On contract', pct: 30 },
        { label: 'On delivery', pct: 70 },
      ],
      fields: emptyFields(),
      notes: '',
      assumptions: { omPhpPerYear: null, inverterReplaceYear: null, inverterReplacePhp: null },
    },
    options: [
      {
        position: 1,
        name: 'Grid-tied',
        systemType: 'grid_tied',
        kwp: 5.4,
        panelCount: 9,
        totalCentavos: 30000000,
        batteryCentavos: 0,
        lines: [{ item: 'Panels', qty: 9, unit: 'pc' }],
        layoutSvg: null,
        energy: null,
      },
    ],
    company: { name: 'Alpha', slug: 'alpha', level: 'basic', engineer: null },
    customer: { name: 'Rosa', place: null },
    equipment: [],
    settings: SEED_SETTINGS,
    issuedOn: '2026-12-21',
  });
  it('splits the payment exactly and lists what is not included', () => {
    expect(snap.options[0]!.milestones.map((m) => m.amountCentavos)).toEqual([9000000, 21000000]);
    expect(snap.assumptionsNotIncluded).toEqual(['upkeep (O&M)', 'inverter replacement']);
    expect(snap.options[0]!.savings).toBeNull();
  });
  it('has no cost or margin anywhere', () => {
    expect(JSON.stringify(snap)).not.toMatch(/cost|margin/i);
  });
});
