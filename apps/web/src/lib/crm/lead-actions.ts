'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { BillReading } from './detail-types';
import { getLeadService } from './index';
import { manilaLocalToIso, MAX_UPLOAD_BYTES, parseLeadForm, UPLOAD_TYPES } from './lead-form';

export type FormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};

const paths = (slug: string, id: string) => {
  revalidatePath(`/w/${slug}/leads/${id}`);
  revalidatePath(`/w/${slug}/pipeline`);
};
const str = (form: FormData, k: string) => String(form.get(k) ?? '').trim();

async function load(leadId: string) {
  const svc = getLeadService();
  const lead = svc ? await svc.lead(leadId) : null;
  return { svc: svc!, lead };
}

export async function updateLeadAction(_p: FormState, form: FormData): Promise<FormState> {
  const slug = str(form, 'slug');
  const id = str(form, 'leadId');
  const { svc, lead } = await load(id);
  if (!lead) return { status: 'error', message: 'That lead no longer exists.' };
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') values[k] = v.trim();
  const { patch, errors } = parseLeadForm((k) => values[k] ?? '');
  if (Object.keys(errors).length)
    return { status: 'error', errors, values, message: 'Check the fields marked below.' };
  const res = await svc.update(id, patch);
  if (!res.ok) return { status: 'error', message: res.message, values };
  paths(slug, id);
  redirect(`/w/${slug}/leads/${id}?saved=1`);
}

export async function addNoteAction(_p: FormState, form: FormData): Promise<FormState> {
  const { svc, lead } = await load(str(form, 'leadId'));
  if (!lead) return { status: 'error', message: 'That lead no longer exists.' };
  const body = str(form, 'body').slice(0, 2000);
  const kind = str(form, 'kind') === 'call' ? 'call' : 'note';
  if (body.length < 2)
    return {
      status: 'error',
      errors: { body: kind === 'call' ? 'Write what was said on the call.' : 'Write a note.' },
    };
  const res = await svc.addNote(lead, kind, body);
  if (!res.ok) return { status: 'error', message: res.message };
  paths(str(form, 'slug'), lead.id);
  return { status: 'done', message: kind === 'call' ? 'Call logged.' : 'Note added.' };
}

export async function addTaskAction(_p: FormState, form: FormData): Promise<FormState> {
  const { svc, lead } = await load(str(form, 'leadId'));
  if (!lead) return { status: 'error', message: 'That lead no longer exists.' };
  const values = {
    title: str(form, 'title'),
    due: str(form, 'due'),
    assignedTo: str(form, 'assignedTo'),
  };
  const errors: Record<string, string> = {};
  if (values.title.length < 2 || values.title.length > 200)
    errors.title = 'Write what needs doing.';
  const due = manilaLocalToIso(values.due);
  if (!due) errors.due = 'Choose a date and time.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };
  const res = await svc.addTask(lead, values.title, due!, values.assignedTo || null);
  if (!res.ok) return { status: 'error', message: res.message, values };
  paths(str(form, 'slug'), lead.id);
  return { status: 'done', message: 'Task added.' };
}

export async function completeTaskAction(form: FormData): Promise<void> {
  const svc = getLeadService();
  if (!svc) return;
  await svc.completeTask(str(form, 'taskId'));
  paths(str(form, 'slug'), str(form, 'leadId'));
}

export async function uploadFileAction(_p: FormState, form: FormData): Promise<FormState> {
  const { svc, lead } = await load(str(form, 'leadId'));
  if (!lead) return { status: 'error', message: 'That lead no longer exists.' };
  const file = form.get('file');
  const kind =
    (['bill', 'photo', 'document', 'other'] as const).find((k) => k === str(form, 'kind')) ??
    'other';
  if (!(file instanceof File) || file.size === 0)
    return { status: 'error', errors: { file: 'Choose a file.' } };
  if (!UPLOAD_TYPES.includes(file.type))
    return { status: 'error', errors: { file: 'Upload a JPG, PNG, WebP or PDF.' } };
  if (file.size > MAX_UPLOAD_BYTES)
    return { status: 'error', errors: { file: 'Files can be up to 20 MB.' } };
  const res = await svc.uploadFile(lead, kind, file);
  if (!res.ok) return { status: 'error', message: res.message };
  paths(str(form, 'slug'), lead.id);
  return { status: 'done', message: 'File uploaded.' };
}

export async function logMessageAction(input: {
  slug: string;
  leadId: string;
  channel: 'sms' | 'email' | 'viber' | 'messenger';
  body: string;
  templateId: string | null;
}): Promise<{ ok: boolean; message?: string }> {
  const { svc, lead } = await load(input.leadId);
  if (!lead) return { ok: false, message: 'That lead no longer exists.' };
  const body = input.body.trim().slice(0, 2000);
  if (!body) return { ok: false, message: 'Write a message first.' };
  if (!['sms', 'email', 'viber', 'messenger'].includes(input.channel))
    return { ok: false, message: 'Choose a channel.' };
  const res = await svc.logMessage(lead, {
    channel: input.channel,
    body,
    status: 'copied',
    templateId: input.templateId,
  });
  if (!res.ok) return { ok: false, message: res.message };
  paths(input.slug, lead.id);
  return { ok: true };
}

export async function readBillAction(input: {
  leadId: string;
  fileId: string;
}): Promise<
  { ok: true; reading: BillReading; readsLeftToday: number } | { ok: false; message: string }
> {
  const { svc, lead } = await load(input.leadId);
  if (!lead) return { ok: false, message: 'That lead no longer exists.' };
  const res = await svc.readBill(lead, input.fileId);
  return res.ok ? { ok: true, ...res.value } : res;
}

/** Saves bill values a person has checked. Values come back from the person, not the reader. */
export async function applyBillAction(input: {
  slug: string;
  leadId: string;
  utility: string;
  kwh: string;
  amountPhp: string;
}): Promise<{ ok: boolean; message?: string }> {
  const { svc, lead } = await load(input.leadId);
  if (!lead) return { ok: false, message: 'That lead no longer exists.' };
  const kwh = input.kwh ? Number(input.kwh) : null;
  const amount = input.amountPhp ? Number(input.amountPhp.replace(/,/g, '')) : null;
  if (kwh !== null && !(Number.isFinite(kwh) && kwh >= 0 && kwh <= 1_000_000))
    return { ok: false, message: 'Check the kWh.' };
  if (amount !== null && !(Number.isFinite(amount) && amount >= 0 && amount <= 100_000_000))
    return { ok: false, message: 'Check the amount.' };
  const res = await svc.update(lead.id, {
    utility: input.utility.trim().slice(0, 80) || lead.utility,
    monthlyKwh: kwh ?? lead.monthlyKwh,
    monthlyBillCentavos: amount === null ? lead.monthlyBillCentavos : Math.round(amount * 100),
  });
  if (!res.ok) return { ok: false, message: res.message };
  paths(input.slug, lead.id);
  return { ok: true };
}
