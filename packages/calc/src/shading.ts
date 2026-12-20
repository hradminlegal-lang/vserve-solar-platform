/**
 * Sun position, obstruction shading and design energy (docs/design-studio.md steps 4–5).
 *
 * Coordinates match roof.ts: local metres, x east, y north. Heights are metres above the eave
 * level, which all roof planes are assumed to share. Obstruction heights are entered the same way.
 *
 * Shading model: a point is shaded when the ray toward the sun passes through an obstruction's
 * prism (its outline extruded to its height). Only beam (direct) light is blocked; diffuse and
 * reflected light are kept. Losses are weighted by the plane's own hourly energy profile, so a
 * cloudy month's shade counts for less. Linear model: string mismatch and bypass diodes are not
 * modelled, so real losses on string inverters can be higher.
 */
import { z } from 'zod';
import { pointInPolygon, type Pt } from './roof';
import { systemProduction } from './design';

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface SunPos {
  elevationDeg: number;
  /** Degrees clockwise from north. */
  azimuthDeg: number;
}

/** NOAA solar position (no refraction correction). Accurate to about 0.1° for 1950–2050. */
export function sunPosition(date: Date, latDeg: number, lngDeg: number): SunPos {
  const jd = date.getTime() / 86_400_000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(rad(m)) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(rad(2 * m)) * (0.019993 - 0.000101 * t) +
    Math.sin(rad(3 * m)) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(rad(omega));
  const decl = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lambda)));
  const y = Math.tan(rad(eps / 2)) ** 2;
  const eot =
    4 *
    deg(
      y * Math.sin(2 * rad(l0)) -
        2 * e * Math.sin(rad(m)) +
        4 * e * y * Math.sin(rad(m)) * Math.cos(2 * rad(l0)) -
        0.5 * y * y * Math.sin(4 * rad(l0)) -
        1.25 * e * e * Math.sin(2 * rad(m)),
    );
  const utcMin =
    date.getUTCHours() * 60 +
    date.getUTCMinutes() +
    date.getUTCSeconds() / 60 +
    date.getUTCMilliseconds() / 60000;
  const tst = (((utcMin + eot + 4 * lngDeg) % 1440) + 1440) % 1440;
  let ha = tst / 4 - 180;
  if (ha < -180) ha += 360;
  const lat = rad(latDeg);
  const h = rad(ha);
  const cosZ = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(h);
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZ)));
  const az =
    deg(Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat))) +
    180;
  return { elevationDeg: 90 - deg(zen), azimuthDeg: ((az % 360) + 360) % 360 };
}

export interface SunSample extends SunPos {
  month: number;
  hour: number;
}

/** Typical year: the 15th of each month at each mid-hour, local standard time (no DST in PH). */
export function sunSamples(latDeg: number, lngDeg: number, tzHours: number): SunSample[] {
  const out: SunSample[] = [];
  for (let month = 0; month < 12; month++)
    for (let hour = 0; hour < 24; hour++) {
      const d = new Date(Date.UTC(2023, month, 15, 0, 30) + (hour - tzHours) * 3_600_000);
      out.push({ month, hour, ...sunPosition(d, latDeg, lngDeg) });
    }
  return out;
}

/** Cosine of the angle between the sun and the panel's normal (negative when the sun is behind). */
export function cosIncidence(sun: SunPos, tiltDeg: number, planeAzimuthDeg: number): number {
  const el = rad(sun.elevationDeg);
  const t = rad(tiltDeg);
  return (
    Math.cos(el) * Math.sin(t) * Math.cos(rad(sun.azimuthDeg - planeAzimuthDeg)) +
    Math.sin(el) * Math.cos(t)
  );
}

export interface Pt3 extends Pt {
  z: number;
}
export interface ShadeObstruction {
  polygon: Pt[];
  heightM: number;
}

/** Smallest t ≥ 0 at which p + t·d enters the polygon, or null if it never does. */
function entry(p: Pt, d: Pt, poly: Pt[]): number | null {
  if (pointInPolygon(p, poly)) return 0;
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const ax = a.x - p.x;
    const ay = a.y - p.y;
    const t = (ax * ey - ay * ex) / den;
    const s = (ax * d.y - ay * d.x) / den;
    if (t >= 0 && s >= 0 && s <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}

/** True when an obstruction blocks the direct sun at point p. */
export function isShaded(p: Pt3, sun: SunPos, obstructions: ShadeObstruction[]): boolean {
  if (sun.elevationDeg <= 0) return false;
  const d = { x: Math.sin(rad(sun.azimuthDeg)), y: Math.cos(rad(sun.azimuthDeg)) };
  const rise = Math.tan(rad(sun.elevationDeg));
  for (const o of obstructions) {
    if (o.heightM <= p.z) continue;
    const t = entry(p, d, o.polygon);
    if (t !== null && p.z + t * rise < o.heightM) return true;
  }
  return false;
}

export interface ShadePlane {
  id: string;
  polygon: Pt[];
  pitchDeg: number;
  azimuthDeg: number;
}

/** Height of a point on a plane above its eave (the plane's lowest corner). */
export function pointHeight(plane: Omit<ShadePlane, 'id'>, p: Pt): number {
  if (plane.pitchDeg <= 0) return 0;
  const up = { x: -Math.sin(rad(plane.azimuthDeg)), y: -Math.cos(rad(plane.azimuthDeg)) };
  const along = (q: Pt) => q.x * up.x + q.y * up.y;
  const eave = Math.min(...plane.polygon.map(along));
  return Math.max(0, along(p) - eave) * Math.tan(rad(plane.pitchDeg));
}

/** 12 months × 24 local hours. */
export type MonthHour = number[][];
export interface MonthHourProfile {
  /** Mean AC output in that month-hour (any unit; only the shape is used). */
  acW: MonthHour;
  /** Beam share of the plane's irradiance, 0–1. */
  beamShare: MonthHour;
}

/** Beam share for a plane from direct normal irradiance and total plane irradiance. */
export function beamShareFromDni(
  dni: MonthHour,
  poa: MonthHour,
  samples: SunSample[],
  tiltDeg: number,
  planeAzimuthDeg: number,
): MonthHour {
  const out = Array.from({ length: 12 }, () => Array<number>(24).fill(0));
  for (const s of samples) {
    const total = poa[s.month]?.[s.hour] ?? 0;
    if (s.elevationDeg <= 0 || total <= 0) continue;
    const beam =
      (dni[s.month]?.[s.hour] ?? 0) * Math.max(0, cosIncidence(s, tiltDeg, planeAzimuthDeg));
    out[s.month]![s.hour] = Math.min(1, beam / total);
  }
  return out;
}

export interface ShadePanel {
  planeId: string;
  /** Corners as seen from above. */
  corners: Pt[];
}

export interface ShadingInput {
  latDeg: number;
  lngDeg: number;
  tzHours: number;
  planes: ShadePlane[];
  obstructions: ShadeObstruction[];
  panels: ShadePanel[];
  profiles: Record<string, MonthHourProfile>;
}
export interface ShadingResult {
  panels: { lossPct: number }[];
  planes: { planeId: string; lossPct: number; monthlyLossPct: number[] }[];
}

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Annual and monthly shading loss per panel and per plane. */
export function shadingAnalysis(i: ShadingInput): ShadingResult {
  const samples = sunSamples(i.latDeg, i.lngDeg, i.tzHours).filter((s) => s.elevationDeg > 0);
  const obs = i.obstructions.filter((o) => o.heightM > 0 && o.polygon.length >= 3);
  const planes = new Map(i.planes.map((p) => [p.id, p]));

  const perPanel = i.panels.map((panel) => {
    const plane = planes.get(panel.planeId);
    const prof = i.profiles[panel.planeId];
    const lost = Array<number>(12).fill(0);
    const total = Array<number>(12).fill(0);
    if (!plane || !prof || obs.length === 0) return { lost, total, ok: !!plane && !!prof };
    const n = panel.corners.length;
    const c = {
      x: panel.corners.reduce((a, q) => a + q.x, 0) / n,
      y: panel.corners.reduce((a, q) => a + q.y, 0) / n,
    };
    // Centre plus corners pulled 20% toward it.
    const pts: Pt3[] = [
      c,
      ...panel.corners.map((q) => ({ x: c.x + 0.8 * (q.x - c.x), y: c.y + 0.8 * (q.y - c.y) })),
    ].map((q) => ({ ...q, z: pointHeight(plane, q) }));
    for (const s of samples) {
      const ac = prof.acW[s.month]?.[s.hour] ?? 0;
      if (ac <= 0) continue;
      const share = prof.beamShare[s.month]?.[s.hour] ?? 0;
      const shaded = pts.filter((p) => isShaded(p, s, obs)).length / pts.length;
      lost[s.month]! += ac * share * shaded;
      total[s.month]! += ac;
    }
    return { lost, total, ok: true };
  });

  const panelLoss = perPanel.map((p) => {
    const l = p.lost.reduce((a, v, m) => a + v * DAYS[m]!, 0);
    const t = p.total.reduce((a, v, m) => a + v * DAYS[m]!, 0);
    return t > 0 ? (l / t) * 100 : 0;
  });

  const result: ShadingResult = { panels: panelLoss.map((lossPct) => ({ lossPct })), planes: [] };
  for (const plane of i.planes) {
    const idx = i.panels.map((p, k) => (p.planeId === plane.id ? k : -1)).filter((k) => k >= 0);
    if (idx.length === 0) {
      result.planes.push({ planeId: plane.id, lossPct: 0, monthlyLossPct: Array(12).fill(0) });
      continue;
    }
    const monthlyLossPct = Array.from({ length: 12 }, (_, m) => {
      const v = idx.map((k) => {
        const t = perPanel[k]!.total[m]!;
        return t > 0 ? (perPanel[k]!.lost[m]! / t) * 100 : 0;
      });
      return v.reduce((a, b) => a + b, 0) / v.length;
    });
    const lossPct = idx.reduce((a, k) => a + panelLoss[k]!, 0) / idx.length;
    result.planes.push({ planeId: plane.id, lossPct, monthlyLossPct });
  }
  return result;
}

// ------------------------------------------------------------------ design energy
const Months = z.array(z.number().nonnegative()).length(12);
export const DesignEnergyInputSchema = z.object({
  planes: z.array(
    z.object({
      id: z.string(),
      kwp: z.number().nonnegative(),
      monthlyKwhPerKwp: Months,
      monthlyShadingLossPct: z.array(z.number().min(0).max(100)).length(12),
    }),
  ),
  usageMonthlyKwh: Months.nullable(),
  daytimeSharePct: z.number().min(0).max(100).nullable(),
});
export type DesignEnergyInput = z.infer<typeof DesignEnergyInputSchema>;

export interface DesignEnergyResult {
  kwp: number;
  annualKwh: number;
  specificYield: number;
  monthlyKwh: number[];
  perPlane: {
    id: string;
    kwp: number;
    annualKwh: number;
    shadingLossPct: number;
    monthlyKwh: number[];
  }[];
  selfUse: null | {
    monthlySelfUsedKwh: number[];
    selfUsedKwh: number;
    exportedKwh: number;
    /** Share of production used on site. */
    selfUsePct: number;
    /** Share of the customer's use covered by solar. */
    solarSharePct: number;
  };
}

export type SelfUse = NonNullable<DesignEnergyResult['selfUse']>;

/** Monthly and annual production for a design, with shading, and a self-use estimate. */
export function designEnergy(raw: DesignEnergyInput): DesignEnergyResult {
  const i = DesignEnergyInputSchema.parse(raw);
  const perPlane = i.planes.map((p) => {
    const unshaded = p.monthlyKwhPerKwp.map((v) => v * p.kwp);
    const monthlyKwh = unshaded.map((v, m) => v * (1 - p.monthlyShadingLossPct[m]! / 100));
    const u = unshaded.reduce((a, b) => a + b, 0);
    const s = monthlyKwh.reduce((a, b) => a + b, 0);
    return {
      id: p.id,
      kwp: p.kwp,
      annualKwh: s,
      shadingLossPct: u > 0 ? (1 - s / u) * 100 : 0,
      monthlyKwh,
      unshaded: u,
    };
  });
  const sys = systemProduction(
    perPlane.map((p) => ({
      kwp: p.kwp,
      specificYieldKwhPerKwp: p.kwp > 0 ? p.unshaded / p.kwp : 0,
      shadingLossPct: Math.min(100, Math.max(0, p.shadingLossPct)),
    })),
  );
  const monthlyKwh = Array.from({ length: 12 }, (_, m) =>
    perPlane.reduce((a, p) => a + p.monthlyKwh[m]!, 0),
  );

  let selfUse: DesignEnergyResult['selfUse'] = null;
  if (i.usageMonthlyKwh && i.daytimeSharePct !== null) {
    const usage = i.usageMonthlyKwh;
    const share = i.daytimeSharePct / 100;
    const monthlySelfUsedKwh = monthlyKwh.map((p, m) => Math.min(p, usage[m]! * share));
    const selfUsedKwh = monthlySelfUsedKwh.reduce((a, b) => a + b, 0);
    const used = usage.reduce((a, b) => a + b, 0);
    selfUse = {
      monthlySelfUsedKwh,
      selfUsedKwh,
      exportedKwh: Math.max(0, sys.annualKwh - selfUsedKwh),
      selfUsePct: sys.annualKwh > 0 ? (selfUsedKwh / sys.annualKwh) * 100 : 0,
      solarSharePct: used > 0 ? (selfUsedKwh / used) * 100 : 0,
    };
  }
  return {
    kwp: sys.kwp,
    annualKwh: sys.annualKwh,
    specificYield: sys.specificYield,
    monthlyKwh,
    perPlane: perPlane.map(({ unshaded: _u, ...p }) => p),
    selfUse,
  };
}
