import { describe, expect, it } from 'vitest';
import {
  electricalDesign,
  type ElectricalDesignInput,
  stringSizing,
  suggestStrings,
} from '../src/index';

// Datasheet-style values used by the golden vectors (not real products).
const PANEL = {
  watts: 600,
  vocV: 52.6,
  vmpV: 44.2,
  iscA: 14.6,
  impA: 13.6,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSystemVoltageV: 1500,
  maxSeriesFuseA: 25,
};
const INVERTER = {
  id: 'inv',
  type: 'grid_tied' as const,
  acKw: 5,
  phases: 1 as const,
  acVoltageV: 230,
  maxDcV: 600,
  mpptCount: 2,
  mpptLowV: 90,
  mpptHighV: 550,
  maxIscPerMpptA: 20,
  stringsPerMppt: 1,
};
const base = (over: Partial<ElectricalDesignInput> = {}): ElectricalDesignInput => ({
  panel: PANEL,
  layoutPanels: 10,
  inverters: [INVERTER],
  battery: null,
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
  ...over,
});
const codes = (i: ElectricalDesignInput) => electricalDesign(i).warnings.map((w) => w.code);

describe('electricalDesign', () => {
  it('passes a sound grid-tied design', () => {
    const r = electricalDesign(base());
    expect(r.warnings).toEqual([]);
    expect(r.arrayKwp).toBe(6);
    expect(r.acKw).toBe(5);
    expect(r.ratio).toBeCloseTo(1.2, 9);
    const sizing = stringSizing({
      voc: 52.6,
      vmp: 44.2,
      vocCoeffPct: -0.25,
      pmaxCoeffPct: -0.29,
      tMin: 18,
      tHot: 70,
      inverterMaxV: 600,
      mpptLow: 90,
      mpptHigh: 550,
      isc: 14.6,
      inverterMaxIsc: 20,
    });
    expect(r.mppts[0]).toMatchObject({ minPanels: sizing.minPanels, maxPanels: sizing.maxPanels });
    expect(r.mppts[0]!.vocColdV).toBeCloseTo(5 * sizing.vocCold, 9);
    expect(r.mppts[0]!.iscA).toBeCloseTo(14.6, 9);
    expect(r.maxDcVoltageV).toBeCloseTo(5 * sizing.vocCold, 9);
  });

  it('flags strings too long or too short, and the panel voltage rating', () => {
    expect(
      codes(
        base({
          strings: [{ inverter: 0, mppt: 0, panelsInSeries: 12, parallel: 1 }],
          layoutPanels: 12,
        }),
      ),
    ).toContain('string_too_long');
    expect(
      codes(
        base({
          strings: [{ inverter: 0, mppt: 0, panelsInSeries: 1, parallel: 1 }],
          layoutPanels: 1,
        }),
      ),
    ).toContain('string_too_short');
    const lowRated = { ...PANEL, maxSystemVoltageV: 250 };
    expect(codes(base({ panel: lowRated }))).toContain('panel_voltage_rating');
  });

  it('flags MPPT current and inputs, and fuses from 3 parallel strings', () => {
    const big = { ...INVERTER, stringsPerMppt: 2 };
    expect(
      codes(
        base({
          inverters: [big],
          strings: [{ inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 2 }],
        }),
      ),
    ).toContain('mppt_current');
    expect(
      codes(base({ strings: [{ inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 2 }] })),
    ).toContain('mppt_inputs');
    const wide = { ...INVERTER, stringsPerMppt: 3, maxIscPerMpptA: 60 };
    const r = electricalDesign(
      base({
        inverters: [wide],
        strings: [{ inverter: 0, mppt: 0, panelsInSeries: 4, parallel: 3 }],
        layoutPanels: 12,
      }),
    );
    expect(r.mppts[0]!.fuse).toMatchObject({ required: true, ratingA: 25 });
    expect(r.warnings.map((w) => w.code)).not.toContain('fuse_over_module_max');
    const weak = { ...PANEL, maxSeriesFuseA: 20 };
    expect(
      codes(
        base({
          panel: weak,
          inverters: [wide],
          strings: [{ inverter: 0, mppt: 0, panelsInSeries: 4, parallel: 3 }],
          layoutPanels: 12,
        }),
      ),
    ).toContain('fuse_over_module_max');
  });

  it('checks the panels add up and each MPPT is used once', () => {
    expect(codes(base({ layoutPanels: 11 }))).toContain('panels_unassigned');
    expect(
      codes(
        base({
          strings: [
            { inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 1 },
            { inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 1 },
          ],
        }),
      ),
    ).toContain('mppt_repeated');
    expect(
      codes(base({ strings: [{ inverter: 0, mppt: 5, panelsInSeries: 10, parallel: 1 }] })),
    ).toContain('no_such_mppt');
  });

  it('flags the DC/AC ratio both ways and a missing inverter', () => {
    expect(codes(base({ inverters: [{ ...INVERTER, acKw: 8 }] }))).toContain('ratio_undersized');
    expect(codes(base({ inverters: [{ ...INVERTER, acKw: 4 }] }))).toContain('ratio_clipping');
    expect(codes(base({ inverters: [], strings: [] }))).toContain('no_inverter');
  });

  it('checks voltage drop on the DC and AC runs and suggests a size', () => {
    const r = electricalDesign(base({ dcRun: { lengthM: 120, areaMm2: 2.5 } }));
    const w = r.warnings.find((x) => x.code === 'dc_drop')!;
    expect(w).toBeDefined();
    expect(w.data.suggestedMm2).toBeGreaterThan(2.5);
    expect(codes(base({ acRun: { lengthM: 80, areaMm2: 2.5 } }))).toContain('ac_drop');
    // 230 V single phase, 5 kW: about 21.7 A.
    expect(electricalDesign(base()).acCurrentA).toBeCloseTo(5000 / 230, 6);
    expect(
      electricalDesign(base({ inverters: [{ ...INVERTER, phases: 3, acVoltageV: 400 }] }))
        .acCurrentA,
    ).toBeCloseTo(5000 / (Math.sqrt(3) * 400), 6);
  });

  it('keeps one DC drop warning with the worst string group', () => {
    const r = electricalDesign(
      base({
        dcRun: { lengthM: 120, areaMm2: 2.5 },
        strings: [
          { inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 1 },
          { inverter: 0, mppt: 1, panelsInSeries: 5, parallel: 2 },
        ],
      }),
    );
    const drops = r.warnings.filter((x) => x.code === 'dc_drop');
    expect(drops).toHaveLength(1);
    expect(drops[0]!.data.worstPct).toBe(Math.max(...r.mppts.map((m) => m.dcDropPct ?? 0)));
  });

  it('asks for missing site inputs instead of guessing', () => {
    expect(codes(base({ tMinC: null, tHotC: null }))).toContain('missing_temperatures');
    expect(codes(base({ dcRun: null }))).toContain('missing_dc_run');
    expect(codes(base({ acRun: null, dropTargetAcPct: null }))).toContain('missing_ac_run');
  });

  it('needs a hybrid inverter for a battery', () => {
    const battery = { usableKwh: 10, nominalV: 51.2 };
    expect(codes(base({ battery }))).toContain('battery_needs_hybrid');
    expect(codes(base({ battery, inverters: [{ ...INVERTER, type: 'hybrid' }] }))).not.toContain(
      'battery_needs_hybrid',
    );
  });

  it('gives each warning a stable key so an override sticks to it', () => {
    const w = electricalDesign(base({ layoutPanels: 11 })).warnings[0]!;
    expect(w.key).toBe('panels_unassigned');
    const s = electricalDesign(
      base({
        strings: [{ inverter: 0, mppt: 1, panelsInSeries: 12, parallel: 1 }],
        layoutPanels: 12,
      }),
    ).warnings.find((x) => x.code === 'string_too_long')!;
    expect(s.key).toBe('string_too_long:0:1');
  });
});

describe('suggestStrings', () => {
  it('spreads panels over the MPPTs within the limits', () => {
    const s = suggestStrings({
      panel: PANEL,
      inverter: INVERTER,
      inverterIndex: 0,
      panels: 10,
      tMinC: 18,
      tHotC: 70,
    });
    expect(s).toEqual([
      { inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 1 },
      { inverter: 0, mppt: 1, panelsInSeries: 5, parallel: 1 },
    ]);
    const r = electricalDesign(base({ strings: s }));
    expect(r.warnings).toEqual([]);
  });
  it('returns nothing when the panels cannot be split evenly within limits', () => {
    expect(
      suggestStrings({
        panel: PANEL,
        inverter: INVERTER,
        inverterIndex: 0,
        panels: 1,
        tMinC: 18,
        tHotC: 70,
      }),
    ).toEqual([]);
  });
});
