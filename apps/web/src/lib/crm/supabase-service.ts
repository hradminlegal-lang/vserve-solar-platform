import type { SupabaseClient } from '@supabase/supabase-js';
import { LOAN_PENDING_MESSAGE } from '../financing/fake-store';
import { createSupabaseServerClient } from '../supabase/server';
import type { AttrLead } from './attribution';
import type { DashMove } from './dashboard';
import { DEFAULT_SLA_HOURS, DEFAULT_WORKING_HOURS, type LostReason, type Stage } from './stages';
import type {
  BoardFilters,
  BoardLead,
  CrmResult,
  CrmService,
  NewLead,
  PipelineSettings,
} from './types';

/** Messages from the CRM migration, already written for people. */
export function crmMessage(
  e: { message?: string; code?: string } | null,
  fallback: string,
): string {
  const m = e?.message ?? '';
  if (m === 'a lost lead needs a reason') return 'Choose why the lead was lost.';
  if (m.startsWith('only owner, admin or sales'))
    return 'Only the owner, an admin or sales can move leads.';
  if (m === 'lead not found') return 'That lead no longer exists.';
  if (m.startsWith('a loan application is still pending')) return LOAN_PENDING_MESSAGE;
  if (m === 'assignee is not on this company team') return 'Choose someone on your team.';
  if (m === 'campaign is not in this company') return 'Choose one of your campaigns.';
  if (e?.code === '42501') return 'Only the owner, an admin or sales can do that.';
  return fallback;
}

export class SupabaseCrmService implements CrmService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }

  async board(companyId: string, f: BoardFilters): Promise<BoardLead[]> {
    let q = (await this.db())
      .from('leads')
      .select(
        'id, full_name, city, stage, stage_changed_at, score, source, assigned_to, value_centavos, monthly_bill_centavos, next_task_at, lost_reason',
      )
      .eq('company_id', companyId)
      .order('stage_changed_at', { ascending: true })
      .limit(5000);
    if (f.assignee === 'none') q = q.is('assigned_to', null);
    else if (f.assignee) q = q.eq('assigned_to', f.assignee);
    if (f.source) q = q.eq('source', f.source);
    const { data } = await q;
    return (data ?? []).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      city: r.city,
      stage: r.stage,
      stageChangedAt: r.stage_changed_at,
      score: r.score,
      source: r.source,
      assignedTo: r.assigned_to,
      valueCentavos: r.value_centavos === null ? null : Number(r.value_centavos),
      monthlyBillCentavos:
        r.monthly_bill_centavos === null ? null : Number(r.monthly_bill_centavos),
      nextTaskAt: r.next_task_at,
      lostReason: r.lost_reason,
    }));
  }

  async settings(companyId: string): Promise<PipelineSettings> {
    const { data } = await (await this.db())
      .from('pipeline_settings')
      .select('stage_labels, stage_sla_hours, working_hours')
      .eq('company_id', companyId)
      .maybeSingle();
    return {
      stageLabels: (data?.stage_labels as Record<string, string>) ?? {},
      slaHours: (data?.stage_sla_hours as Record<string, number>) ?? DEFAULT_SLA_HOURS,
      workingHours:
        (data?.working_hours as PipelineSettings['workingHours']) ?? DEFAULT_WORKING_HOURS,
    };
  }

  async createLead(companyId: string, l: NewLead): Promise<CrmResult<string>> {
    const db = await this.db();
    const { data: auth } = await db.auth.getUser();
    const { data, error } = await db
      .from('leads')
      .insert({
        company_id: companyId,
        full_name: l.fullName,
        phone_e164: l.phoneE164,
        email: l.email,
        city: l.city,
        source: l.source,
        monthly_bill_centavos: l.monthlyBillCentavos,
        assigned_to: l.assignedTo,
        campaign_id: l.campaignId ?? null,
        created_by: auth.user?.id ?? null,
      })
      .select('id')
      .single();
    return error
      ? { ok: false, message: crmMessage(error, 'Could not add the lead.') }
      : { ok: true, value: data.id as string };
  }

  async moveLead(
    leadId: string,
    stage: Stage,
    lostReason: LostReason | null,
    note: string | null,
  ): Promise<CrmResult> {
    const { error } = await (
      await this.db()
    ).rpc('move_lead', {
      p_lead: leadId,
      p_stage: stage,
      p_lost_reason: lostReason,
      p_note: note,
    });
    return error
      ? { ok: false, message: crmMessage(error, 'Could not move the lead.') }
      : { ok: true, value: undefined };
  }

  async dashboardData(companyId: string, since: string | null) {
    const db = await this.db();
    const PAGE = 1000;
    const leads: AttrLead[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = db
        .from('leads')
        .select('id, source, stage, created_at, value_centavos, campaign_id')
        .eq('company_id', companyId)
        .order('created_at')
        .range(from, from + PAGE - 1);
      if (since) q = q.gte('created_at', since);
      const { data } = await q;
      for (const r of data ?? [])
        leads.push({
          id: r.id,
          source: r.source,
          stage: r.stage,
          createdAt: r.created_at,
          valueCentavos: r.value_centavos === null ? null : Number(r.value_centavos),
          campaignId: r.campaign_id,
        });
      if (!data || data.length < PAGE) break;
    }
    const moves: DashMove[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = db
        .from('lead_events')
        .select('lead_id, data, created_at')
        .eq('company_id', companyId)
        .eq('kind', 'stage_changed')
        .order('created_at')
        .range(from, from + PAGE - 1);
      if (since) q = q.gte('created_at', since);
      const { data } = await q;
      for (const r of data ?? [])
        moves.push({
          leadId: r.lead_id,
          from: r.data?.from ?? null,
          to: r.data?.to,
          at: r.created_at,
        });
      if (!data || data.length < PAGE) break;
    }
    const ids = new Set(leads.map((l) => l.id));
    return { leads, moves: moves.filter((m) => ids.has(m.leadId) && m.to) };
  }
}
