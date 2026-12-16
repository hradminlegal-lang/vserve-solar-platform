'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { normalizeEmail, normalizeName, normalizePhMobile } from '../auth/validation';
import { getCrmService } from './index';
import { LOST_REASONS, type LostReason, SOURCES, type Source, type Stage, STAGES } from './stages';

export async function moveLeadAction(input: {
  slug: string;
  leadId: string;
  stage: string;
  lostReason: string | null;
  note: string | null;
}): Promise<{ ok: boolean; message?: string }> {
  const svc = getCrmService();
  if (!svc) return { ok: false, message: 'Not available.' };
  if (!STAGES.includes(input.stage as Stage)) return { ok: false, message: 'Unknown stage.' };
  const reason =
    input.lostReason && LOST_REASONS.includes(input.lostReason as LostReason)
      ? (input.lostReason as LostReason)
      : null;
  const res = await svc.moveLead(
    input.leadId,
    input.stage as Stage,
    reason,
    input.note?.trim().slice(0, 500) || null,
  );
  if (!res.ok) return { ok: false, message: res.message };
  revalidatePath(`/w/${input.slug}/pipeline`);
  return { ok: true };
}

export type LeadFormState = {
  status: 'idle' | 'error';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};

export async function createLeadAction(_p: LeadFormState, form: FormData): Promise<LeadFormState> {
  const svc = getCrmService();
  if (!svc) return { status: 'error', message: 'Not available.' };
  const s = (k: string) => String(form.get(k) ?? '').trim();
  const values = {
    fullName: s('fullName'),
    phone: s('phone'),
    email: s('email'),
    city: s('city'),
    source: s('source'),
    bill: s('bill'),
    assignedTo: s('assignedTo'),
    campaignId: s('campaignId'),
  };
  const errors: Record<string, string> = {};
  const fullName = normalizeName(values.fullName);
  if (!fullName) errors.fullName = 'Enter the customer’s name.';
  const phone = values.phone ? normalizePhMobile(values.phone) : null;
  if (values.phone && !phone) errors.phone = 'Enter a Philippine mobile number like 0917 123 4567.';
  const email = values.email ? normalizeEmail(values.email) : null;
  if (values.email && !email) errors.email = 'Enter a valid email address.';
  if (!phone && !email && !errors.phone && !errors.email)
    errors.phone = 'Enter a mobile number or an email.';
  if (!SOURCES.includes(values.source as Source))
    errors.source = 'Choose where the lead came from.';
  const bill = values.bill ? Number(values.bill.replace(/,/g, '')) : null;
  if (bill !== null && !(Number.isFinite(bill) && bill >= 0 && bill <= 10_000_000))
    errors.bill = 'Enter the monthly bill in pesos.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };
  const slug = s('slug');
  const res = await svc.createLead(s('companyId'), {
    fullName: fullName!,
    phoneE164: phone,
    email,
    city: values.city || null,
    source: values.source as Source,
    monthlyBillCentavos: bill === null ? null : Math.round(bill * 100),
    assignedTo: values.assignedTo || null,
    campaignId: values.campaignId || null,
  });
  if (!res.ok) return { status: 'error', message: res.message, values };
  revalidatePath(`/w/${slug}/pipeline`);
  redirect(`/w/${slug}/pipeline?added=1`);
}
