import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '../supabase/server';
import type {
  LeadDetail,
  LeadEvent,
  LeadFile,
  LeadPatch,
  LeadService,
  LeadTask,
  R,
  Template,
} from './detail-types';
import { crmMessage } from './supabase-service';

const COLS =
  'id, company_id, full_name, phone_e164, email, preferred_channel, address, barangay, city, province, lat:lead_lat, lng:lead_lng, property_type, occupancy, roof_type, roof_age_years, roof_suitable, utility, monthly_bill_centavos, monthly_kwh, daytime_share_pct, appliances, planned_additions, goal, budget_centavos, estimate_low_centavos, financing_interest, timeline_months, consent_at, financing_share_consent, source, stage, stage_changed_at, lost_reason, score, value_centavos, assigned_to, next_task_at, created_at';

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function rowToLead(r: Record<string, unknown>): LeadDetail {
  return {
    id: r.id as string,
    companyId: r.company_id as string,
    fullName: r.full_name as string,
    phoneE164: (r.phone_e164 as string) ?? null,
    email: (r.email as string) ?? null,
    preferredChannel: (r.preferred_channel as LeadDetail['preferredChannel']) ?? null,
    address: (r.address as string) ?? null,
    barangay: (r.barangay as string) ?? null,
    city: (r.city as string) ?? null,
    province: (r.province as string) ?? null,
    lat: n(r.lat),
    lng: n(r.lng),
    propertyType: (r.property_type as LeadDetail['propertyType']) ?? null,
    occupancy: (r.occupancy as LeadDetail['occupancy']) ?? null,
    roofType: (r.roof_type as string) ?? null,
    roofAgeYears: n(r.roof_age_years),
    roofSuitable: (r.roof_suitable as boolean | null) ?? null,
    utility: (r.utility as string) ?? null,
    monthlyBillCentavos: n(r.monthly_bill_centavos),
    monthlyKwh: n(r.monthly_kwh),
    daytimeSharePct: n(r.daytime_share_pct),
    appliances: (r.appliances as string) ?? null,
    plannedAdditions: (r.planned_additions as string) ?? null,
    goal: (r.goal as LeadDetail['goal']) ?? null,
    budgetCentavos: n(r.budget_centavos),
    estimateLowCentavos: n(r.estimate_low_centavos),
    financingInterest: Boolean(r.financing_interest),
    timelineMonths: n(r.timeline_months),
    consentAt: (r.consent_at as string) ?? null,
    financingShareConsent: Boolean(r.financing_share_consent),
    source: r.source as LeadDetail['source'],
    stage: r.stage as LeadDetail['stage'],
    stageChangedAt: r.stage_changed_at as string,
    lostReason: (r.lost_reason as LeadDetail['lostReason']) ?? null,
    score: n(r.score),
    valueCentavos: n(r.value_centavos),
    assignedTo: (r.assigned_to as string) ?? null,
    nextTaskAt: (r.next_task_at as string) ?? null,
    createdAt: r.created_at as string,
  };
}

const SNAKE: Record<string, string> = {
  fullName: 'full_name',
  phoneE164: 'phone_e164',
  email: 'email',
  preferredChannel: 'preferred_channel',
  address: 'address',
  barangay: 'barangay',
  city: 'city',
  province: 'province',
  propertyType: 'property_type',
  occupancy: 'occupancy',
  roofType: 'roof_type',
  roofAgeYears: 'roof_age_years',
  roofSuitable: 'roof_suitable',
  utility: 'utility',
  monthlyBillCentavos: 'monthly_bill_centavos',
  monthlyKwh: 'monthly_kwh',
  daytimeSharePct: 'daytime_share_pct',
  appliances: 'appliances',
  plannedAdditions: 'planned_additions',
  goal: 'goal',
  budgetCentavos: 'budget_centavos',
  estimateLowCentavos: 'estimate_low_centavos',
  financingInterest: 'financing_interest',
  timelineMonths: 'timeline_months',
  consentAt: 'consent_at',
  financingShareConsent: 'financing_share_consent',
  valueCentavos: 'value_centavos',
  assignedTo: 'assigned_to',
};

export function patchToRow(p: LeadPatch): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === 'lat' || k === 'lng') continue;
    const col = SNAKE[k];
    if (col) row[col] = v;
  }
  if ('lat' in p || 'lng' in p) {
    row.location =
      p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined
        ? `SRID=4326;POINT(${p.lng} ${p.lat})`
        : null;
  }
  return row;
}

export class SupabaseLeadService implements LeadService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async uid() {
    return (await (await this.db()).auth.getUser()).data.user?.id ?? null;
  }

  async lead(id: string) {
    const { data } = await (await this.db()).from('leads').select(COLS).eq('id', id).maybeSingle();
    return data ? rowToLead(data as Record<string, unknown>) : null;
  }

  async update(id: string, patch: LeadPatch): Promise<R> {
    const { data, error } = await (await this.db())
      .from('leads')
      .update(patchToRow(patch))
      .eq('id', id)
      .select('id');
    if (error) return { ok: false, message: crmMessage(error, 'Could not save the lead.') };
    return data?.length
      ? { ok: true, value: undefined }
      : { ok: false, message: 'Only the owner, an admin or sales can edit leads.' };
  }

  async events(id: string): Promise<LeadEvent[]> {
    const { data } = await (await this.db())
      .from('lead_events')
      .select('id, kind, body, data, actor_id, created_at')
      .eq('lead_id', id)
      .order('created_at', { ascending: false })
      .limit(200);
    return (data ?? []).map((e) => ({
      id: e.id,
      kind: e.kind,
      body: e.body,
      data: e.data ?? {},
      actorId: e.actor_id,
      createdAt: e.created_at,
    }));
  }

  async addNote(lead: LeadDetail, kind: 'note' | 'call', body: string): Promise<R> {
    const { error } = await (await this.db()).from('lead_events').insert({
      company_id: lead.companyId,
      lead_id: lead.id,
      kind,
      body,
      actor_id: await this.uid(),
    });
    return error
      ? {
          ok: false,
          message:
            kind === 'call'
              ? 'Only the owner, an admin or sales can log calls.'
              : 'You cannot add notes here.',
        }
      : { ok: true, value: undefined };
  }

  async tasks(id: string): Promise<LeadTask[]> {
    const { data } = await (await this.db())
      .from('tasks')
      .select('id, title, due_at, assigned_to, done_at')
      .eq('lead_id', id)
      .order('done_at', { nullsFirst: true })
      .order('due_at');
    return (data ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      dueAt: t.due_at,
      assignedTo: t.assigned_to,
      doneAt: t.done_at,
    }));
  }

  async addTask(
    lead: LeadDetail,
    title: string,
    dueAt: string,
    assignedTo: string | null,
  ): Promise<R> {
    const { error } = await (await this.db()).from('tasks').insert({
      company_id: lead.companyId,
      lead_id: lead.id,
      title,
      due_at: dueAt,
      assigned_to: assignedTo,
    });
    return error
      ? { ok: false, message: crmMessage(error, 'Could not add the task.') }
      : { ok: true, value: undefined };
  }

  async completeTask(taskId: string): Promise<R> {
    const { data, error } = await (await this.db())
      .from('tasks')
      .update({ done_at: new Date().toISOString() })
      .eq('id', taskId)
      .is('done_at', null)
      .select('id');
    if (error || !data?.length) return { ok: false, message: 'Could not update the task.' };
    return { ok: true, value: undefined };
  }

  async files(id: string): Promise<LeadFile[]> {
    const db = await this.db();
    const { data } = await db
      .from('files')
      .select('id, kind, name, mime, size_bytes, created_at, path')
      .eq('lead_id', id)
      .order('created_at', { ascending: false });
    const rows = data ?? [];
    const signed = rows.length
      ? await db.storage.from('company-files').createSignedUrls(
          rows.map((r) => r.path),
          600,
        )
      : { data: [] };
    const urls = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      mime: r.mime,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at,
      url: urls.get(r.path) ?? null,
    }));
  }

  async uploadFile(lead: LeadDetail, kind: LeadFile['kind'], file: File): Promise<R<string>> {
    const db = await this.db();
    const ext =
      (file.name.split('.').pop() ?? 'bin')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 5) || 'bin';
    const path = `${lead.companyId}/leads/${lead.id}/${randomUUID()}.${ext}`;
    const up = await db.storage
      .from('company-files')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) return { ok: false, message: 'Could not upload the file.' };
    const { data, error } = await db
      .from('files')
      .insert({
        company_id: lead.companyId,
        lead_id: lead.id,
        kind,
        path,
        name: file.name.slice(0, 120),
        mime: file.type,
        size_bytes: file.size,
        uploaded_by: await this.uid(),
      })
      .select('id')
      .single();
    return error
      ? { ok: false, message: 'Could not save the file.' }
      : { ok: true, value: data.id as string };
  }

  async templates(companyId: string): Promise<Template[]> {
    const { data } = await (await this.db())
      .from('message_templates')
      .select('id, name, channel, subject, body')
      .eq('company_id', companyId)
      .order('name');
    return (data ?? []) as Template[];
  }

  async saveTemplate(
    companyId: string,
    t: Omit<Template, 'id'> & { id: string | null },
  ): Promise<R> {
    const db = await this.db();
    const row = {
      company_id: companyId,
      name: t.name,
      channel: t.channel,
      subject: t.subject,
      body: t.body,
    };
    const { data, error } = t.id
      ? await db
          .from('message_templates')
          .update(row)
          .eq('id', t.id)
          .eq('company_id', companyId)
          .select('id')
      : await db.from('message_templates').insert(row).select('id');
    if (error || !data?.length)
      return { ok: false, message: 'Only the owner or an admin can change templates.' };
    return { ok: true, value: undefined };
  }

  async deleteTemplate(companyId: string, id: string): Promise<R> {
    const { data, error } = await (await this.db())
      .from('message_templates')
      .delete()
      .eq('id', id)
      .eq('company_id', companyId)
      .select('id');
    if (error || !data?.length)
      return { ok: false, message: 'Only the owner or an admin can change templates.' };
    return { ok: true, value: undefined };
  }

  async logMessage(lead: LeadDetail, m: Parameters<LeadService['logMessage']>[1]): Promise<R> {
    const { error } = await (await this.db()).from('messages').insert({
      company_id: lead.companyId,
      lead_id: lead.id,
      channel: m.channel,
      body: m.body,
      status: m.status,
      template_id: m.templateId,
      created_by: await this.uid(),
    });
    return error
      ? { ok: false, message: 'Only the owner, an admin or sales can message leads.' }
      : { ok: true, value: undefined };
  }

  async readBill(lead: LeadDetail, fileId: string) {
    const { data, error } = await (
      await this.db()
    ).functions.invoke('read-bill', { body: { leadId: lead.id, fileId } });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      const message =
        status === 429
          ? 'This lead has had 3 bill reads today. Try again tomorrow or type the values.'
          : status === 503
            ? 'Bill reading is not switched on yet. Type the values from the bill.'
            : status === 415
              ? 'Upload the bill as a photo (JPG, PNG) or PDF.'
              : status === 403
                ? 'Only the owner, an admin or sales can read bills.'
                : 'Could not read the bill. Type the values instead.';
      return { ok: false as const, message };
    }
    return {
      ok: true as const,
      value: data as { reading: import('./detail-types').BillReading; readsLeftToday: number },
    };
  }
}
