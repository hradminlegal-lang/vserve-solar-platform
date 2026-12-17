import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { fakeDetail } from '../crm/lead-fake';
import { createSupabaseServerClient } from '../supabase/server';
import {
  missingItems,
  PHOTO_LABELS,
  type PhotoItem,
  REQUIRED_FIELDS,
  REQUIRED_PHOTOS,
} from './checklist';
import { applyChanges, type Change, type Snapshot } from './merge';

export interface SurveyPhoto {
  id: string;
  item: PhotoItem;
  url: string | null;
  takenAt: string;
}
export interface Survey extends Snapshot {
  status: 'draft' | 'complete';
  completedAt: string | null;
  photos: SurveyPhoto[];
}
export type SR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface SurveyService {
  get(leadId: string): Promise<Survey | null>;
  save(
    leadId: string,
    changes: Record<string, Change>,
  ): Promise<SR<Snapshot & { status: 'draft' | 'complete' }>>;
  addPhoto(
    leadId: string,
    companyId: string,
    id: string,
    item: PhotoItem,
    file: Blob,
    takenAt: string,
  ): Promise<SR>;
  complete(leadId: string): Promise<SR>;
}

const VIEWER = 'Viewers cannot change surveys.';
const toLabel = (missing: string[]) =>
  missing.map((m) =>
    m.startsWith('photo:') ? `Photo: ${PHOTO_LABELS[m.slice(6) as PhotoItem]}` : m,
  );

class SupabaseSurveyService implements SurveyService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async get(leadId: string): Promise<Survey | null> {
    const db = await this.db();
    const [{ data: s }, { data: photos }] = await Promise.all([
      db
        .from('site_surveys')
        .select('values, stamps, status, completed_at')
        .eq('lead_id', leadId)
        .maybeSingle(),
      db
        .from('survey_photos')
        .select('id, item, path, taken_at')
        .eq('lead_id', leadId)
        .order('taken_at'),
    ]);
    const list = photos ?? [];
    const signed = list.length
      ? await db.storage.from('company-files').createSignedUrls(
          list.map((p) => p.path),
          3600,
        )
      : { data: [] };
    const urls = new Map((signed.data ?? []).map((x) => [x.path, x.signedUrl]));
    return {
      values: s?.values ?? {},
      stamps: s?.stamps ?? {},
      status: s?.status ?? 'draft',
      completedAt: s?.completed_at ?? null,
      photos: list.map((p) => ({
        id: p.id,
        item: p.item,
        url: urls.get(p.path) ?? null,
        takenAt: p.taken_at,
      })),
    };
  }
  async save(leadId: string, changes: Record<string, Change>) {
    const { data, error } = await (
      await this.db()
    ).rpc('save_survey', { p_lead: leadId, p_changes: changes });
    if (error)
      return {
        ok: false as const,
        message: error.message.startsWith('viewers') ? VIEWER : 'Could not save the survey.',
      };
    return {
      ok: true as const,
      value: { values: data.values ?? {}, stamps: data.stamps ?? {}, status: data.status },
    };
  }
  async addPhoto(
    leadId: string,
    companyId: string,
    id: string,
    item: PhotoItem,
    file: Blob,
    takenAt: string,
  ): Promise<SR> {
    const db = await this.db();
    const path = `${companyId}/surveys/${leadId}/${id}.jpg`;
    const up = await db.storage
      .from('company-files')
      .upload(path, file, { contentType: 'image/jpeg', upsert: false });
    // A retry after a dropped answer finds the file already there; that is fine.
    if (up.error && !/exists|duplicate/i.test(up.error.message))
      return { ok: false, message: 'Could not upload the photo.' };
    const { error } = await db.rpc('add_survey_photo', {
      p_id: id,
      p_lead: leadId,
      p_item: item,
      p_bytes: file.size,
      p_taken_at: takenAt,
    });
    return error
      ? {
          ok: false,
          message: error.message.startsWith('viewers') ? VIEWER : 'Could not save the photo.',
        }
      : { ok: true, value: undefined };
  }
  async complete(leadId: string): Promise<SR> {
    const { error } = await (await this.db()).rpc('complete_survey', { p_lead: leadId });
    if (!error) return { ok: true, value: undefined };
    const m = error.message.match(/^survey incomplete: (.*)$/);
    if (m) {
      const byKey = new Map<string, string>();
      for (const s of (await import('./checklist')).ITEMS) byKey.set(s.key, s.label);
      return {
        ok: false,
        message: `Still needed: ${toLabel(m[1]!.split(',').map((k) => byKey.get(k) ?? k)).join(', ')}.`,
      };
    }
    return {
      ok: false,
      message: error.message.startsWith('viewers') ? VIEWER : 'Could not complete the survey.',
    };
  }
}

// ---------------------------------------------------------------- local test stand-in
interface FakeSurvey extends Snapshot {
  companyId: string;
  status: 'draft' | 'complete';
  completedAt: string | null;
  photos: { id: string; item: PhotoItem; takenAt: string }[];
}
const g = globalThis as unknown as { __vsFakeSurveys?: Map<string, FakeSurvey> };
export const fakeSurveys: Map<string, FakeSurvey> = (g.__vsFakeSurveys ??= new Map());
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

class FakeSurveyService implements SurveyService {
  private auth = new FakeAccountService();
  private async role(leadId: string) {
    const lead = fakeLeads.get(leadId);
    if (!lead) return null;
    const uid = await this.auth.currentUserId();
    const r =
      fakeCompanies.members.find((m) => m.companyId === lead.companyId && m.profileId === uid)
        ?.role ?? null;
    return r ? { role: r, companyId: lead.companyId } : null;
  }
  private survey(leadId: string, companyId: string) {
    let s = fakeSurveys.get(leadId);
    if (!s) {
      s = { companyId, values: {}, stamps: {}, status: 'draft', completedAt: null, photos: [] };
      fakeSurveys.set(leadId, s);
    }
    return s;
  }
  async get(leadId: string) {
    const r = await this.role(leadId);
    if (!r) return null;
    const s = fakeSurveys.get(leadId);
    return s
      ? {
          values: s.values,
          stamps: s.stamps,
          status: s.status,
          completedAt: s.completedAt,
          photos: s.photos.map((p) => ({ ...p, url: PIXEL })),
        }
      : { values: {}, stamps: {}, status: 'draft' as const, completedAt: null, photos: [] };
  }
  async save(leadId: string, changes: Record<string, Change>) {
    const r = await this.role(leadId);
    if (!r || r.role === 'viewer') return { ok: false as const, message: VIEWER };
    const s = this.survey(leadId, r.companyId);
    const next = applyChanges(s, changes);
    s.values = next.values;
    s.stamps = next.stamps;
    return { ok: true as const, value: { values: s.values, stamps: s.stamps, status: s.status } };
  }
  async addPhoto(
    leadId: string,
    _companyId: string,
    id: string,
    item: PhotoItem,
    _file: Blob,
    takenAt: string,
  ): Promise<SR> {
    const r = await this.role(leadId);
    if (!r || r.role === 'viewer') return { ok: false, message: VIEWER };
    const s = this.survey(leadId, r.companyId);
    if (!s.photos.some((p) => p.id === id)) s.photos.push({ id, item, takenAt });
    return { ok: true, value: undefined };
  }
  async complete(leadId: string): Promise<SR> {
    const r = await this.role(leadId);
    if (!r || r.role === 'viewer') return { ok: false, message: VIEWER };
    const s = this.survey(leadId, r.companyId);
    const missing = missingItems(
      s.values,
      s.photos.map((p) => p.item),
    );
    if (missing.length) return { ok: false, message: `Still needed: ${missing.join(', ')}.` };
    s.status = 'complete';
    s.completedAt = new Date().toISOString();
    const ev = fakeDetail.events.get(leadId) ?? [];
    ev.unshift({
      id: crypto.randomUUID(),
      kind: 'note',
      body: 'Site survey completed',
      data: {},
      actorId: await this.auth.currentUserId(),
      createdAt: s.completedAt,
    });
    fakeDetail.events.set(leadId, ev);
    return { ok: true, value: undefined };
  }
}

export function getSurveyService(): SurveyService | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeSurveyService()
    : d === 'supabase'
      ? new SupabaseSurveyService()
      : null;
}

export { REQUIRED_FIELDS, REQUIRED_PHOTOS };
