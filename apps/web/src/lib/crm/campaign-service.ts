import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { createSupabaseServerClient } from '../supabase/server';
import type { Campaign, CampaignService, CR, NewCampaign } from './campaign-types';

const MANAGERS = 'Only the owner or an admin can change campaigns.';

function message(e: { message?: string; code?: string } | null): string {
  if (e?.code === '23505') return 'Another campaign already uses that UTM name.';
  return MANAGERS;
}

export class SupabaseCampaignService implements CampaignService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async list(companyId: string): Promise<Campaign[]> {
    const { data } = await (await this.db())
      .from('campaigns')
      .select('id, name, channel, utm_campaign, starts_on, ends_on, spend_centavos')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    return (data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      channel: c.channel,
      utmCampaign: c.utm_campaign,
      startsOn: c.starts_on,
      endsOn: c.ends_on,
      spend: Object.fromEntries(
        Object.entries(c.spend_centavos ?? {}).map(([k, v]) => [k, Number(v)]),
      ),
    }));
  }
  async create(companyId: string, c: NewCampaign): Promise<CR> {
    const { data, error } = await (
      await this.db()
    )
      .from('campaigns')
      .insert({
        company_id: companyId,
        name: c.name,
        channel: c.channel,
        utm_campaign: c.utmCampaign,
        starts_on: c.startsOn,
        ends_on: c.endsOn,
      })
      .select('id');
    return error || !data?.length
      ? { ok: false, message: message(error) }
      : { ok: true, value: undefined };
  }
  async setSpend(
    companyId: string,
    campaignId: string,
    month: string,
    centavos: number,
  ): Promise<CR> {
    const db = await this.db();
    const { data: row } = await db
      .from('campaigns')
      .select('spend_centavos')
      .eq('id', campaignId)
      .eq('company_id', companyId)
      .maybeSingle();
    if (!row) return { ok: false, message: MANAGERS };
    const spend = { ...(row.spend_centavos ?? {}) } as Record<string, number>;
    if (centavos === 0) delete spend[month];
    else spend[month] = centavos;
    const { data, error } = await db
      .from('campaigns')
      .update({ spend_centavos: spend })
      .eq('id', campaignId)
      .eq('company_id', companyId)
      .select('id');
    return error || !data?.length
      ? { ok: false, message: message(error) }
      : { ok: true, value: undefined };
  }
}

const g = globalThis as unknown as {
  __vsFakeCampaigns?: Map<string, Campaign & { companyId: string }>;
};
export const fakeCampaigns = (g.__vsFakeCampaigns ??= new Map());

export class FakeCampaignService implements CampaignService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async manager(companyId: string) {
    const r = await this.role(companyId);
    return r === 'owner' || r === 'admin';
  }
  async list(companyId: string) {
    if (!(await this.role(companyId))) return [];
    return [...fakeCampaigns.values()]
      .filter((c) => c.companyId === companyId)
      .reverse()
      .map(({ companyId: _c, ...c }) => (void _c, c));
  }
  async create(companyId: string, c: NewCampaign): Promise<CR> {
    if (!(await this.manager(companyId))) return { ok: false, message: MANAGERS };
    if (
      c.utmCampaign &&
      [...fakeCampaigns.values()].some(
        (x) => x.companyId === companyId && x.utmCampaign === c.utmCampaign,
      )
    )
      return { ok: false, message: 'Another campaign already uses that UTM name.' };
    const id = randomUUID();
    fakeCampaigns.set(id, { id, companyId, ...c, spend: {} });
    return { ok: true, value: undefined };
  }
  async setSpend(
    companyId: string,
    campaignId: string,
    month: string,
    centavos: number,
  ): Promise<CR> {
    const c = fakeCampaigns.get(campaignId);
    if (!c || c.companyId !== companyId || !(await this.manager(companyId)))
      return { ok: false, message: MANAGERS };
    if (centavos === 0) delete c.spend[month];
    else c.spend[month] = centavos;
    return { ok: true, value: undefined };
  }
}
