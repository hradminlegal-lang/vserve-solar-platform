import { describe, expect, it } from 'vitest';
import { buildEnergyReport, fakeProfile } from './energy';
import { type Content, emptyElectrical, emptyParts } from './content';

const plane = {
  id: 'p1',
  name: 'South',
  polygon: [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 5 },
    { x: 0, y: 5 },
  ],
  pitchDeg: 20,
  azimuthDeg: 180,
  setbacks: { edgeM: 0.4, ridgeM: 0.6 },
  orientation: 'landscape' as const,
  source: 'manual' as const,
};
const panels = [1.6, 4, 6.4].map((x) => ({
  planeId: 'p1',
  x,
  y: 1.2,
  orientation: 'landscape' as const,
}));
const content = (obstructions: Content['obstructions'] = []): Content => ({
  roofPlanes: [plane],
  obstructions,
  panelModelId: '00000000-0000-4000-8000-000000000001',
  panels,
  gapM: 0.02,
  electrical: emptyElectrical(),
  parts: emptyParts(),
});
const response = {
  site: { lat: 14.27, lng: 121.07, lossesPct: 14 },
  planes: [{ id: 'p1', profile: fakeProfile(20, 180), cached: true }],
};
const base = {
  panel: { watts: 600, widthM: 1.134, heightM: 2.382 },
  response,
  now: '2026-12-21T00:00:00Z',
};

describe('buildEnergyReport', () => {
  it('adds up an unshaded plane from its profile', () => {
    const r = buildEnergyReport({
      ...base,
      content: content(),
      usageMonthlyKwh: null,
      daytimeSharePct: null,
    });
    expect(r.kwp).toBeCloseTo(1.8, 9);
    expect(r.annualKwh).toBe(Math.round(1.8 * fakeProfile(20, 180).annualKwhPerKwp));
    expect(r.planes[0]).toMatchObject({
      name: 'South',
      panelCount: 3,
      shadingLossPct: 0,
      source: 'pvgis',
    });
    expect(r.panelLossPct).toEqual([0, 0, 0]);
    expect(r.usage).toBeNull();
    expect(r.sources[0]!.dataset).toBe('Test data (no API call)');
  });

  it('shades the panel beside a tank and lowers production', () => {
    const tank = {
      id: 't',
      kind: 'obstruction' as const,
      label: 'Tank',
      polygon: [
        { x: 8.5, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 2.5 },
        { x: 8.5, y: 2.5 },
      ],
      heightM: 3,
    };
    const clear = buildEnergyReport({
      ...base,
      content: content(),
      usageMonthlyKwh: 300,
      daytimeSharePct: 40,
    });
    const r = buildEnergyReport({
      ...base,
      content: content([tank]),
      usageMonthlyKwh: 300,
      daytimeSharePct: 40,
    });
    expect(r.panelLossPct[2]!).toBeGreaterThan(r.panelLossPct[0]!);
    expect(r.planes[0]!.shadingLossPct).toBeGreaterThan(0);
    expect(r.annualKwh).toBeLessThan(clear.annualKwh);
    expect(r.usage!.monthlyKwh).toEqual(Array(12).fill(300));
    expect(r.selfUse!.monthlySelfUsedKwh.every((v) => v <= 120)).toBe(true);
  });

  it('lists planes that got no data', () => {
    const r = buildEnergyReport({
      ...base,
      response: { ...response, planes: [{ id: 'p1', profile: null, cached: false }] },
      content: content(),
      usageMonthlyKwh: null,
      daytimeSharePct: null,
    });
    expect(r.missing).toEqual(['South']);
    expect(r.annualKwh).toBe(0);
  });
});
