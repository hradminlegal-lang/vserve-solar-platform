'use server';

import { revalidatePath } from 'next/cache';
import { getLeadService } from './index';

export type TemplateFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  errors?: Record<string, string>;
};
const CHANNELS = ['sms', 'email', 'viber', 'messenger'] as const;

export async function saveTemplateAction(
  _p: TemplateFormState,
  form: FormData,
): Promise<TemplateFormState> {
  const svc = getLeadService();
  if (!svc) return { status: 'error', message: 'Not available.' };
  const s = (k: string) => String(form.get(k) ?? '').trim();
  const name = s('name');
  const channel = CHANNELS.find((c) => c === s('channel'));
  const body = s('body');
  const subject = s('subject');
  const errors: Record<string, string> = {};
  if (name.length < 2 || name.length > 80) errors.name = 'Give the template a short name.';
  if (!channel) errors.channel = 'Choose a channel.';
  if (!body || body.length > 2000) errors.body = 'Write the message (up to 2,000 characters).';
  if (Object.keys(errors).length) return { status: 'error', errors };
  const res = await svc.saveTemplate(s('companyId'), {
    id: s('id') || null,
    name,
    channel: channel!,
    subject: channel === 'email' && subject ? subject.slice(0, 200) : null,
    body,
  });
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${s('slug')}/settings/templates`);
  return { status: 'done', message: 'Template saved.' };
}

export async function deleteTemplateAction(form: FormData): Promise<void> {
  const svc = getLeadService();
  const s = (k: string) => String(form.get(k) ?? '');
  if (svc) await svc.deleteTemplate(s('companyId'), s('id'));
  revalidatePath(`/w/${s('slug')}/settings/templates`);
}
