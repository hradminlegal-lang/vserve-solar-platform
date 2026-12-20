import { describe, expect, it } from 'vitest';
import { beamShareFromDni, cosIncidence, sunPosition, sunSamples } from '@vserve/calc';
import {
  cacheKey,
  type EnergyDeps,
  type EnergyProfile,
  MAX_FETCHES,
  normalise,
  parsePvgisMonthly,
  parsePvgisSeries,
  parsePvwatts,
  pvgisAspect,
  pvgisSeriesUrl,
  pvwattsUrl,
  runEnergy,
} from '@fn/_shared/energy';
import pvwatts from './__fixtures__/pvwatts-manila-hourly.json';
import pvgisMonthly from './__fixtures__/pvgis-manila-pvcalc.json';
import pvgisSeries from './__fixtures__/pvgis-manila-series-2023.json';

const AT = '2026-12-21T00:00:00Z';
const Q = { lat: 14.6, lng: 120.98, tiltDeg: 15, azimuthDeg: 180, lossesPct: 14 };

describe('energy API parsers (real responses, Manila, 1 kWp, 15° south)', () => {
  it('reads PVWatts v8 hourly', () => {
    const p = parsePvwatts(pvwatts, AT);
    expect(p.source).toBe('pvwatts');
    expect(p.dataset).toBe('NSRDB PSM V3 Himawari tmy-2020 3.2.0');
    expect(p.stationDistanceM).toBe(1046);
    expect(p.tzHours).toBe(8);
    expect(p.annualKwhPerKwp).toBeCloseTo(1286.4, 0);
    expect(p.monthlyKwhPerKwp[0]).toBeCloseTo(102, 0);
    // Night is dark, noon is bright.
    expect(p.acMh[0]![2]).toBe(0);
    expect(p.acMh[2]![12]).toBeGreaterThan(400);
    // The month-hour means add back up to the monthly energy (within 1%).
    const jan = (p.acMh[0]!.reduce((a, b) => a + b, 0) * 31) / 1000;
    expect(jan / p.monthlyKwhPerKwp[0]!).toBeCloseTo(1, 1);
  });

  it('the sun model agrees with PVWatts: beam + diffuse on the plane ≈ its POA', () => {
    const o = pvwatts.outputs;
    let model = 0;
    let poa = 0;
    for (let i = 0; i < 8760; i++) {
      const d = new Date(Date.UTC(2023, 0, 1, 0, 30) + (i - 8) * 3_600_000);
      const s = sunPos(d);
      const beam = o.dn![i]! * Math.max(0, cosIncidence(s, 15, 180));
      const sky = (o.df![i]! * (1 + Math.cos((15 * Math.PI) / 180))) / 2;
      model += beam + sky;
      poa += o.poa![i]!;
    }
    expect(model / poa).toBeGreaterThan(0.97);
    expect(model / poa).toBeLessThan(1.03);
  });

  it('reads PVGIS monthly and the hourly series in local time', () => {
    const m = parsePvgisMonthly(pvgisMonthly);
    expect(m.monthly).toHaveLength(12);
    expect(m.monthly[0]).toBeCloseTo(112.37, 2);
    expect(m.dataset).toBe('PVGIS-ERA5 2005–2023');
    const s = parsePvgisSeries(pvgisSeries);
    // 00:30 UTC is 08:30 in Manila: sun up.
    expect(s.acMh[0]![8]).toBeGreaterThan(50);
    expect(s.acMh[0]![2]).toBe(0);
    expect(s.beamShareMh[0]![12]).toBeGreaterThan(0);
    expect(s.beamShareMh[0]![12]).toBeLessThanOrEqual(1);
  });

  it('rejects broken responses', () => {
    expect(() => parsePvwatts({ errors: ['x'], outputs: {} }, AT)).toThrow();
    expect(() => parsePvwatts({ errors: [], outputs: { ac_monthly: [1] } }, AT)).toThrow();
    expect(() => parsePvgisMonthly({ outputs: {} })).toThrow();
    expect(() => parsePvgisSeries({ outputs: { hourly: [{ time: 'x' }] } })).toThrow();
  });

  it('gives a beam share the shading model can use', () => {
    const p = parsePvwatts(pvwatts, AT);
    const s = beamShareFromDni(p.dniMh!, p.poaMh, sunSamples(14.6, 120.98, 8), 15, 180);
    const noon = s[2]![12]!;
    expect(noon).toBeGreaterThan(0.2);
    expect(noon).toBeLessThan(1);
  });
});

const sunPos = (d: Date) => sunPosition(d, 14.6, 120.98);

describe('URLs and cache keys', () => {
  it('rounds inputs so nearby requests share a cache entry', () => {
    expect(
      normalise({
        lat: 14.6012,
        lng: 120.9849,
        tiltDeg: 14.6,
        azimuthDeg: 359.7,
        lossesPct: 14.04,
      }),
    ).toEqual({
      lat: 14.6,
      lng: 120.98,
      tiltDeg: 15,
      azimuthDeg: 0,
      lossesPct: 14,
    });
    expect(cacheKey('pvwatts', Q)).toBe('pvwatts:v1:14.60:120.98:15:180:14.0');
    expect(cacheKey('pvwatts', { ...Q, lat: 14.601 })).toBe(cacheKey('pvwatts', Q));
  });
  it('builds the API calls', () => {
    const u = new URL(pvwattsUrl(Q, 'KEY'));
    expect(u.host).toBe('developer.nlr.gov');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      api_key: 'KEY',
      array_type: '1',
      module_type: '0',
      timeframe: 'hourly',
      system_capacity: '1',
    });
    expect(pvgisAspect(180)).toBe(0);
    expect(pvgisAspect(90)).toBe(-90);
    expect(pvgisAspect(270)).toBe(90);
    expect(pvgisAspect(0)).toBe(-180);
    expect(new URL(pvgisSeriesUrl(Q)).searchParams.get('components')).toBe('1');
  });
});

function deps(over: Partial<EnergyDeps> = {}) {
  const calls: string[] = [];
  const store = new Map<string, EnergyProfile>();
  const logs: string[] = [];
  const d: EnergyDeps = {
    site: async () => ({ lat: 14.6, lng: 120.98, lossesPct: 14 }),
    cacheGet: async (keys) =>
      new Map(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)!])),
    cachePut: async (k, _q, p) => void store.set(k, p),
    fetchJson: async (url) => {
      calls.push(url);
      if (url.includes('pvwatts')) return { status: 200, json: pvwatts, remaining: 999 };
      if (url.includes('PVcalc')) return { status: 200, json: pvgisMonthly, remaining: null };
      return { status: 200, json: pvgisSeries, remaining: null };
    },
    nlrKey: 'KEY',
    now: () => AT,
    log: (m) => logs.push(m),
    ...over,
  };
  return { d, calls, store, logs };
}
const body = (planes: { id: string; tiltDeg: number; azimuthDeg: number }[]) => ({
  designId: '11111111-1111-4111-8111-111111111111',
  planes,
});

describe('runEnergy', () => {
  it('calls PVWatts once per orientation and caches it', async () => {
    const t = deps();
    const r = await runEnergy(
      body([
        { id: 'a', tiltDeg: 15, azimuthDeg: 180 },
        { id: 'b', tiltDeg: 15.2, azimuthDeg: 180 },
      ]),
      t.d,
    );
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(t.calls).toHaveLength(1);
    expect(r.body.planes.map((p) => p.profile?.source)).toEqual(['pvwatts', 'pvwatts']);
    expect(r.body.planes[0]!.cached).toBe(false);
    // Opening the design again makes no new calls.
    const again = await runEnergy(body([{ id: 'a', tiltDeg: 15, azimuthDeg: 180 }]), t.d);
    expect(t.calls).toHaveLength(1);
    expect(again.status === 200 && again.body.planes[0]!.cached).toBe(true);
  });

  it('falls back to PVGIS when PVWatts fails or there is no key', async () => {
    const down = deps({
      fetchJson: async (url) =>
        url.includes('pvwatts')
          ? { status: 503, json: {}, remaining: null }
          : {
              status: 200,
              json: url.includes('PVcalc') ? pvgisMonthly : pvgisSeries,
              remaining: null,
            },
    });
    const r = await runEnergy(body([{ id: 'a', tiltDeg: 15, azimuthDeg: 180 }]), down.d);
    expect(r.status === 200 && r.body.planes[0]!.profile?.source).toBe('pvgis');
    expect(down.logs).toContain('pvwatts status 503');
    expect([...down.store.keys()]).toEqual(['pvgis:v1:14.60:120.98:15:180:14.0']);

    const nokey = deps({ nlrKey: null });
    const n = await runEnergy(body([{ id: 'a', tiltDeg: 15, azimuthDeg: 180 }]), nokey.d);
    expect(n.status === 200 && n.body.planes[0]!.profile?.dataset).toContain('PVGIS-ERA5');
    expect(nokey.calls.some((u) => u.includes('pvwatts'))).toBe(false);
    // Without a key, a cached PVGIS result is reused.
    await runEnergy(body([{ id: 'a', tiltDeg: 15, azimuthDeg: 180 }]), nokey.d);
    expect(nokey.calls).toHaveLength(2);
  });

  it('reports a plane as unavailable when both sources fail, and warns on low quota', async () => {
    const t = deps({ fetchJson: async () => ({ status: 500, json: {}, remaining: 20 }) });
    const r = await runEnergy(body([{ id: 'a', tiltDeg: 15, azimuthDeg: 180 }]), t.d);
    expect(r.status === 200 && r.body.planes[0]).toMatchObject({
      profile: null,
      error: 'unavailable',
    });
    expect(t.logs).toContain('pvwatts quota low: 20 left');
  });

  it('limits new lookups per request', async () => {
    const t = deps();
    const planes = Array.from({ length: MAX_FETCHES + 2 }, (_, i) => ({
      id: `p${i}`,
      tiltDeg: 10,
      azimuthDeg: i * 10,
    }));
    const r = await runEnergy(body(planes), t.d);
    expect(t.calls).toHaveLength(MAX_FETCHES);
    expect(r.status === 200 && r.body.planes.filter((p) => p.error === 'limit')).toHaveLength(2);
  });

  it('checks the request and the design', async () => {
    const t = deps();
    expect((await runEnergy({ designId: 'x', planes: [] }, t.d)).status).toBe(400);
    expect((await runEnergy(body([{ id: 'a', tiltDeg: 99, azimuthDeg: 0 }]), t.d)).status).toBe(
      400,
    );
    for (const [s, code] of [
      ['not_found', 404],
      ['forbidden', 403],
      ['no_location', 409],
    ] as const) {
      const x = deps({ site: async () => s });
      expect((await runEnergy(body([{ id: 'a', tiltDeg: 1, azimuthDeg: 0 }]), x.d)).status).toBe(
        code,
      );
    }
    expect(t.calls).toHaveLength(0);
  });
});
