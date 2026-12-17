'use server';

import { revalidatePath } from 'next/cache';
import { getLeadService } from '../crm';
import { cleanValue, ITEMS, PHOTO_LABELS, type PhotoItem } from './checklist';
import type { Change, Snapshot } from './merge';
import { getSurveyService } from './service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const byKey = new Map(ITEMS.map((i) => [i.key, i]));

/** Saves field changes from the phone. Values are checked here; the database keeps the newest per field. */
export async function saveSurveyAction(
  leadId: string,
  changes: Record<string, Change>,
): Promise<
  { ok: true; snapshot: Snapshot; status: 'draft' | 'complete' } | { ok: false; message: string }
> {
  const svc = getSurveyService();
  if (!svc || !UUID.test(leadId)) return { ok: false, message: 'Not available.' };
  const clean: Record<string, Change> = {};
  for (const [k, c] of Object.entries(changes ?? {})) {
    const item = byKey.get(k);
    if (!item || typeof c?.at !== 'string' || Number.isNaN(Date.parse(c.at))) continue;
    const r = cleanValue(item, c.v);
    if ('error' in r) continue;
    clean[k] = { v: r.value, at: new Date(c.at).toISOString() };
  }
  const res = await svc.save(leadId, clean);
  if (!res.ok) return res;
  return {
    ok: true,
    snapshot: { values: res.value.values, stamps: res.value.stamps },
    status: res.value.status,
  };
}

/** One photo from the phone's queue. The id comes from the phone, so retries are safe. */
export async function uploadSurveyPhotoAction(
  form: FormData,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const svc = getSurveyService();
  const leadId = String(form.get('leadId') ?? '');
  const id = String(form.get('id') ?? '');
  const item = String(form.get('item') ?? '') as PhotoItem;
  const takenAt = String(form.get('takenAt') ?? '');
  const file = form.get('file');
  if (
    !svc ||
    !UUID.test(leadId) ||
    !UUID.test(id) ||
    !(item in PHOTO_LABELS) ||
    Number.isNaN(Date.parse(takenAt))
  )
    return { ok: false, message: 'Bad photo.' };
  if (
    !(file instanceof Blob) ||
    file.size === 0 ||
    file.size > 20 * 1024 * 1024 ||
    file.type !== 'image/jpeg'
  )
    return { ok: false, message: 'Photos must be JPEG, up to 20 MB.' };
  const lead = await getLeadService()?.lead(leadId);
  if (!lead) return { ok: false, message: 'That lead no longer exists.' };
  return svc.addPhoto(leadId, lead.companyId, id, item, file, new Date(takenAt).toISOString());
}

export async function completeSurveyAction(
  slug: string,
  leadId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const svc = getSurveyService();
  if (!svc || !UUID.test(leadId)) return { ok: false, message: 'Not available.' };
  const res = await svc.complete(leadId);
  if (!res.ok) return res;
  revalidatePath(`/w/${slug}/leads/${leadId}`);
  revalidatePath(`/w/${slug}/survey/${leadId}`);
  return { ok: true };
}
