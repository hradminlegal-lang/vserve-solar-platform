import { describe, expect, it } from 'vitest';
import { type Content, emptyElectrical, emptyParts, type Equipment } from './content';
import { bomInput, partsList } from './parts';

const eq: Equipment = {
  panels: [
    {
      id: 'p',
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
      id: 'i',
      companyId: 'c',
      brand: 'T',
      model: 'I10',
      specs: {
        type: 'grid_tied',
        ac_kw: 10,
        phases: 1,
        ac_voltage_v: 230,
        max_dc_v: 600,
        mppt_count: 1,
        mppt_low_v: 90,
        mppt_high_v: 550,
        max_isc_per_mppt_a: 60,
        strings_per_mppt: 3,
      },
    },
  ],
  batteries: [],
};
const content: Content = {
  roofPlanes: [
    {
      id: 'r',
      name: 'S',
      polygon: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 5 },
      ],
      pitchDeg: 10,
      azimuthDeg: 180,
      setbacks: { edgeM: 0.4, ridgeM: 0.6 },
      orientation: 'auto',
      source: 'manual',
    },
  ],
  obstructions: [],
  panelModelId: 'p',
  panels: Array.from({ length: 12 }, (_, i) => ({
    planeId: 'r',
    x: i,
    y: 1,
    orientation: 'portrait' as const,
  })),
  gapM: 0.02,
  electrical: {
    ...emptyElectrical(),
    inverterIds: ['i'],
    strings: [{ inverter: 0, mppt: 0, panelsInSeries: 4, parallel: 3 }],
    tMinC: 18,
    tHotC: 70,
    dcRun: { lengthM: 25, areaMm2: 6 },
  },
  parts: { ...emptyParts(), roofType: 'metal' },
};

describe('parts list from a design', () => {
  it('counts strings, fused strings and runs from the electrical model', () => {
    const i = bomInput(content, eq, []);
    expect(i).toMatchObject({
      panelCount: 12,
      kwp: 7.2,
      stringCount: 3,
      mpptCount: 1,
      fusedStrings: 3,
      fuseRatingA: 25,
      dcRunM: 25,
      acRunM: null,
      roofType: 'metal',
    });
    expect(partsList(content, eq, []).lines.map((l) => [l.key, l.qty])).toEqual([
      ['panel', 12],
      ['inverter:i', 1],
      ['fuse', 3],
    ]);
  });
});
