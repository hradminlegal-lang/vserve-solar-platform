import { describe, expect, it } from 'vitest';
import {
  beamShareFromDni,
  cosIncidence,
  designEnergy,
  isShaded,
  pointHeight,
  shadingAnalysis,
  sunPosition,
  sunSamples,
  type MonthHourProfile,
} from '../src/index';

const MANILA = { lat: 14.6, lng: 120.98 };
/** Local standard time in Manila (UTC+8) as a Date. */
const manila = (y: number, mo: number, d: number, h: number, mi = 0) =>
  new Date(Date.UTC(y, mo - 1, d, h - 8, mi));

function noon(y: number, mo: number, d: number) {
  let best = { elevationDeg: -90, azimuthDeg: 0 };
  for (let m = 11 * 60; m <= 13 * 60; m += 1) {
    const s = sunPosition(manila(y, mo, d, 0, m), MANILA.lat, MANILA.lng);
    if (s.elevationDeg > best.elevationDeg) best = s;
  }
  return best;
}

describe('sunPosition (NOAA)', () => {
  it('reaches 90° − |lat − declination| at solar noon', () => {
    // March equinox: declination ≈ 0.
    expect(noon(2023, 3, 20).elevationDeg).toBeCloseTo(75.4, 0);
    expect(noon(2023, 3, 20).azimuthDeg).toBeCloseTo(180, -1);
    // June solstice: declination 23.44°, so the sun is north of Manila at noon.
    expect(noon(2023, 6, 21).elevationDeg).toBeCloseTo(81.2, 0);
    expect(Math.abs(((noon(2023, 6, 21).azimuthDeg + 180) % 360) - 180)).toBeLessThan(10);
    // December solstice: low in the south.
    expect(noon(2023, 12, 21).elevationDeg).toBeCloseTo(52.0, 0);
    expect(noon(2023, 12, 21).azimuthDeg).toBeCloseTo(180, -1);
  });

  it('rises in the east and sets in the west at the equinox', () => {
    const am = sunPosition(manila(2023, 3, 20, 6, 15), MANILA.lat, MANILA.lng);
    const pm = sunPosition(manila(2023, 3, 20, 18, 0), MANILA.lat, MANILA.lng);
    expect(am.elevationDeg).toBeGreaterThan(-2);
    expect(am.elevationDeg).toBeLessThan(5);
    expect(am.azimuthDeg).toBeCloseTo(90, -1);
    expect(pm.azimuthDeg).toBeCloseTo(270, -1);
    expect(sunPosition(manila(2023, 3, 20, 0), MANILA.lat, MANILA.lng).elevationDeg).toBeLessThan(
      -60,
    );
  });

  it('gives 12 × 24 typical-year samples on the 15th, at mid-hour', () => {
    const s = sunSamples(MANILA.lat, MANILA.lng, 8);
    expect(s).toHaveLength(288);
    expect(s[0]).toMatchObject({ month: 0, hour: 0 });
    const marNoon = s.find((x) => x.month === 2 && x.hour === 12)!;
    expect(marNoon.elevationDeg).toBeGreaterThan(70);
    expect(s.filter((x) => x.elevationDeg > 0).length).toBeGreaterThan(130);
  });
});

describe('cosIncidence', () => {
  it('is sin(elevation) on a flat plane and 1 when the sun is square to the panel', () => {
    expect(cosIncidence({ elevationDeg: 30, azimuthDeg: 100 }, 0, 180)).toBeCloseTo(0.5, 6);
    expect(cosIncidence({ elevationDeg: 70, azimuthDeg: 180 }, 20, 180)).toBeCloseTo(1, 6);
    expect(cosIncidence({ elevationDeg: 10, azimuthDeg: 0 }, 30, 180)).toBeLessThan(0);
  });
});

// A box 2 m wide (x −1..1), 1 m deep (y −3..−2, i.e. 2 m south of the origin), 2 m tall.
const BOX = {
  polygon: [
    { x: -1, y: -3 },
    { x: 1, y: -3 },
    { x: 1, y: -2 },
    { x: -1, y: -2 },
  ],
  heightM: 2,
};
const O = { x: 0, y: 0, z: 0 };

describe('isShaded (ray against an obstruction prism)', () => {
  it('shades below the box top angle and not above it', () => {
    // The box face is 2 m away and 2 m tall: the cut-off is 45°.
    expect(isShaded(O, { elevationDeg: 44, azimuthDeg: 180 }, [BOX])).toBe(true);
    expect(isShaded(O, { elevationDeg: 46, azimuthDeg: 180 }, [BOX])).toBe(false);
  });
  it('ignores the sun behind the point, beside the box, or below the horizon', () => {
    expect(isShaded(O, { elevationDeg: 10, azimuthDeg: 0 }, [BOX])).toBe(false);
    expect(isShaded(O, { elevationDeg: 10, azimuthDeg: 120 }, [BOX])).toBe(false);
    expect(isShaded(O, { elevationDeg: -1, azimuthDeg: 180 }, [BOX])).toBe(false);
  });
  it('uses the point height', () => {
    expect(isShaded({ ...O, z: 1.5 }, { elevationDeg: 30, azimuthDeg: 180 }, [BOX])).toBe(false);
    expect(isShaded({ ...O, z: 0.5 }, { elevationDeg: 30, azimuthDeg: 180 }, [BOX])).toBe(true);
  });
  it('shades a point inside the footprint that is below the top', () => {
    expect(isShaded({ x: 0, y: -2.5, z: 1 }, { elevationDeg: 80, azimuthDeg: 0 }, [BOX])).toBe(
      true,
    );
    expect(isShaded({ x: 0, y: -2.5, z: 3 }, { elevationDeg: 80, azimuthDeg: 0 }, [BOX])).toBe(
      false,
    );
  });

  it('matches the closed form for a long east–west wall', () => {
    // Wall 1000 m long, 0.5 m thick, its face D = 3 m south of the point, H = 2 m tall.
    const wall = {
      polygon: [
        { x: -500, y: -3.5 },
        { x: 500, y: -3.5 },
        { x: 500, y: -3 },
        { x: -500, y: -3 },
      ],
      heightM: 2,
    };
    let checked = 0;
    for (let az = 95; az <= 265; az += 5) {
      for (let el = 1; el < 89; el += 2) {
        const cosG = Math.cos(((az - 180) * Math.PI) / 180);
        const expected = Math.tan((el * Math.PI) / 180) < (2 * cosG) / 3;
        const margin = Math.abs(Math.tan((el * Math.PI) / 180) - (2 * cosG) / 3);
        if (margin < 1e-6) continue;
        expect(isShaded(O, { elevationDeg: el, azimuthDeg: az }, [wall])).toBe(expected);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('pointHeight', () => {
  const plane = {
    // South-facing plane: eave along y = 0, rising 4 m north to the ridge.
    polygon: [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 0, y: 4 },
    ],
    pitchDeg: 20,
    azimuthDeg: 180,
  };
  it('is zero at the eave and rises with the slope', () => {
    expect(pointHeight(plane, { x: 3, y: 0 })).toBeCloseTo(0, 9);
    expect(pointHeight(plane, { x: 3, y: 4 })).toBeCloseTo(4 * Math.tan((20 * Math.PI) / 180), 9);
    expect(pointHeight({ ...plane, pitchDeg: 0 }, { x: 3, y: 4 })).toBe(0);
  });
});

/** A profile with the same output every daylight hour and a fixed beam share. */
function flatProfile(beamShare: number): MonthHourProfile {
  const ac = Array.from({ length: 12 }, () =>
    Array.from({ length: 24 }, (_, h) => (h >= 6 && h < 18 ? 500 : 0)),
  );
  const share = Array.from({ length: 12 }, () => Array.from({ length: 24 }, () => beamShare));
  return { acW: ac, beamShare: share };
}

describe('shadingAnalysis', () => {
  const plane = {
    id: 'p1',
    polygon: [
      { x: -5, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 4 },
      { x: -5, y: 4 },
    ],
    pitchDeg: 0,
    azimuthDeg: 180,
  };
  const panel = (x: number, y: number) => ({
    planeId: 'p1',
    corners: [
      { x: x - 0.5, y: y - 1 },
      { x: x + 0.5, y: y - 1 },
      { x: x + 0.5, y: y + 1 },
      { x: x - 0.5, y: y + 1 },
    ],
  });
  const base = { latDeg: MANILA.lat, lngDeg: MANILA.lng, tzHours: 8, planes: [plane] };

  it('reports a plane with no panels as no loss', () => {
    const r = shadingAnalysis({
      ...base,
      planes: [plane, { ...plane, id: 'p2' }],
      obstructions: [],
      panels: [panel(0, 2)],
      profiles: { p1: flatProfile(0.6) },
    });
    expect(r.planes[1]).toEqual({ planeId: 'p2', lossPct: 0, monthlyLossPct: Array(12).fill(0) });
  });

  it('is zero with no obstructions', () => {
    const r = shadingAnalysis({
      ...base,
      obstructions: [],
      panels: [panel(0, 2)],
      profiles: { p1: flatProfile(0.6) },
    });
    expect(r.panels[0]!.lossPct).toBe(0);
    expect(r.planes[0]!.lossPct).toBe(0);
    expect(r.planes[0]!.monthlyLossPct).toEqual(Array(12).fill(0));
  });

  it('cannot lose more than the beam share, even fully boxed in', () => {
    const tower = {
      polygon: [
        { x: -50, y: -50 },
        { x: 50, y: -50 },
        { x: 50, y: 50 },
        { x: -50, y: 50 },
      ],
      heightM: 100,
    };
    const r = shadingAnalysis({
      ...base,
      obstructions: [tower],
      panels: [panel(0, 2)],
      profiles: { p1: flatProfile(0.6) },
    });
    expect(r.panels[0]!.lossPct).toBeCloseTo(60, 6);
    const none = shadingAnalysis({
      ...base,
      obstructions: [tower],
      panels: [panel(0, 2)],
      profiles: { p1: flatProfile(0) },
    });
    expect(none.panels[0]!.lossPct).toBe(0);
  });

  it('shades the panel next to a tank more than the far one', () => {
    // A 3 m water tank 1 m east of the plane.
    const tank = {
      polygon: [
        { x: 6, y: 1 },
        { x: 8, y: 1 },
        { x: 8, y: 3 },
        { x: 6, y: 3 },
      ],
      heightM: 3,
    };
    const r = shadingAnalysis({
      ...base,
      obstructions: [tank],
      panels: [panel(4, 2), panel(-4, 2)],
      profiles: { p1: flatProfile(1) },
    });
    const [near, far] = r.panels;
    expect(near!.lossPct).toBeGreaterThan(5);
    expect(far!.lossPct).toBeLessThan(near!.lossPct);
    expect(r.planes[0]!.lossPct).toBeCloseTo((near!.lossPct + far!.lossPct) / 2, 9);
    // East obstruction: morning only, so loss sits in the morning hours of every month.
    expect(r.planes[0]!.monthlyLossPct.every((m) => m > 0)).toBe(true);
  });

  it('ignores obstructions with no height and planes without a profile', () => {
    const flat = {
      polygon: [
        { x: -1, y: -3 },
        { x: 1, y: -3 },
        { x: 1, y: -2 },
        { x: -1, y: -2 },
      ],
      heightM: 0,
    };
    const r = shadingAnalysis({
      ...base,
      obstructions: [flat],
      panels: [panel(0, 2)],
      profiles: {},
    });
    expect(r.panels[0]!.lossPct).toBe(0);
  });
});

describe('beamShareFromDni', () => {
  it('splits the plane irradiance into beam and the rest, capped at 1', () => {
    const samples = sunSamples(MANILA.lat, MANILA.lng, 8);
    const dni = Array.from({ length: 12 }, () => Array(24).fill(600));
    const poa = Array.from({ length: 12 }, () => Array(24).fill(800));
    const s = beamShareFromDni(dni, poa, samples, 0, 180);
    const marNoon = samples.find((x) => x.month === 2 && x.hour === 12)!;
    expect(s[2]![12]).toBeCloseTo(
      (600 * Math.sin((marNoon.elevationDeg * Math.PI) / 180)) / 800,
      6,
    );
    expect(s[2]![0]).toBe(0);
    const small = beamShareFromDni(
      dni,
      Array.from({ length: 12 }, () => Array(24).fill(1)),
      samples,
      0,
      180,
    );
    expect(Math.max(...small.flat())).toBe(1);
  });
});

describe('designEnergy', () => {
  const monthly = [100, 110, 130, 130, 125, 105, 95, 95, 105, 105, 90, 80]; // per kWp
  it('applies each month’s shading and adds planes', () => {
    const r = designEnergy({
      planes: [
        { id: 'a', kwp: 3, monthlyKwhPerKwp: monthly, monthlyShadingLossPct: Array(12).fill(10) },
        { id: 'b', kwp: 2, monthlyKwhPerKwp: monthly, monthlyShadingLossPct: Array(12).fill(0) },
      ],
      usageMonthlyKwh: null,
      daytimeSharePct: null,
    });
    const total = monthly.reduce((a, b) => a + b, 0);
    expect(r.kwp).toBe(5);
    expect(r.monthlyKwh[0]).toBeCloseTo(100 * 3 * 0.9 + 100 * 2, 9);
    expect(r.annualKwh).toBeCloseTo(total * 2.7 + total * 2, 6);
    expect(r.perPlane[0]!.shadingLossPct).toBeCloseTo(10, 9);
    expect(r.specificYield).toBeCloseTo(r.annualKwh / 5, 9);
    expect(r.selfUse).toBeNull();
  });

  it('estimates self-use from the daytime share, month by month', () => {
    const r = designEnergy({
      planes: [
        { id: 'a', kwp: 2, monthlyKwhPerKwp: monthly, monthlyShadingLossPct: Array(12).fill(0) },
      ],
      usageMonthlyKwh: Array(12).fill(400),
      daytimeSharePct: 50,
    });
    // 200 kWh of daytime use each month; production is 160–260 kWh.
    expect(r.selfUse!.monthlySelfUsedKwh[2]).toBe(200);
    expect(r.selfUse!.monthlySelfUsedKwh[11]).toBe(160);
    const self = r.selfUse!.monthlySelfUsedKwh.reduce((a, b) => a + b, 0);
    expect(r.selfUse!.selfUsedKwh).toBeCloseTo(self, 9);
    expect(r.selfUse!.exportedKwh).toBeCloseTo(r.annualKwh - self, 9);
    expect(r.selfUse!.selfUsePct).toBeCloseTo((self / r.annualKwh) * 100, 9);
    expect(r.selfUse!.solarSharePct).toBeCloseTo((self / 4800) * 100, 9);
  });

  it('rejects month arrays of the wrong length', () => {
    expect(() =>
      designEnergy({
        planes: [
          { id: 'a', kwp: 1, monthlyKwhPerKwp: [1, 2], monthlyShadingLossPct: Array(12).fill(0) },
        ],
        usageMonthlyKwh: null,
        daytimeSharePct: null,
      }),
    ).toThrow();
  });
});
