/**
 * Builds supabase/demo/workspace.sql: leads, designs, quotes and projects for the sample installer
 * "Demo Rooftop Solar", with the same code the app uses, so every number adds up. To rebuild it after a
 * change: `npx vitest run src/lib/demo-workspace.test.ts -u`.
 */
import { fillPlane } from '@vserve/calc';
import { parsePvwatts } from '@fn/_shared/energy';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { linesFromVersion, priceOption } from './quotes/pricing';
import { buildSnapshot } from './quotes/snapshot';
import { AssumptionsSchema, type PriceItem, type Quote, QuoteFieldsSchema } from './quotes/types';
import { SEED_SETTINGS } from './settings';
import { type Content, emptyElectrical, emptyParts, type Equipment } from './studio/content';
import { layoutPlan, versionDiagram } from './studio/drawings';
import { checkElectrical, resolveElectrical } from './studio/electrical';
import { buildEnergyReport } from './studio/energy';
import { partsList } from './studio/parts';
import { SHADING_METHOD, type VersionDetail } from './studio/service';
import pvwatts from './studio/__fixtures__/pvwatts-manila-hourly.json';

const seed = readFileSync(new URL('../../../../supabase/demo/seed.sql', import.meta.url), 'utf8');
const specs = (model: string) =>
  JSON.parse(seed.match(new RegExp(`'Demo', '${model}', '(\\{.*\\})'\\)`))![1]!);
// Stand-ins for the product ids, swapped for the real ones when the SQL runs.
const ID = {
  panel: '00000000-0000-4000-8000-0000000000a1',
  grid: '00000000-0000-4000-8000-0000000000a2',
  hybrid: '00000000-0000-4000-8000-0000000000a3',
  battery: '00000000-0000-4000-8000-0000000000a4',
};
const NAME = {
  panel: 'Panel 585 N-type',
  grid: 'Grid-tied 5 kW',
  hybrid: 'Hybrid 5 kW',
  battery: 'LFP battery 5 kWh',
};
const item = (k: keyof typeof ID) => ({
  id: ID[k],
  companyId: null,
  brand: 'Demo',
  model: NAME[k],
  specs: specs(NAME[k]),
});
const p = specs(NAME.panel);
const eq: Equipment = {
  panels: [{ ...item('panel'), watts: p.watts, widthM: p.width_m, heightM: p.height_m }],
  inverters: [item('grid'), item('hybrid')],
  batteries: [item('battery')],
};
const panel = eq.panels[0]!;
const RULES = [
  ['Aluminium rail 4.2 m', 'mounting', 'per_panel', 0.55, 'pc', 115000],
  ['L-foot set for metal roof', 'mounting', 'per_panel', 2, 'set', 18500],
  ['DC breaker 25 A', 'protection', 'per_string', 1, 'pc', 98000],
  ['DC surge protector', 'protection', 'per_design', 1, 'pc', 135000],
  ['AC breaker 40 A', 'protection', 'per_design', 1, 'pc', 65000],
  ['Earthing set', 'earthing', 'per_design', 1, 'set', 350000],
  ['Labour and installation', 'labour', 'per_kwp', 1, 'kWp', 1500000],
] as const;
const ruleId = (i: number) => `00000000-0000-4000-8000-0000000000b${i}`;
const COST: Record<string, number> = {
  [ID.panel]: 635000,
  [ID.grid]: 2850000,
  [ID.hybrid]: 4690000,
  [ID.battery]: 5400000,
};
const EXTRA = [
  ['Permits', 500000],
  ['Net-metering processing', 800000],
  ['Delivery', 300000],
] as const;
const SITE = { lat: 14.6, lng: 120.98 };
const AT = '2026-12-24T00:00:00.000Z';
const q3 = (n: number) => Math.round(n * 1000) / 1000;

const prices = new Map<string, PriceItem>();
const price = (matchKey: string, name: string, unit: string, unitCostCentavos: number) =>
  prices.set(matchKey, { matchKey, item: name, unit, unitCostCentavos });
for (const k of ['panel', 'grid', 'hybrid', 'battery'] as const)
  price(`product:${ID[k]}`, `Demo ${NAME[k]}`, 'pc', COST[ID[k]]!);
RULES.forEach((r, i) => price(`rule:${ruleId(i)}`, r[0], r[4], r[5]));
for (const [n, c] of EXTRA) price(`item:${n.toLowerCase()}`, n, 'lot', c);

function design(kind: 'grid' | 'hybrid') {
  const plane = {
    id: 'south',
    name: 'South side',
    polygon: [
      { x: 0, y: 0 },
      { x: 7, y: 0 },
      { x: 7, y: 5.8 },
      { x: 0, y: 5.8 },
    ],
    pitchDeg: 15,
    azimuthDeg: 180,
    setbacks: { edgeM: 0.4, ridgeM: 0.6 },
    orientation: 'portrait' as const,
    source: 'manual' as const,
  };
  const panels = fillPlane(plane, panel, [], 0.02).panels.map((x) => ({
    ...x,
    x: q3(x.x),
    y: q3(x.y),
  }));
  const content: Content = {
    roofPlanes: [plane],
    obstructions: [],
    panelModelId: ID.panel,
    panels,
    gapM: 0.02,
    electrical: {
      ...emptyElectrical(),
      inverterIds: [ID[kind]],
      batteryId: kind === 'hybrid' ? ID.battery : null,
      strings:
        kind === 'grid'
          ? [{ inverter: 0, mppt: 0, panelsInSeries: 10, parallel: 1 }]
          : [0, 1].map((mppt) => ({ inverter: 0, mppt, panelsInSeries: 5, parallel: 1 })),
      tMinC: 18,
      tHotC: 70,
      dcRun: { lengthM: 15, areaMm2: 4 },
      acRun: { lengthM: 10, areaMm2: 8 },
      dropTargetDcPct: 2,
      dropTargetAcPct: 2,
    },
    parts: { ...emptyParts(), roofType: 'metal' },
  };
  const energy = buildEnergyReport({
    content,
    panel,
    response: {
      site: { ...SITE, lossesPct: 14 },
      planes: [{ id: 'south', profile: parsePvwatts(pvwatts, AT), cached: true }],
    } as Parameters<typeof buildEnergyReport>[0]['response'],
    usageMonthlyKwh: 700,
    daytimeSharePct: 45,
    now: AT,
  });
  const r = resolveElectrical(content, eq)!;
  const saved = ({ id, brand, model, specs: s }: ReturnType<typeof item>) => ({
    product_id: id,
    brand,
    model,
    specs: s,
  });
  const bom = partsList(
    content,
    eq,
    RULES.map(([name, category, basis, qtyPer, unit], i) => ({
      id: ruleId(i),
      item: name,
      category,
      basis,
      qtyPer,
      roofType: null,
      unit,
      roundUp: basis === 'per_panel',
    })),
  ).lines;
  const v = {
    version: 1,
    createdAt: AT,
    content,
    inverters: r.inverters.map((x) => saved(x as never)),
    battery: r.battery ? saved(r.battery as never) : null,
    strings: content.electrical.strings,
    warnings: checkElectrical(content, eq)!.warnings,
    overrides: [],
    bom,
    energy,
    signedOff: { at: AT, prcNo: 'DEMO-0000' },
  } as unknown as VersionDetail;
  const kwp = (panels.length * panel.watts) / 1000;
  const systemType = kind === 'grid' ? ('grid_tied' as const) : ('hybrid' as const);
  const priced = priceOption(linesFromVersion(v, prices), 20, true, kwp, 0, SEED_SETTINGS.config);
  return { kind, content, v, kwp, energy, systemType, priced };
}

const fields = QuoteFieldsSchema.parse({
  mounting: 'Aluminium rails and L-feet with rubber seals, for a metal roof',
  protection: 'DC breaker, DC surge protector and AC breaker',
  labourDays: 3,
  permitsIncluded: 'yes',
  permitsFiledBy: 'Demo Rooftop Solar',
  panelWarrantyYears: 12,
  panelPerformanceWarranty: '25 years',
  inverterWarrantyYears: 5,
  workmanshipWarrantyYears: 2,
});
const milestones = [
  { label: 'Contract signing', pct: 30 },
  { label: 'Delivery of materials', pct: 60 },
  { label: 'Testing and turnover', pct: 10 },
];
const sql = (v: unknown) => `$j$${JSON.stringify(v)}$j$::jsonb`;

it('builds the sample workspace', async () => {
  const both = [design('grid'), design('hybrid')];
  for (const d of both) {
    expect(d.content.panels).toHaveLength(10);
    // Clean designs only: nothing to override before "Ready for quote".
    expect(d.v.warnings).toEqual([]);
    expect(d.priced.totals.missingCosts).toBe(0);
  }
  const snap = buildSnapshot({
    quote: {
      version: 1,
      validUntil: '__VALID__',
      vat: true,
      milestones,
      fields,
      notes: 'Sample proposal. Nothing here is a real offer.',
      assumptions: AssumptionsSchema.parse({}),
    } as Pick<Quote, 'version' | 'validUntil' | 'vat' | 'milestones' | 'fields' | 'notes'> & {
      assumptions: Quote['assumptions'];
    },
    options: both.map((d, i) => ({
      position: i + 1,
      name: d.kind === 'grid' ? 'Grid-tied' : 'With battery',
      systemType: d.systemType,
      kwp: d.kwp,
      panelCount: 10,
      totalCentavos: d.priced.totals.totalCentavos,
      batteryCentavos: d.priced.totals.batteryCentavos,
      lines: d.priced.lines.map((l) => ({ item: l.item, qty: l.qty, unit: l.unit })),
      layoutSvg: '__LAYOUT__',
      energy: d.energy,
    })),
    company: {
      name: 'Demo Rooftop Solar',
      slug: 'demo-rooftop-solar',
      level: 'verified',
      engineer: { name: 'Demo Engineer', prcNo: 'DEMO-0000' },
    },
    customer: { name: '__NAME__', place: 'Manila' },
    equipment: [
      ['Panels', NAME.panel, '585 W'],
      ['Inverter', NAME.grid, '5 kW grid-tied'],
      ['Inverter', NAME.hybrid, '5 kW hybrid'],
      ['Battery', NAME.battery, '4.6 kWh usable'],
    ].map(([kind, name, detail]) => ({
      kind: kind!,
      name: `Demo ${name}`,
      detail: detail!,
      datasheetUrl: null,
    })),
    settings: SEED_SETTINGS,
    issuedOn: '__TODAY__',
  });
  const version = (d: (typeof both)[number]) => ({
    roof_planes: d.content.roofPlanes,
    obstructions: [],
    panel_model_id: ID.panel,
    panels: d.content.panels,
    settings: { gapM: 0.02 },
    data_sources: {
      roof: 'manual drawing',
      imagery: 'none yet',
      energy: d.energy.sources,
      shading: SHADING_METHOD,
    },
    energy: { ...d.energy, panelLossPct: undefined },
    shading: { method: SHADING_METHOD, panelLossPct: d.energy.panelLossPct },
    inverters: d.v.inverters,
    battery: d.v.battery,
    strings: d.v.strings,
    warnings: [],
    overrides: [],
    bom: d.v.bom,
    panel_count: 10,
    kwp: d.kwp,
  });
  const template = readFileSync(
    new URL('../../../../supabase/demo/workspace.template.sql', import.meta.url),
    'utf8',
  );
  const fill: Record<string, string> = {
    CONTENT_GRID: sql(both[0]!.content),
    ELECTRICAL_HYBRID: sql(both[1]!.content.electrical),
    VERSION_GRID: sql(version(both[0]!)),
    // Only what differs from the grid-tied version.
    VERSION_HYBRID: sql(
      (({ inverters, battery, strings, bom }) => ({ inverters, battery, strings, bom }))(
        version(both[1]!),
      ),
    ),
    OPTIONS: sql(
      both.map((d) => ({ system_type: d.systemType, lines: d.priced.lines, ...d.priced.totals })),
    ),
    SNAPSHOT: sql(snap),
    LAYOUT: `$j$${layoutPlan(both[0]!.content, panel)}$j$`,
    SLD: `$j$${versionDiagram(both[0]!.v, panel)}$j$`,
    PRICES: sql([...prices.values()]),
    RULES: sql(
      RULES.map(([name, category, basis, qty, unit], i) => ({
        id: ruleId(i),
        item: name,
        category,
        basis,
        qty,
        unit,
        round: basis === 'per_panel',
      })),
    ),
  };
  const out = template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!fill[k]) throw new Error(`nothing for ${k}`);
    return fill[k]!;
  });
  await expect(out).toMatchFileSnapshot('../../../../supabase/demo/workspace.sql');
});
