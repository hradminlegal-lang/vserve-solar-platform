import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { createSupabaseServerClient } from '../supabase/server';

export interface WidgetSettings {
  enabled: boolean;
  origins: string[];
}
export type WR = { ok: true } | { ok: false; message: string };

export interface WidgetService {
  /** For the widget page: null when the company has no widget switched on. */
  publicWidget(slug: string): Promise<{ companyName: string; origins: string[] } | null>;
  get(companyId: string): Promise<WidgetSettings>;
  save(companyId: string, s: WidgetSettings): Promise<WR>;
}

const MANAGERS = 'Only the owner or an admin can change the widget.';

class SupabaseWidgetService implements WidgetService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async publicWidget(slug: string) {
    const { data } = await (await this.db()).rpc('get_widget', { p_slug: slug });
    const r = Array.isArray(data) ? data[0] : null;
    return r
      ? { companyName: r.company_name as string, origins: (r.allowed_origins ?? []) as string[] }
      : null;
  }
  async get(companyId: string) {
    const { data } = await (await this.db())
      .from('widget_settings')
      .select('enabled, allowed_origins')
      .eq('company_id', companyId)
      .maybeSingle();
    return { enabled: Boolean(data?.enabled), origins: (data?.allowed_origins ?? []) as string[] };
  }
  async save(companyId: string, s: WidgetSettings): Promise<WR> {
    const { data, error } = await (await this.db())
      .from('widget_settings')
      .upsert(
        { company_id: companyId, enabled: s.enabled, allowed_origins: s.origins },
        { onConflict: 'company_id' },
      )
      .select('company_id');
    return error || !data?.length ? { ok: false, message: MANAGERS } : { ok: true };
  }
}

const g = globalThis as unknown as { __vsFakeWidget?: Map<string, WidgetSettings> };
export const fakeWidgets: Map<string, WidgetSettings> = (g.__vsFakeWidget ??= new Map());

class FakeWidgetService implements WidgetService {
  private auth = new FakeAccountService();
  async publicWidget(slug: string) {
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    const w = c && fakeWidgets.get(c.id);
    return c && w?.enabled ? { companyName: c.tradeName ?? c.legalName, origins: w.origins } : null;
  }
  async get(companyId: string) {
    return fakeWidgets.get(companyId) ?? { enabled: false, origins: [] };
  }
  async save(companyId: string, s: WidgetSettings): Promise<WR> {
    const uid = await this.auth.currentUserId();
    const r = fakeCompanies.members.find(
      (m) => m.companyId === companyId && m.profileId === uid,
    )?.role;
    if (r !== 'owner' && r !== 'admin') return { ok: false, message: MANAGERS };
    fakeWidgets.set(companyId, s);
    return { ok: true };
  }
}

export function getWidgetService(): WidgetService | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeWidgetService()
    : d === 'supabase'
      ? new SupabaseWidgetService()
      : null;
}
