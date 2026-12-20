import type { ElectricalWarningCode } from '@vserve/calc';
import { describe, expect, it } from 'vitest';
import { type Content, emptyElectrical, emptyParts, type Equipment, readContent } from './content';
import { checkElectrical, openWarnings, resolveElectrical, warningText } from './electrical';

const PANEL_ID = '00000000-0000-4000-8000-000000000001';
const INV_ID = '00000000-0000-4000-8000-000000000002';
const eq: Equipment = {
  panels: [
    {
      id: PANEL_ID,
      companyId: 'c',
      brand: 'T',
      model: 'P600',
      watts: 600,
      widthM: 1.134,
      heightM: 2.382,
      specs: {
        watts: 600,
        width_m: 1.134,
        height_m: 2.382,
        voc_v: 52.6,
        isc_a: 14.6,
        vmp_v: 44.2,
        imp_a: 13.6,
        temp_coeff_pmax_pct: -0.29,
        temp_coeff_voc_pct: -0.25,
        max_system_voltage_v: 1500,
        max_series_fuse_a: 25,
      },
    },
  ],
  inverters: [
    {
      id: INV_ID,
      companyId: 'c',
      brand: 'T',
      model: 'I5',
      specs: {
        type: 'grid_tied',
        ac_kw: 5,
        phases: 1,
        ac_voltage_v: 230,
        max_dc_v: 600,
        mppt_count: 2,
        mppt_low_v: 90,
        mppt_high_v: 550,
        max_isc_per_mppt_a: 20,
        strings_per_mppt: 1,
      },
    },
  ],
  batteries: [],
};
const plane = {
  id: 'p1',
  name: 'S',
  polygon: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 5 },
    { x: 0, y: 5 },
  ],
  pitchDeg: 20,
  azimuthDeg: 180,
  setbacks: { edgeM: 0.4, ridgeM: 0.6 },
  orientation: 'auto' as const,
  source: 'manual' as const,
};
const content = (over: Partial<Content['electrical']> = {}): Content => ({
  roofPlanes: [plane],
  obstructions: [],
  panelModelId: PANEL_ID,
  panels: Array.from({ length: 10 }, (_, i) => ({
    planeId: 'p1',
    x: i,
    y: 1,
    orientation: 'portrait' as const,
  })),
  gapM: 0.02,
  electrical: { ...emptyElectrical(), ...over },
  parts: emptyParts(),
});

describe('studio electrical', () => {
  it('reads old drafts without electrical data', () => {
    const c = readContent(
      { roofPlanes: [], obstructions: [], panelModelId: null, panels: [], gapM: 0.02 },
      0.02,
    );
    expect(c.electrical).toEqual(emptyElectrical());
  });

  it('resolves equipment and asks for what is missing', () => {
    expect(resolveElectrical({ ...content(), panelModelId: null }, eq)).toBeNull();
    const r = checkElectrical(content(), eq)!;
    expect(r.warnings.map((w) => w.code)).toEqual([
      'no_inverter',
      'missing_temperatures',
      'missing_dc_run',
      'missing_ac_run',
    ]);
  });

  it('passes a complete design and counts overrides with a real reason only', () => {
    const full = content({
      inverterIds: [INV_ID],
      strings: [
        { inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 1 },
        { inverter: 0, mppt: 1, panelsInSeries: 5, parallel: 1 },
      ],
      tMinC: 18,
      tHotC: 70,
      dcRun: { lengthM: 20, areaMm2: 4 },
      acRun: { lengthM: 15, areaMm2: 6 },
      dropTargetDcPct: 2,
      dropTargetAcPct: 2,
    });
    expect(checkElectrical(full, eq)!.warnings).toEqual([]);
    const tight = { ...full, electrical: { ...full.electrical, dropTargetAcPct: 0.5 } };
    const w = checkElectrical(tight, eq)!.warnings;
    expect(w.map((x) => x.code)).toEqual(['ac_drop']);
    const short = {
      ...tight.electrical,
      overrides: [{ key: 'ac_drop', reason: 'ok', by: '', at: '' }],
    };
    expect(openWarnings(w, { ...tight, electrical: short })).toHaveLength(1);
    const real = {
      ...tight.electrical,
      overrides: [{ key: 'ac_drop', reason: 'Short run measured on site.', by: '', at: '' }],
    };
    expect(openWarnings(w, { ...tight, electrical: real })).toHaveLength(0);
  });

  it('has plain text for every warning', () => {
    const codes: ElectricalWarningCode[] = [
      'no_inverter',
      'missing_temperatures',
      'missing_dc_run',
      'missing_ac_run',
      'no_such_mppt',
      'mppt_repeated',
      'string_too_long',
      'string_too_short',
      'string_sizing_impossible',
      'panel_voltage_rating',
      'mppt_inputs',
      'mppt_current',
      'fuse_over_module_max',
      'panels_unassigned',
      'ratio_undersized',
      'ratio_clipping',
      'dc_drop',
      'ac_drop',
      'battery_needs_hybrid',
    ];
    for (const code of codes) {
      const t = warningText({ code, key: `${code}:0:1`, data: { ratio: 1.4 } });
      expect(t.length).toBeGreaterThan(10);
    }
    expect(
      warningText({
        code: 'string_too_long',
        key: 'string_too_long:0:1',
        data: { n: 12, max: 11 },
      }),
    ).toBe('Inverter 1, MPPT 2: 12 panels in series is too many (at most 11 on a cold morning).');
  });
});
