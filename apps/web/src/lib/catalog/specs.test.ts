import { describe, expect, it } from 'vitest';
import { designReady, parseSpecs, specLines } from './specs';

const panel = {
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
};
const inverter = {
  type: 'hybrid',
  ac_kw: 6,
  phases: 1,
  ac_voltage_v: 230,
  max_dc_v: 550,
  mppt_count: 2,
  mppt_low_v: 120,
  mppt_high_v: 500,
  max_isc_per_mppt_a: 18,
  strings_per_mppt: 1,
};
const battery = { usable_kwh: 9.6, nominal_v: 51.2, max_discharge_kw: 5 };
const without = (o: Record<string, unknown>, k: string) => {
  const c = { ...o };
  delete c[k];
  return c;
};

describe('designReady: the spec schema rejects incomplete products for design use', () => {
  it('accepts complete panels, inverters and batteries', () => {
    expect(designReady('panel', panel)).toBe(true);
    expect(designReady('inverter', inverter)).toBe(true);
    expect(designReady('battery', battery)).toBe(true);
  });

  it.each(Object.keys(panel))('rejects a panel without %s', (k) => {
    expect(designReady('panel', without(panel, k))).toBe(false);
  });

  it.each(Object.keys(inverter))('rejects an inverter without %s', (k) => {
    expect(designReady('inverter', without(inverter, k))).toBe(false);
  });

  it.each(Object.keys(battery))('rejects a battery without %s', (k) => {
    expect(designReady('battery', without(battery, k))).toBe(false);
  });

  it('rejects impossible values', () => {
    expect(designReady('panel', { ...panel, vmp_v: 60 })).toBe(false);
    expect(designReady('panel', { ...panel, temp_coeff_voc_pct: 0.25 })).toBe(false);
    expect(designReady('inverter', { ...inverter, mppt_high_v: 600 })).toBe(false);
    expect(designReady('panel', { ...panel, watts: '600' })).toBe(false);
  });

  it('never treats mounting, cables or kits as design parts', () => {
    expect(designReady('mounting', { roof_type: 'metal', material: 'Aluminium' })).toBe(false);
    expect(designReady('kit', { kwp: 6, contents: '10 panels' })).toBe(false);
  });
});

describe('parseSpecs (shop listings)', () => {
  it('keeps optional shop extras on panels', () => {
    const r = parseSpecs('panel', { ...panel, efficiency_pct: 22.3, product_warranty_years: 12 });
    expect(r.success).toBe(true);
  });
  it('checks other categories', () => {
    expect(parseSpecs('cable', { type: 'pv_dc', size_mm2: 6 }).success).toBe(true);
    expect(parseSpecs('cable', { type: 'garden', size_mm2: 6 }).success).toBe(false);
    expect(parseSpecs('protection', { type: 'spd', rating_a: 40, voltage_v: 1000 }).success).toBe(
      true,
    );
    expect(parseSpecs('protection', { type: 'spd' }).success).toBe(false);
  });
});

describe('specLines', () => {
  it('labels values with units in a fixed order', () => {
    expect(specLines({ voc_v: 52.6, watts: 600, type: 'hybrid' }).slice(0, 3)).toEqual([
      { label: 'Power', value: '600 W' },
      { label: 'Voc', value: '52.6 V' },
      { label: 'Type', value: 'Hybrid' },
    ]);
  });
});
