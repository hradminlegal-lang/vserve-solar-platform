'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAccountService } from '../auth';
import { MAX_BILL_BYTES, MAX_BILLS, parseOnboarding } from './answers';
import { getOnboardingService } from './index';

const BILL_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export type OnboardingFormState = {
  status: 'idle' | 'error';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};

/** Customer side: saves the form, then sends the bills to the company. */
export async function completeOnboardingAction(
  _p: OnboardingFormState,
  form: FormData,
): Promise<OnboardingFormState> {
  const svc = getOnboardingService();
  if (!svc || !(await getAccountService()?.currentUserId()))
    return { status: 'error', message: 'Sign in to continue.' };
  const token = String(form.get('token') ?? '');
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') values[k] = v.trim();
  const { answers, errors } = parseOnboarding((k) => values[k] ?? '');

  const bills = form.getAll('bills').filter((f): f is File => f instanceof File && f.size > 0);
  if (bills.length > MAX_BILLS) errors.bills = `Send up to ${MAX_BILLS} bills.`;
  else if (bills.some((f) => !BILL_TYPES.includes(f.type)))
    errors.bills = 'Bills must be photos (JPG, PNG, WebP) or PDFs.';
  else if (bills.some((f) => f.size > MAX_BILL_BYTES))
    errors.bills = 'Each bill can be up to 10 MB.';
  else if (bills.reduce((a, f) => a + f.size, 0) > 20 * 1024 * 1024)
    errors.bills = 'Send up to 20 MB of bills at a time. The company can ask for the rest later.';
  if (!answers || Object.keys(errors).length)
    return { status: 'error', errors, values, message: 'Check the fields marked below.' };

  const res = await svc.complete(token, answers);
  if (!res.ok) return { status: 'error', message: res.message, values };
  let failed = 0;
  for (const f of bills)
    if (!(await svc.uploadBill(res.value.linkId, res.value.companyId, f)).ok) failed++;
  redirect(`/onboard/${token}?done=1${failed ? `&failed=${failed}` : ''}`);
}

/** Company side: makes a new link for a lead and returns its full address. */
export async function createOnboardingLinkAction(input: {
  slug: string;
  leadId: string;
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const svc = getOnboardingService();
  if (!svc) return { ok: false, message: 'Not available.' };
  const res = await svc.createLink(input.leadId);
  if (!res.ok) return res;
  const h = await headers();
  const base =
    process.env.NEXT_PUBLIC_SITE_URL ??
    `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  revalidatePath(`/w/${input.slug}/leads/${input.leadId}`);
  return { ok: true, url: `${base.replace(/\/$/, '')}/onboard/${res.value}` };
}
