import type { SupabaseClient } from '@supabase/supabase-js';
import type { FieldMap } from '@fn/_shared/ad-leads';
import { randomBytes } from 'node:crypto';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { createSupabaseServerClient } from '../supabase/server';

export interface AdStatus {
  google: { lastLeadAt: string | null; fieldMap: FieldMap } | null;
  meta: {
    pageId: string;
    tokenSavedAt: string | null;
    lastLeadAt: string | null;
    fieldMap: FieldMap;
  } | null;
  leads30d: number;
}
export type AR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface AdsService {
  status(companyId: string): Promise<AdStatus>;
  createGoogleKey(companyId: string): Promise<AR<string>>;
  connectMeta(companyId: string, pageId: string, token: string | null): Promise<AR>;
  saveFieldMap(companyId: string, provider: 'meta' | 'google', map: FieldMap): Promise<AR>;
}

const MANAGERS = 'Only the owner or an admin can connect ads.';

class SupabaseAdsService implements AdsService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async status(companyId: string): Promise<AdStatus> {
    const db = await this.db();
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [{ data: conns }, { data: saved }, { count }] = await Promise.all([
      db
        .from('ad_connections')
        .select('provider, enabled, meta_page_id, field_map, last_lead_at')
        .eq('company_id', companyId),
      db.rpc('meta_token_saved_at', { p_company: companyId }),
      db
        .from('ad_lead_receipts')
        .select('external_id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .gte('received_at', since),
    ]);
    const g = conns?.find((c) => c.provider === 'google' && c.enabled);
    const m = conns?.find((c) => c.provider === 'meta' && c.enabled);
    return {
      google: g ? { lastLeadAt: g.last_lead_at, fieldMap: g.field_map ?? {} } : null,
      meta: m
        ? {
            pageId: m.meta_page_id,
            tokenSavedAt: (saved as string | null) ?? null,
            lastLeadAt: m.last_lead_at,
            fieldMap: m.field_map ?? {},
          }
        : null,
      leads30d: count ?? 0,
    };
  }
  async createGoogleKey(companyId: string): Promise<AR<string>> {
    const { data, error } = await (
      await this.db()
    ).rpc('create_google_key', { p_company: companyId });
    return error ? { ok: false, message: MANAGERS } : { ok: true, value: data as string };
  }
  async connectMeta(companyId: string, pageId: string, token: string | null): Promise<AR> {
    const db = await this.db();
    const { error } = await db
      .from('ad_connections')
      .upsert(
        { company_id: companyId, provider: 'meta', meta_page_id: pageId, enabled: true },
        { onConflict: 'company_id,provider' },
      );
    if (error)
      return {
        ok: false,
        message: error.code === '23505' ? 'That Page is connected to another company.' : MANAGERS,
      };
    if (token) {
      const t = await db.rpc('set_meta_page_token', { p_company: companyId, p_token: token });
      if (t.error)
        return {
          ok: false,
          message:
            t.error.message === 'invalid token'
              ? 'That does not look like a Page access token.'
              : MANAGERS,
        };
    }
    return { ok: true, value: undefined };
  }
  async saveFieldMap(companyId: string, provider: 'meta' | 'google', map: FieldMap): Promise<AR> {
    const { data, error } = await (await this.db())
      .from('ad_connections')
      .update({ field_map: map })
      .eq('company_id', companyId)
      .eq('provider', provider)
      .select('id');
    return error || !data?.length
      ? { ok: false, message: MANAGERS }
      : { ok: true, value: undefined };
  }
}

interface FakeConn {
  pageId: string | null;
  keyHash: string | null;
  tokenSavedAt: string | null;
  fieldMap: FieldMap;
}
const g = globalThis as unknown as { __vsFakeAds?: Map<string, FakeConn> };
export const fakeAds: Map<string, FakeConn> = (g.__vsFakeAds ??= new Map());

class FakeAdsService implements AdsService {
  private auth = new FakeAccountService();
  private async manager(companyId: string) {
    const uid = await this.auth.currentUserId();
    const r = fakeCompanies.members.find(
      (m) => m.companyId === companyId && m.profileId === uid,
    )?.role;
    return r === 'owner' || r === 'admin';
  }
  async status(companyId: string): Promise<AdStatus> {
    const gg = fakeAds.get(`${companyId}:google`);
    const m = fakeAds.get(`${companyId}:meta`);
    return {
      google: gg ? { lastLeadAt: null, fieldMap: gg.fieldMap } : null,
      meta: m
        ? {
            pageId: m.pageId!,
            tokenSavedAt: m.tokenSavedAt,
            lastLeadAt: null,
            fieldMap: m.fieldMap,
          }
        : null,
      leads30d: 0,
    };
  }
  async createGoogleKey(companyId: string): Promise<AR<string>> {
    if (!(await this.manager(companyId))) return { ok: false, message: MANAGERS };
    const key = randomBytes(24).toString('hex');
    const prev = fakeAds.get(`${companyId}:google`);
    fakeAds.set(`${companyId}:google`, {
      pageId: null,
      keyHash: key,
      tokenSavedAt: null,
      fieldMap: prev?.fieldMap ?? {},
    });
    return { ok: true, value: key };
  }
  async connectMeta(companyId: string, pageId: string, token: string | null): Promise<AR> {
    if (!(await this.manager(companyId))) return { ok: false, message: MANAGERS };
    if ([...fakeAds.entries()].some(([k, v]) => v.pageId === pageId && k !== `${companyId}:meta`))
      return { ok: false, message: 'That Page is connected to another company.' };
    const prev = fakeAds.get(`${companyId}:meta`);
    fakeAds.set(`${companyId}:meta`, {
      pageId,
      keyHash: null,
      tokenSavedAt: token ? new Date().toISOString() : (prev?.tokenSavedAt ?? null),
      fieldMap: prev?.fieldMap ?? {},
    });
    return { ok: true, value: undefined };
  }
  async saveFieldMap(companyId: string, provider: 'meta' | 'google', map: FieldMap): Promise<AR> {
    const c = fakeAds.get(`${companyId}:${provider}`);
    if (!c || !(await this.manager(companyId))) return { ok: false, message: MANAGERS };
    c.fieldMap = map;
    return { ok: true, value: undefined };
  }
}

export function getAdsService(): AdsService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeAdsService() : d === 'supabase' ? new SupabaseAdsService() : null;
}
