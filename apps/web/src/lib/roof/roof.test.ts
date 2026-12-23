import { describe, expect, it } from 'vitest';
import {
  insightsUrl,
  parseInsights,
  type RoofBuilding,
  type RoofDeps,
  runRoofCheck,
} from '@fn/_shared/roof';
import { SEED_SETTINGS } from '../settings';
import { manualEstimate } from './manual';
import { coverage, oldPhotoYear, sideLabel } from './types';

const LAT = 14.27;
const LNG = 121.12;
const building = {
  name: 'buildings/abc',
  boundingBox: {
    sw: { latitude: LAT - 0.00005, longitude: LNG - 0.00005 },
    ne: { latitude: LAT + 0.00005, longitude: LNG + 0.00005 },
  },
  imageryDate: { year: 2025, month: 3, day: 9 },
  imageryQuality: 'BASE',
  solarPotential: {
    maxArrayPanelsCount: 12,
    panelCapacityWatts: 400,
    panelHeightMeters: 1.879,
    panelWidthMeters: 1.045,
    roofSegmentStats: [
      { pitchDegrees: 15.04, azimuthDegrees: 180, stats: { areaMeters2: 40.24 } },
      { pitchDegrees: 15, azimuthDegrees: 0, stats: { areaMeters2: 20 } },
      { pitchDegrees: 40, azimuthDegrees: 90, stats: { areaMeters2: 5 } },
    ],
    solarPanels: [
      {
        center: { latitude: LAT, longitude: LNG },
        orientation: 'PORTRAIT',
        segmentIndex: 0,
        yearlyEnergyDcKwh: 600,
      },
    ],
    solarPanelConfigs: [
      { panelsCount: 4, yearlyEnergyDcKwh: 2400, roofSegmentSummaries: [] },
      {
        panelsCount: 12,
        yearlyEnergyDcKwh: 6980,
        roofSegmentSummaries: [
          {
            segmentIndex: 0,
            pitchDegrees: 15,
            azimuthDegrees: 180,
            panelsCount: 7,
            yearlyEnergyDcKwh: 4200,
          },
          {
            segmentIndex: 1,
            pitchDegrees: 15,
            azimuthDegrees: 0,
            panelsCount: 4,
            yearlyEnergyDcKwh: 2170,
          },
          {
            segmentIndex: 2,
            pitchDegrees: 40,
            azimuthDegrees: 90,
            panelsCount: 1,
            yearlyEnergyDcKwh: 610,
          },
        ],
      },
    ],
  },
};

function deps(over: Partial<RoofDeps> = {}) {
  const calls: string[] = [];
  const cache = new Map<string, RoofBuilding>();
  const d: RoofDeps = {
    userId: async () => 'u1',
    begin: async () => (calls.push('begin'), 4),
    cacheGet: async (k) => cache.get(k) ?? null,
    cachePut: async (k, b) => void cache.set(k, b),
    fetchJson: async () => (calls.push('google'), { status: 200, json: building }),
    lossesPct: async () => 14,
    save: async () => (calls.push('save'), 'check-1'),
    key: 'secret-key',
    log: () => {},
    ...over,
  };
  return { d, calls };
}
const at = { lat: LAT, lng: LNG };

describe('Google Solar API answer', () => {
  it('maps the full-roof layout to our shape', () => {
    const b = parseInsights(building, LAT, LNG)!;
    expect(b).toMatchObject({
      buildingId: 'buildings/abc',
      quality: 'BASE',
      imageryDate: '2025-03-09',
      panels: 12,
      dcKwhYear: 6980,
      // The single panel on the east side makes the most, but one panel is not a system.
      best: { pitchDeg: 15, azimuthDeg: 180 },
    });
    expect(b.segments.map((s) => s.panels)).toEqual([7, 4, 1]);
  });
  it('draws a panel the right size and way round', () => {
    const [o] = parseInsights(building, LAT, LNG)!.outlines;
    const lats = o!.map((c) => c[0]);
    const lngs = o!.map((c) => c[1]);
    const h = (Math.max(...lats) - Math.min(...lats)) * 111_320;
    const w = (Math.max(...lngs) - Math.min(...lngs)) * 111_320 * Math.cos((LAT * Math.PI) / 180);
    expect(h).toBeCloseTo(1.879 * Math.cos((15.04 * Math.PI) / 180), 1);
    expect(w).toBeCloseTo(1.045, 1);
  });
  it("refuses the neighbour's roof", () => {
    expect(parseInsights(building, LAT + 0.0002, LNG)).toBeNull();
    expect(parseInsights(building, LAT + 0.00008, LNG)).not.toBeNull();
  });
  it('refuses answers with no panels or missing parts', () => {
    expect(parseInsights({}, LAT, LNG)).toBeNull();
    expect(parseInsights(null, LAT, LNG)).toBeNull();
    expect(
      parseInsights(
        { ...building, solarPotential: { ...building.solarPotential, solarPanelConfigs: [] } },
        LAT,
        LNG,
      ),
    ).toBeNull();
  });
  it('asks once, for the best quality available', () => {
    expect(new URL(insightsUrl(LAT, LNG, 'k')).searchParams.get('requiredQuality')).toBe('BASE');
  });
});

describe('runRoofCheck', () => {
  it('returns size and AC energy after losses, never the key', async () => {
    const { d, calls } = deps();
    const r = await runRoofCheck(at, d);
    expect(r.body).toMatchObject({
      found: true,
      result: { id: 'check-1', kwp: 4.8, annualKwh: 6003, left: 4 },
    });
    expect(calls).toEqual(['begin', 'google', 'save']);
    expect(JSON.stringify(r)).not.toContain('secret-key');
  });
  it('uses the cache for the same pin without spending a lookup', async () => {
    const { d, calls } = deps();
    await runRoofCheck(at, d);
    await runRoofCheck(at, d);
    expect(calls).toEqual(['begin', 'google', 'save', 'save']);
  });
  it('stops at the limits before calling Google', async () => {
    for (const reason of ['daily_limit', 'site_limit'] as const) {
      const { d, calls } = deps({ begin: async () => reason });
      expect(await runRoofCheck(at, d)).toEqual({ status: 429, body: { error: reason } });
      expect(calls).toEqual([]);
    }
  });
  it('says when there is no data, and when Google fails', async () => {
    const none = deps({ fetchJson: async () => ({ status: 404, json: null }) });
    expect((await runRoofCheck(at, none.d)).body).toEqual({ found: false, left: 4 });
    const bad = deps({ fetchJson: async () => ({ status: 403, json: null }) });
    expect((await runRoofCheck(at, bad.d)).status).toBe(502);
    expect(bad.calls).not.toContain('save');
  });
  it('needs a sign-in and a pin in the Philippines', async () => {
    expect((await runRoofCheck(at, deps({ userId: async () => null }).d)).status).toBe(401);
    for (const b of [null, {}, { lat: '14', lng: '121' }, { lat: 1.3, lng: 103.8 }])
      expect((await runRoofCheck(b, deps().d)).status).toBe(400);
  });
});

describe('manual estimate', () => {
  const c = SEED_SETTINGS.config;
  it('fits panels on the measured side and uses the default yield', () => {
    const e = manualEstimate({ lengthM: 8, widthM: 5, slope: 'flat', azimuthDeg: null }, c);
    // 7.2 × 4.2 m inside the setbacks: 6 × 1 portrait, or 3 × 3 landscape.
    expect(e).toMatchObject({ panels: 9, kwp: 5.4, annualKwh: 7884 });
  });
  it('counts a steep roof as longer than its footprint', () => {
    const flat = manualEstimate({ lengthM: 8, widthM: 5, slope: 'flat', azimuthDeg: 180 }, c);
    const steep = manualEstimate({ lengthM: 8, widthM: 5, slope: 'steep', azimuthDeg: 180 }, c);
    expect(steep.segment.areaM2).toBeGreaterThan(flat.segment.areaM2);
  });
  it('gives no panels on a tiny roof', () => {
    expect(
      manualEstimate({ lengthM: 1, widthM: 1, slope: 'gentle', azimuthDeg: null }, c).panels,
    ).toBe(0);
  });
});

it('names roof sides and coverage', () => {
  expect(sideLabel(15, 135)).toBe('South-east, 15°');
  expect(sideLabel(15, 359)).toBe('North, 15°');
  expect(sideLabel(2, 90)).toBe('Nearly flat');
  expect(sideLabel(15, null)).toBe('Sloped, about 15°');
  expect(coverage(7224, 600)).toBe(100);
  expect(coverage(7224, null)).toBeNull();
});

it('warns about satellite photos over two years old', () => {
  const now = new Date('2026-12-24');
  expect(oldPhotoYear('2018-03-04', now)).toBe(2018);
  expect(oldPhotoYear('2025-01-25', now)).toBeNull();
  expect(oldPhotoYear(null, now)).toBeNull();
});
