import { randomUUID } from 'node:crypto';
import type { RoofResult } from '@fn/_shared/roof';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeRequests } from '../requests/service';
import { createSupabaseServerClient } from '../supabase/server';

export type LookupReply =
  | { ok: true; found: true; result: RoofResult }
  | { ok: true; found: false }
  | {
      ok: false;
      reason: 'signed_out' | 'daily_limit' | 'site_limit' | 'not_configured' | 'failed';
    };

export interface ManualRow {
  lat: number;
  lng: number;
  panels: number;
  kwp: number;
  annualKwh: number;
  segment: unknown;
}
export type SaveReply = { ok: true; id: string } | { ok: false; reason: 'signed_out' | 'failed' };

export interface RoofService {
  lookup(lat: number, lng: number): Promise<LookupReply>;
  saveManual(r: ManualRow): Promise<SaveReply>;
  /** Puts the check on the customer's solar profile. */
  use(id: string): Promise<boolean>;
}

class SupabaseRoof implements RoofService {
  async lookup(lat: number, lng: number): Promise<LookupReply> {
    const db = await createSupabaseServerClient();
    if (!(await db.auth.getUser()).data.user) return { ok: false, reason: 'signed_out' };
    const { data, error } = await db.functions.invoke('roof-check', { body: { lat, lng } });
    if (error) {
      const res = (error as { context?: Response }).context;
      const code = await res
        ?.json?.()
        .then((j: { error?: string }) => j.error)
        .catch(() => undefined);
      const known = ['signed_out', 'daily_limit', 'site_limit', 'not_configured'] as const;
      return { ok: false, reason: known.find((k) => k === code) ?? 'failed' };
    }
    return data.found
      ? { ok: true, found: true, result: data.result as RoofResult }
      : { ok: true, found: false };
  }
  async saveManual(r: ManualRow): Promise<SaveReply> {
    const db = await createSupabaseServerClient();
    if (!(await db.auth.getUser()).data.user) return { ok: false, reason: 'signed_out' };
    const { data, error } = await db.rpc('save_manual_roof_check', {
      p_lat: r.lat,
      p_lng: r.lng,
      p_segments: [r.segment],
      p_panels: r.panels,
      p_kwp: r.kwp,
      p_kwh: r.annualKwh,
    });
    return error ? { ok: false, reason: 'failed' } : { ok: true, id: data as string };
  }
  async use(id: string) {
    const { error } = await (
      await createSupabaseServerClient()
    ).rpc('use_roof_check', { p_check: id });
    return !error;
  }
}

// ---------------------------------------------------------------- local test stand-in
interface FCheck {
  ownerId: string;
  lat: number;
  lng: number;
  source: 'solar_api' | 'manual';
  panels: number;
  kwp: number;
  annualKwh: number;
}
const g = globalThis as unknown as {
  __vsFakeRoof?: { checks: Map<string, FCheck>; lookups: Map<string, number> };
};
const store = (g.__vsFakeRoof ??= { checks: new Map(), lookups: new Map() });

/** Pins north of 20° have no roof data, to test that path. */
class FakeRoof implements RoofService {
  private uid = () => new FakeAccountService().currentUserId();
  async lookup(lat: number, lng: number): Promise<LookupReply> {
    const ownerId = await this.uid();
    if (!ownerId) return { ok: false, reason: 'signed_out' };
    const used = store.lookups.get(ownerId) ?? 0;
    if (used >= 5) return { ok: false, reason: 'daily_limit' };
    store.lookups.set(ownerId, used + 1);
    if (lat > 20) return { ok: true, found: false };
    const id = randomUUID();
    store.checks.set(id, {
      ownerId,
      lat,
      lng,
      source: 'solar_api',
      panels: 14,
      kwp: 5.6,
      annualKwh: 7224,
    });
    const box = (i: number): [number, number][] => [
      [lat, lng + i * 1e-5],
      [lat, lng + (i + 0.9) * 1e-5],
      [lat + 1.6e-5, lng + (i + 0.9) * 1e-5],
      [lat + 1.6e-5, lng + i * 1e-5],
    ];
    return {
      ok: true,
      found: true,
      result: {
        id,
        source: 'solar_api',
        quality: 'BASE',
        imageryDate: '2025-01-15',
        panels: 14,
        panelWatts: 400,
        kwp: 5.6,
        annualKwh: 7224,
        lossesPct: 14,
        best: { pitchDeg: 15, azimuthDeg: 135 },
        outlines: Array.from({ length: 14 }, (_, i) => box(i)),
        left: 4 - used,
      },
    };
  }
  async saveManual(r: ManualRow): Promise<SaveReply> {
    const ownerId = await this.uid();
    if (!ownerId) return { ok: false, reason: 'signed_out' };
    const id = randomUUID();
    store.checks.set(id, { ...r, ownerId, source: 'manual' });
    return { ok: true, id };
  }
  async use(id: string) {
    const c = store.checks.get(id);
    if (!c || c.ownerId !== (await this.uid())) return false;
    const roofCheck = {
      source: c.source,
      estKwp: c.kwp,
      maxPanels: c.panels,
      estAnnualKwh: c.annualKwh,
      imageryQuality: c.source === 'solar_api' ? 'BASE' : null,
    };
    const p = [...fakeRequests.profiles.values()].find((x) => x.ownerId === c.ownerId);
    if (p) Object.assign(p, { lat: c.lat, lng: c.lng, roofCheck });
    else {
      const pid = randomUUID();
      fakeRequests.profiles.set(pid, {
        id: pid,
        ownerId: c.ownerId,
        address: '',
        barangay: '',
        city: '',
        province: '',
        lat: c.lat,
        lng: c.lng,
        propertyType: 'house',
        roofType: 'metal',
        utility: '',
        monthlyKwh: 0,
        goal: 'save',
        timelineMonths: null,
        budgetCentavos: 0,
        financingInterest: false,
        roofCheck,
      });
    }
    return true;
  }
}

/** Null when accounts are not configured. */
export function getRoofService(): RoofService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeRoof() : d === 'supabase' ? new SupabaseRoof() : null;
}
