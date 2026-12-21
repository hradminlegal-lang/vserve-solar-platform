/**
 * Prompt 10: roof geometry and panel layout. Written before src/roof.ts.
 * - Rectangle auto-fill equals the panelFit golden vectors.
 * - Local metre projection: area and distance within 1% on 10–30 m roofs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { panelFit } from '../src/design';
import {
  azimuthFromEave,
  cellAt,
  distance,
  edgeSetbacks,
  fillPlane,
  insetPolygon,
  type LatLng,
  panelCorners,
  polygonArea,
  type Pt,
  type RoofPlane,
  toLatLng,
  toLocal,
} from '../src/roof';

const golden = JSON.parse(
  readFileSync(new URL('../../../tests/golden/panelFit.json', import.meta.url), 'utf8'),
) as {
  vectors: {
    label: string;
    input: Parameters<typeof panelFit>[0];
    expected: ReturnType<typeof panelFit>;
  }[];
};

/** A rectangle plane, width along the eave and height up the slope (both on the roof surface). */
function rectPlane(
  w: number,
  h: number,
  setback: number,
  pitchDeg = 0,
  azimuthDeg = 180,
): RoofPlane {
  const hh = h * Math.cos((pitchDeg * Math.PI) / 180); // horizontal depth as seen from above
  const az = (azimuthDeg * Math.PI) / 180;
  const down = { x: Math.sin(az), y: Math.cos(az) }; // facing direction
  const along = { x: Math.cos(az), y: -Math.sin(az) };
  const P = (u: number, v: number): Pt => ({
    x: along.x * u - down.x * v,
    y: along.y * u - down.y * v,
  });
  return {
    id: 'p1',
    polygon: [P(0, 0), P(w, 0), P(w, hh), P(0, hh)],
    pitchDeg,
    azimuthDeg,
    setbacks: { edgeM: setback, ridgeM: setback },
    orientation: 'auto',
  };
}

describe('rectangle auto-fill equals panelFit', () => {
  for (const v of golden.vectors) {
    it(v.label, () => {
      const i = v.input;
      const plane = rectPlane(i.planeWidthM, i.planeHeightM, i.setbackM);
      const r = fillPlane(
        plane,
        { widthM: i.panelWidthM, heightM: i.panelHeightM, watts: i.panelWatts },
        [],
        i.gapM,
        i.maxPanels,
      );
      expect(r.count).toBe(panelFit(i).panels);
      expect(r.count).toBe(v.expected.panels);
      expect(r.orientation).toBe(v.expected.orientation);
      expect(r.kwp).toBeCloseTo(v.expected.kwp, 6);
    });
  }

  it('the same on pitched planes facing any direction (surface size is what counts)', () => {
    const i = golden.vectors[0]!.input;
    for (const [pitch, az] of [
      [30, 180],
      [15, 90],
      [22, 37],
    ] as const) {
      const r = fillPlane(
        rectPlane(i.planeWidthM, i.planeHeightM, i.setbackM, pitch, az),
        { widthM: i.panelWidthM, heightM: i.panelHeightM, watts: 600 },
        [],
        i.gapM,
      );
      expect(r.count).toBe(golden.vectors[0]!.expected.panels);
    }
  });

  it('a range of sizes and setbacks', () => {
    for (let w = 2; w <= 14; w += 1.7)
      for (let h = 2; h <= 9; h += 1.3)
        for (const s of [0, 0.3, 0.4]) {
          const input = {
            planeWidthM: w,
            planeHeightM: h,
            setbackM: s,
            gapM: 0.02,
            panelWidthM: 1.134,
            panelHeightM: 2.382,
            panelWatts: 600,
          };
          const r = fillPlane(
            rectPlane(w, h, s, 20, 200),
            { widthM: 1.134, heightM: 2.382, watts: 600 },
            [],
            0.02,
          );
          expect(r.count, `${w}×${h} s${s}`).toBe(panelFit(input).panels);
        }
  });
});

describe('setbacks, obstructions and odd shapes', () => {
  const panel = { widthM: 1.134, heightM: 2.382, watts: 600 };
  it('the ridge edge gets the ridge setback', () => {
    const p = { ...rectPlane(8, 5, 0.4, 25, 180), setbacks: { edgeM: 0.4, ridgeM: 0.6 } };
    // Edges: eave, side, ridge, side (the plane faces south; the ridge is the north edge).
    expect(edgeSetbacks(p)).toEqual([0.4, 0.4, 0.6, 0.4]);
    // A flat roof has no ridge.
    expect(edgeSetbacks({ ...p, pitchDeg: 0 })).toEqual([0.4, 0.4, 0.4, 0.4]);
  });
  it('inset keeps the shape and moves each edge by its own distance', () => {
    const sq: Pt[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
      { x: 0, y: 6 },
    ];
    const inner = insetPolygon(sq, [1, 0.5, 2, 0.5])!;
    expect(polygonArea(inner)).toBeCloseTo((10 - 1) * (6 - 3), 9);
    expect(insetPolygon(sq, [4, 4, 4, 4])).toBeNull();
  });
  it('panels avoid obstructions and keep-out zones', () => {
    const plane = rectPlane(8, 5, 0.4);
    const full = fillPlane(plane, panel, [], 0.02).count;
    const tank = {
      id: 't',
      kind: 'obstruction' as const,
      heightM: 1.5,
      polygon: [
        { x: -4.2, y: 1.5 },
        { x: -3.2, y: 1.5 },
        { x: -3.2, y: 2.5 },
        { x: -4.2, y: 2.5 },
      ],
    };
    const r = fillPlane(plane, panel, [tank], 0.02);
    expect(r.count).toBeLessThan(full);
    for (const p of r.panels) {
      const c = panelCorners(plane, panel, p);
      const xs = c.map((q) => q.x);
      const ys = c.map((q) => q.y);
      const overlaps =
        Math.max(...xs) > -4.2 &&
        Math.min(...xs) < -3.2 &&
        Math.max(...ys) > 1.5 &&
        Math.min(...ys) < 2.5;
      expect(overlaps).toBe(false);
    }
  });
  it('L-shaped roofs fill both legs, panels stay inside', () => {
    const L: RoofPlane = {
      id: 'L',
      pitchDeg: 0,
      azimuthDeg: 180,
      setbacks: { edgeM: 0.3, ridgeM: 0.3 },
      orientation: 'portrait',
      polygon: [
        { x: 0, y: 0 },
        { x: -10, y: 0 },
        { x: -10, y: 3 },
        { x: -3, y: 3 },
        { x: -3, y: 8 },
        { x: 0, y: 8 },
      ],
    };
    const r = fillPlane(L, panel, [], 0.02);
    expect(r.count).toBeGreaterThanOrEqual(5);
    for (const p of r.panels)
      for (const c of panelCorners(L, panel, p))
        expect(!(c.x < -3 - 1e-6 && c.y > 3 + 1e-6)).toBe(true);
  });
  it('clicking adds a panel on the grid only where one fits', () => {
    const plane = rectPlane(8, 5, 0.4);
    const r = fillPlane(plane, panel, [], 0.02);
    const removed = r.panels.slice(1);
    const at = r.panels[0]!;
    expect(
      cellAt(plane, panel, [], 0.02, r.orientation!, { x: at.x, y: at.y }, removed),
    ).toMatchObject({ x: expect.closeTo(at.x, 6), y: expect.closeTo(at.y, 6) });
    expect(
      cellAt(plane, panel, [], 0.02, r.orientation!, { x: at.x, y: at.y }, r.panels),
    ).toBeNull(); // taken
    expect(cellAt(plane, panel, [], 0.02, r.orientation!, { x: 50, y: 50 }, removed)).toBeNull(); // off the roof
  });
});

describe('local metres from latitude and longitude', () => {
  const R = 6371008.8;
  const hav = (a: LatLng, b: LatLng) => {
    const r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r;
    const dLng = (b.lng - a.lng) * r;
    const s =
      Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  };
  const origins: LatLng[] = [
    { lat: 14.2716, lng: 121.0687 }, // Laguna
    { lat: 10.3157, lng: 123.8854 }, // Cebu
    { lat: 18.1978, lng: 120.5936 }, // Ilocos Norte
    { lat: 6.9214, lng: 122.079 }, // Zamboanga
  ];
  it('distances within 1% for 10–30 m', () => {
    for (const o of origins)
      for (const [dLat, dLng] of [
        [0.00009, 0],
        [0, 0.0001],
        [0.00015, 0.00021],
        [-0.0002, 0.00012],
      ] as const) {
        const a = { lat: o.lat + 0.00003, lng: o.lng - 0.00002 };
        const b = { lat: a.lat + dLat, lng: a.lng + dLng };
        const truth = hav(a, b);
        expect(truth).toBeGreaterThan(9);
        expect(truth).toBeLessThan(31);
        expect(Math.abs(distance(toLocal(o, a), toLocal(o, b)) - truth) / truth).toBeLessThan(0.01);
      }
  });
  it('areas within 1% for a 20 × 15 m roof', () => {
    for (const o of origins) {
      const mLat = hav(o, { lat: o.lat + 0.001, lng: o.lng }) / 0.001;
      const mLng = hav(o, { lat: o.lat, lng: o.lng + 0.001 }) / 0.001;
      const corners = [
        { lat: o.lat, lng: o.lng },
        { lat: o.lat, lng: o.lng + 20 / mLng },
        { lat: o.lat + 15 / mLat, lng: o.lng + 20 / mLng },
        { lat: o.lat + 15 / mLat, lng: o.lng },
      ];
      expect(Math.abs(polygonArea(corners.map((c) => toLocal(o, c))) - 300) / 300).toBeLessThan(
        0.01,
      );
    }
  });
  it('round-trips', () => {
    const o = origins[0]!;
    const p = { lat: o.lat + 0.0002, lng: o.lng - 0.00013 };
    const back = toLatLng(o, toLocal(o, p));
    expect(back.lat).toBeCloseTo(p.lat, 9);
    expect(back.lng).toBeCloseTo(p.lng, 9);
  });
});

describe('edge cases', () => {
  it('finds the azimuth a plane faces from its eave', () => {
    expect(azimuthFromEave({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 })).toBeCloseTo(180, 9);
    expect(azimuthFromEave({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -5 })).toBeCloseTo(0, 9);
  });

  it('insets an outline with a point in the middle of a straight edge', () => {
    const r = insetPolygon(
      [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      [1, 1, 1, 1, 1],
    );
    expect(r).not.toBeNull();
    expect(polygonArea(r!)).toBeCloseTo(64, 6);
  });

  it('gives the same setbacks whichever way the outline is drawn', () => {
    const p = rectPlane(10, 6, 0.5, 20);
    p.setbacks = { edgeM: 0.3, ridgeM: 0.9 };
    const reversed = { ...p, polygon: [...p.polygon].reverse() };
    expect([...edgeSetbacks(reversed)].sort()).toEqual([...edgeSetbacks(p)].sort());
    expect(edgeSetbacks(reversed)).toContain(0.9);
  });

  it('fills landscape only when the plane is set to landscape', () => {
    const p = { ...rectPlane(10, 6, 0.3), orientation: 'landscape' as const };
    const r = fillPlane(p, { widthM: 1.1, heightM: 2.3, watts: 600 }, [], 0.02);
    expect(r.orientation).toBe('landscape');
    expect(r.count).toBeGreaterThan(0);
  });
});
