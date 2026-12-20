/**
 * Design energy (prompt 11): per-plane profiles from the simulate-energy Edge Function, shading
 * and totals from @vserve/calc. Runs on the server only.
 */
import {
  beamShareFromDni,
  designEnergy,
  type MonthHourProfile,
  panelCorners,
  type SelfUse,
  shadingAnalysis,
  sunSamples,
} from '@vserve/calc';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EnergyProfile, EnergyResponse, PlaneRequest } from '@fn/_shared/energy';
import { accountDriver } from '../auth';
import { createSupabaseServerClient } from '../supabase/server';
import type { Content, PanelProduct } from './content';
import { fakeStudio } from './service';

export type { EnergyProfile };

export interface EnergyReport {
  computedAt: string;
  lossesPct: number;
  kwp: number;
  annualKwh: number;
  specificYield: number;
  monthlyKwh: number[];
  usage: { monthlyKwh: number[]; daytimeSharePct: number | null } | null;
  selfUse: SelfUse | null;
  planes: {
    id: string;
    name: string;
    panelCount: number;
    kwp: number;
    annualKwh: number;
    shadingLossPct: number;
    source: EnergyProfile['source'] | null;
  }[];
  /** Same order as the saved panels. */
  panelLossPct: number[];
  sources: {
    source: EnergyProfile['source'];
    dataset: string;
    apiVersion: string;
    fetchedAt: string;
    stationDistanceM: number | null;
  }[];
  /** Plane names with no energy data (both sources failed, or too many new lookups). */
  missing: string[];
}

export type ER<T> = { ok: true; value: T } | { ok: false; message: string };

export interface EnergyProvider {
  profiles(designId: string, planes: PlaneRequest[]): Promise<ER<EnergyResponse>>;
}

const MESSAGES: Record<number, string> = {
  403: 'Only the owner, an admin, sales or an engineer can run the energy estimate.',
  404: 'That design no longer exists.',
  409: 'This design has no location. Add the map pin on the lead, then start a new design.',
};

class SupabaseEnergyProvider implements EnergyProvider {
  async profiles(designId: string, planes: PlaneRequest[]): Promise<ER<EnergyResponse>> {
    const db: SupabaseClient = await createSupabaseServerClient();
    const { data, error } = await db.functions.invoke('simulate-energy', {
      body: { designId, planes },
    });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status ?? 0;
      return {
        ok: false,
        message: MESSAGES[status] ?? 'Could not reach the energy service. Try again.',
      };
    }
    return { ok: true, value: data as EnergyResponse };
  }
}

/** Test stand-in: a smooth made-up year, clearly labelled, never an API. */
export function fakeProfile(tiltDeg: number, azimuthDeg: number): EnergyProfile {
  const shape = [102, 118, 137, 130, 125, 107, 96, 95, 106, 106, 88, 76];
  // Slightly less from planes that face away from south.
  const f =
    1 -
    0.1 *
      (1 - Math.cos(((azimuthDeg - 180) * Math.PI) / 180)) *
      Math.sin((tiltDeg * Math.PI) / 180);
  const monthly = shape.map((v) => Math.round(v * f * 100) / 100);
  const day = (h: number) => (h >= 6 && h < 18 ? Math.sin(((h + 0.5 - 6) / 12) * Math.PI) : 0);
  const acMh = monthly.map((m) =>
    Array.from({ length: 24 }, (_, h) => Math.round(day(h) * m * 25 * 100) / 100),
  );
  return {
    source: 'pvgis',
    dataset: 'Test data (no API call)',
    apiVersion: 'test',
    stationDistanceM: null,
    tzHours: 8,
    annualKwhPerKwp: monthly.reduce((a, b) => a + b, 0),
    monthlyKwhPerKwp: monthly,
    acMh,
    poaMh: acMh.map((r) => r.map((v) => v * 1.3)),
    dniMh: null,
    beamShareMh: acMh.map((r) => r.map((v) => (v > 0 ? 0.6 : 0))),
    fetchedAt: '2026-12-21T00:00:00.000Z',
  };
}

class FakeEnergyProvider implements EnergyProvider {
  async profiles(designId: string, planes: PlaneRequest[]): Promise<ER<EnergyResponse>> {
    const d = fakeStudio.designs.get(designId);
    if (!d) return { ok: false, message: MESSAGES[404]! };
    if (!d.origin) return { ok: false, message: MESSAGES[409]! };
    return {
      ok: true,
      value: {
        site: { lat: d.origin.lat, lng: d.origin.lng, lossesPct: 14 },
        planes: planes.map((p) => ({
          id: p.id,
          profile: fakeProfile(p.tiltDeg, p.azimuthDeg),
          cached: true,
        })),
      },
    };
  }
}

export function getEnergyProvider(): EnergyProvider | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeEnergyProvider()
    : d === 'supabase'
      ? new SupabaseEnergyProvider()
      : null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Turns a profile into what the shading model needs for one plane. */
export function shadingProfile(
  p: EnergyProfile,
  lat: number,
  lng: number,
  tilt: number,
  az: number,
): MonthHourProfile {
  const beamShare =
    p.beamShareMh ??
    beamShareFromDni(p.dniMh ?? [], p.poaMh, sunSamples(lat, lng, p.tzHours), tilt, az);
  return { acW: p.acMh, beamShare };
}

/** Pure: everything the energy panel shows, from the layout and the plane profiles. */
export function buildEnergyReport(i: {
  content: Content;
  panel: Pick<PanelProduct, 'watts' | 'widthM' | 'heightM'>;
  response: EnergyResponse;
  usageMonthlyKwh: number | null;
  daytimeSharePct: number | null;
  now: string;
}): EnergyReport {
  const { content, panel, response } = i;
  const { lat, lng } = response.site;
  const spec = { widthM: panel.widthM, heightM: panel.heightM, watts: panel.watts };
  const planeById = new Map(content.roofPlanes.map((p) => [p.id, p]));
  const profiles = new Map(response.planes.map((p) => [p.id, p.profile]));
  const counts = new Map<string, number>();
  for (const p of content.panels)
    if (planeById.has(p.planeId)) counts.set(p.planeId, (counts.get(p.planeId) ?? 0) + 1);

  const shadingProfiles: Record<string, MonthHourProfile> = {};
  for (const plane of content.roofPlanes) {
    const p = profiles.get(plane.id);
    if (p)
      shadingProfiles[plane.id] = shadingProfile(p, lat, lng, plane.pitchDeg, plane.azimuthDeg);
  }
  const shading = shadingAnalysis({
    latDeg: lat,
    lngDeg: lng,
    tzHours: 8,
    planes: content.roofPlanes,
    obstructions: content.obstructions.filter((o) => o.kind === 'obstruction'),
    panels: content.panels.map((pn) => {
      const plane = planeById.get(pn.planeId);
      return {
        planeId: pn.planeId,
        corners: plane ? panelCorners(plane, spec, pn) : [{ x: pn.x, y: pn.y }],
      };
    }),
    profiles: shadingProfiles,
  });
  const shadeByPlane = new Map(shading.planes.map((s) => [s.planeId, s]));

  const withData = content.roofPlanes.filter(
    (p) => profiles.get(p.id) && (counts.get(p.id) ?? 0) > 0,
  );
  const usage = i.usageMonthlyKwh !== null ? Array<number>(12).fill(i.usageMonthlyKwh) : null;
  const e = designEnergy({
    planes: withData.map((p) => ({
      id: p.id,
      kwp: ((counts.get(p.id) ?? 0) * panel.watts) / 1000,
      monthlyKwhPerKwp: profiles.get(p.id)!.monthlyKwhPerKwp,
      monthlyShadingLossPct: shadeByPlane.get(p.id)?.monthlyLossPct ?? Array(12).fill(0),
    })),
    usageMonthlyKwh: usage,
    daytimeSharePct: i.daytimeSharePct,
  });
  const ePlane = new Map(e.perPlane.map((p) => [p.id, p]));

  const sources = new Map<string, EnergyReport['sources'][number]>();
  for (const p of response.planes)
    if (p.profile)
      sources.set(`${p.profile.source}|${p.profile.dataset}`, {
        source: p.profile.source,
        dataset: p.profile.dataset,
        apiVersion: p.profile.apiVersion,
        fetchedAt: p.profile.fetchedAt,
        stationDistanceM: p.profile.stationDistanceM,
      });

  return {
    computedAt: i.now,
    lossesPct: response.site.lossesPct,
    kwp: e.kwp,
    annualKwh: Math.round(e.annualKwh),
    specificYield: Math.round(e.specificYield),
    monthlyKwh: e.monthlyKwh.map((v) => Math.round(v)),
    usage: usage ? { monthlyKwh: usage, daytimeSharePct: i.daytimeSharePct } : null,
    selfUse: e.selfUse
      ? {
          ...e.selfUse,
          monthlySelfUsedKwh: e.selfUse.monthlySelfUsedKwh.map((v) => Math.round(v)),
          selfUsedKwh: Math.round(e.selfUse.selfUsedKwh),
          exportedKwh: Math.round(e.selfUse.exportedKwh),
          selfUsePct: r1(e.selfUse.selfUsePct),
          solarSharePct: r1(e.selfUse.solarSharePct),
        }
      : null,
    planes: content.roofPlanes.map((p) => ({
      id: p.id,
      name: p.name || 'Plane',
      panelCount: counts.get(p.id) ?? 0,
      kwp: ((counts.get(p.id) ?? 0) * panel.watts) / 1000,
      annualKwh: Math.round(ePlane.get(p.id)?.annualKwh ?? 0),
      shadingLossPct: r1(ePlane.get(p.id)?.shadingLossPct ?? shadeByPlane.get(p.id)?.lossPct ?? 0),
      source: profiles.get(p.id)?.source ?? null,
    })),
    panelLossPct: shading.panels.map((p) => r1(p.lossPct)),
    sources: [...sources.values()],
    missing: content.roofPlanes
      .filter((p) => (counts.get(p.id) ?? 0) > 0 && !profiles.get(p.id))
      .map((p) => p.name || 'Plane'),
  };
}
