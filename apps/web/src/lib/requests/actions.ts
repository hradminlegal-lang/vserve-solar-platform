'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { FormState } from '../services/actions';
import { getRequestService } from './service';
import { ReviewInputSchema, SolarProfileSchema } from './types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const echo = (f: FormData) =>
  Object.fromEntries(
    [...f.entries()]
      .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
      .map(([k, v]) => [k, String(v)]),
  );
const err = (message: string, values?: Record<string, string>): FormState => ({
  status: 'error',
  message,
  values,
});
const pesosToCentavos = (v: string): number | null => {
  if (!v) return null;
  const n = Number(v.replace(/[,₱\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};
const NO_SERVICE = 'Proposal requests are not switched on yet.';

// ---------------------------------------------------------------- customer
export async function saveSolarProfileAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const budget = pesosToCentavos(str(f, 'budget'));
  if (budget === null || Number.isNaN(budget)) return err('Enter your budget in pesos.', values);
  const parsed = SolarProfileSchema.safeParse({
    address: str(f, 'address'),
    barangay: str(f, 'barangay'),
    city: str(f, 'city'),
    province: str(f, 'province'),
    lat: Number(str(f, 'lat') || NaN),
    lng: Number(str(f, 'lng') || NaN),
    propertyType: str(f, 'propertyType'),
    roofType: str(f, 'roofType'),
    utility: str(f, 'utility'),
    monthlyKwh: Number(str(f, 'monthlyKwh') || NaN),
    goal: str(f, 'goal'),
    timelineMonths: str(f, 'timeline') ? Number(str(f, 'timeline')) : null,
    budgetCentavos: budget,
    financingInterest: f.get('financing') === 'on',
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    const text: Record<string, string> = {
      lat: 'Set the pin on your house: press “Use my location” or type it in.',
      lng: 'Set the pin on your house: press “Use my location” or type it in.',
      monthlyKwh: 'Enter your average monthly kWh (on your bill).',
    };
    return err(text[field] ?? parsed.error.issues[0]?.message ?? 'Check the form.', values);
  }
  const res = await svc.saveSolarProfile(parsed.data);
  if (!res.ok) return err(res.message, values);
  revalidatePath('/me/solar-profile');
  revalidatePath('/me/requests');
  return { status: 'ok', message: 'Profile saved.', values };
}

export async function devRoofCheckAction(): Promise<FormState> {
  const svc = getRequestService();
  if (!svc?.devRoofCheck) return err('Not available.');
  const res = await svc.devRoofCheck();
  if (!res.ok) return err(res.message);
  revalidatePath('/me/solar-profile');
  return { status: 'ok', message: 'Test roof check added.' };
}

export async function createRequestAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const notes = str(f, 'notes').slice(0, 1000);
  const company = str(f, 'company');
  const res = company
    ? await svc.askCompany(company, notes)
    : await svc.createRequest(notes, f.get('board') === 'on');
  if (!res.ok) return err(res.message, echo(f));
  revalidatePath('/me/requests');
  redirect(`/me/requests/${res.value}`);
}

/** VServe asks more companies for an open request, up to 3 in all. */
export async function fillRequestAction(_: FormState, f: FormData): Promise<FormState> {
  const res = await getRequestService()?.fill(str(f, 'id'));
  if (!res?.ok) return err(res?.message ?? NO_SERVICE);
  revalidatePath(`/me/requests/${str(f, 'id')}`);
  return res.value
    ? { status: 'ok', message: `Done. We asked ${res.value} more.` }
    : err('No other checked company covers your city yet. We will tell you when one does.');
}

/** Shows an open request in the marketplace, or takes it out again. */
export async function boardRequestAction(_: FormState, f: FormData): Promise<FormState> {
  const on = str(f, 'on') === 'yes';
  const res = await getRequestService()?.setBoard(str(f, 'id'), on);
  if (!res?.ok) return err(res?.message ?? NO_SERVICE);
  revalidatePath(`/me/requests/${str(f, 'id')}`);
  revalidatePath('/market');
  return {
    status: 'ok',
    message: on ? 'Your request is in the marketplace.' : 'Taken out of the marketplace.',
  };
}

/** A checked installer takes a free place (1 credit). */
export async function takeCustomerAction(_: FormState, f: FormData): Promise<FormState> {
  const res = await getRequestService()?.take(str(f, 'request'), str(f, 'companyId'));
  if (!res?.ok) return err(res?.message ?? NO_SERVICE);
  revalidatePath('/market');
  redirect(`/w/${str(f, 'company')}/leads/${res.value}`);
}

export async function cancelRequestAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.cancelRequest(str(f, 'id'));
  if (!res.ok) return err(res.message);
  revalidatePath(`/me/requests/${str(f, 'id')}`);
  return { status: 'ok', message: 'Request closed.' };
}

/** Called by the proposal page (client) for a signed-in customer's own request. */
export async function acceptRequestProposalAction(
  proposalId: string,
  option: number,
  name: string,
  terms: boolean,
): Promise<{ ok: true; value: undefined } | { ok: false; message: string }> {
  const svc = getRequestService();
  if (!svc || !/^[0-9a-f-]{36}$/i.test(proposalId))
    return { ok: false, message: 'That proposal was not found.' };
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || h.get('x-real-ip') || null;
  const res = await svc.acceptProposal(
    proposalId,
    option,
    name.slice(0, 120),
    terms,
    ip,
    h.get('user-agent'),
  );
  if (!res.ok) return res;
  revalidatePath('/me/requests', 'layout');
  return { ok: true, value: undefined };
}

export async function submitReviewAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const before = pesosToCentavos(str(f, 'billBefore'));
  const after = pesosToCentavos(str(f, 'billAfter'));
  const kwp = str(f, 'kwp') ? Number(str(f, 'kwp')) : null;
  if (Number.isNaN(before) || Number.isNaN(after) || (kwp !== null && !(kwp > 0)))
    return err('Use numbers for the bills and system size.', values);
  const parsed = ReviewInputSchema.safeParse({
    rating: Number(str(f, 'rating') || 0),
    body: str(f, 'body'),
    systemKwp: kwp,
    billBeforeCentavos: before,
    billAfterCentavos: after,
  });
  if (!parsed.success) return err(parsed.error.issues[0]?.message ?? 'Check the review.', values);
  const res = await svc.submitReview(str(f, 'inviteId'), parsed.data);
  if (!res.ok) return err(res.message, values);
  revalidatePath(`/me/requests/${str(f, 'requestId')}`);
  return {
    status: 'ok',
    message:
      'Thank you. Your review is saved; reviews with links or phone numbers are checked by VServe first.',
  };
}

// ---------------------------------------------------------------- company
export async function saveMarketplaceAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const cap = str(f, 'capacity');
  const capacity = cap ? Number(cap) : null;
  if (capacity !== null && !(Number.isInteger(capacity) && capacity >= 1 && capacity <= 1000))
    return err('Monthly limit: a whole number from 1 to 1000, or empty for no limit.', echo(f));
  const res = await svc.saveMarketplace(str(f, 'companyId'), f.get('accepting') === 'on', capacity);
  if (!res.ok) return err(res.message, echo(f));
  revalidatePath(`/w/${str(f, 'company')}/requests`);
  return { status: 'ok', message: 'Saved.', values: echo(f) };
}

export async function respondRequestAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const accept = str(f, 'answer') === 'accept';
  const res = await svc.respond(str(f, 'inviteId'), accept, str(f, 'reason'));
  if (!res.ok) return err(res.message);
  revalidatePath(`/w/${str(f, 'company')}/requests`);
  if (accept && res.value) redirect(`/w/${str(f, 'company')}/leads/${res.value}`);
  return { status: 'ok', message: 'Declined. The request goes to another company.' };
}

export async function replyReviewAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.reply(str(f, 'reviewId'), str(f, 'reply'));
  if (!res.ok) return err(res.message, echo(f));
  revalidatePath(`/w/${str(f, 'company')}/reviews`);
  return { status: 'ok', message: 'Reply posted.' };
}

// ---------------------------------------------------------------- VServe admin
export async function grantCreditsAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const delta = Number(str(f, 'delta'));
  if (!Number.isInteger(delta)) return err('Enter a whole number.', echo(f));
  const res = await svc.grantCredits(str(f, 'companyId'), delta, str(f, 'note'));
  if (!res.ok) return err(res.message, echo(f));
  revalidatePath('/admin/marketplace');
  return { status: 'ok', message: `Done. New balance: ${res.value}.` };
}

export async function moderateReviewAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getRequestService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.moderate(
    str(f, 'reviewId'),
    str(f, 'decision') === 'publish',
    str(f, 'note'),
  );
  if (!res.ok) return err(res.message, echo(f));
  revalidatePath('/admin/marketplace');
  return { status: 'ok', message: 'Saved.' };
}
