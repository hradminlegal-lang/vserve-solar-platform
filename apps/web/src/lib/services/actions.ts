'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getAccountService } from '../auth';
import { normalizePhMobile } from '../auth/validation';
import { getSystemService } from '../systems/service';
import { getMarketService } from './service';
import {
  BookingInputSchema,
  type BookingStatus,
  checklistFor,
  type DisputeKind,
  DisputeKinds,
  ListingSchema,
  SERVICES,
  type Service,
  TechnicianInputSchema,
  TechReviewSchema,
} from './types';

export type FormState = {
  status: 'idle' | 'ok' | 'error';
  message?: string;
  values?: Record<string, string>;
};

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  return v === '' ? NaN : Number(v);
};
const file = (f: FormData, k: string) => {
  const v = f.get(k);
  return v instanceof File && v.size > 0 ? v : null;
};
const err = (message: string, values?: Record<string, string>): FormState => ({
  status: 'error',
  message,
  values,
});
/** Pesos typed by an admin, stored as integer centavos. */
const centavos = (pesos: number) => Math.round(pesos * 100);

// ---------------------------------------------------------------- customer
export async function bookAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  const uid = await getAccountService()?.currentUserId();
  if (!svc || !uid) return err('Sign in first.');
  const values = Object.fromEntries(
    [
      'service',
      'kwp',
      'address',
      'barangay',
      'city',
      'province',
      'lat',
      'lng',
      'date',
      'window',
      'phone',
      'notes',
      'days',
    ].map((k) => [k, str(f, k)]),
  );
  const phone = normalizePhMobile(values.phone);
  if (!phone) return err('Enter a mobile number like 0917 123 4567.', values);
  if (!(num(f, 'kwp') > 0)) return err('Enter the system size in kWp.', values);
  if (!Number.isFinite(num(f, 'lat')) || !Number.isFinite(num(f, 'lng')))
    return err('Set your location: press “Use my location” or type it in.', values);
  let roof: string | null = null;
  const photo = file(f, 'roof');
  if (photo) {
    const up = await svc.upload(`uploads/${uid}`, photo);
    if (!up.ok) return err(up.message, values);
    roof = up.value;
  }
  const parsed = BookingInputSchema.safeParse({
    service: values.service,
    declared_kwp: num(f, 'kwp'),
    address: values.address,
    barangay: values.barangay,
    city: values.city,
    province: values.province,
    lat: num(f, 'lat'),
    lng: num(f, 'lng'),
    visit_date: values.date,
    visit_window: values.window,
    contact_phone: phone,
    notes: values.notes,
    roof_photo_path: roof,
    technician_id: str(f, 'technician') || null,
    company_id: str(f, 'company') || null,
    work_days: values.service === 'crew' ? num(f, 'days') : 1,
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    const text: Record<string, string> = {
      address: 'Enter your street address.',
      city: 'Enter your city or town.',
      lat: 'Your location must be in the Philippines.',
      lng: 'Your location must be in the Philippines.',
      visit_date: 'Choose a visit date.',
      visit_window: 'Choose morning or afternoon.',
      service: 'Choose a service.',
      declared_kwp: 'Enter the system size in kWp.',
      work_days: 'Enter the number of days, from 1 to 60.',
    };
    return err(text[field] ?? 'Check the form and try again.', values);
  }
  const res = await svc.createBooking(parsed.data);
  if (!res.ok) return err(res.message, values);
  const ticket = str(f, 'ticket');
  if (ticket) {
    const linked = await getSystemService()?.linkBooking(
      ticket,
      res.value,
      f.get('share') === 'on',
    );
    if (linked && !linked.ok)
      return err(`Booked, but not linked to your request: ${linked.message}`);
  }
  redirect(`/me/bookings/${res.value}`);
}

/** The customer picks another technician, or (no technician) opens the job to everyone nearby. */
export async function pickAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const id = str(f, 'id');
  const res = await svc.pick(id, str(f, 'technician') || null);
  if (!res.ok) return err(res.message);
  revalidatePath(`/me/bookings/${id}`);
  redirect(`/me/bookings/${id}`);
}

/** The picked technician answers. */
export async function answerAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const answer = str(f, 'answer');
  if (answer !== 'yes' && answer !== 'no') return err('Choose yes or no.');
  const yes = answer === 'yes';
  const price = num(f, 'price');
  const note = str(f, 'note').slice(0, 300);
  const res = await svc.answer(
    str(f, 'id'),
    yes,
    yes && Number.isFinite(price) ? centavos(price) : null,
    note,
  );
  if (!res.ok) return err(res.message, { price: str(f, 'price'), note });
  revalidatePath('/technicians/jobs');
  return { status: 'ok' };
}

export async function listingAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const rate = num(f, 'rate');
  const parsed = ListingSchema.safeParse({
    listed: f.get('listed') === 'on',
    bio: str(f, 'bio'),
    work: SERVICES.filter((s: Service) => f.get(`work_${s}`) === 'on'),
    day_rate_centavos: Number.isFinite(rate) ? centavos(rate) : null,
  });
  if (!parsed.success) return err('Use up to 500 letters, and a day rate from ₱100 to ₱100,000.');
  const res = await svc.saveListing(parsed.data);
  if (!res.ok) return err(res.message);
  revalidatePath('/technicians', 'layout');
  return {
    status: 'ok',
    message: parsed.data.listed ? 'Saved. People can find and pick you.' : 'Saved. You are hidden.',
  };
}

export async function payAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const res = await svc.checkout(str(f, 'id'));
  if (!res.ok) return err(res.message);
  redirect(res.value.url);
}

/** Test mode only: stands in for the PayMongo webhook. The real path never uses it. */
export async function devPayAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc?.devPay) return err('Not available.');
  const id = str(f, 'id');
  const res = await svc.devPay(id);
  if (!res.ok) return err(res.message);
  revalidatePath(`/me/bookings/${id}`);
  return { status: 'ok' };
}

const CUSTOMER_STEPS: BookingStatus[] = ['cancelled', 'completed', 'disputed'];
const TECH_STEPS: BookingStatus[] = [
  'accepted',
  'en_route',
  'in_progress',
  'awaiting_approval',
  'disputed',
];

export async function stepAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const id = str(f, 'id');
  const to = str(f, 'to') as BookingStatus;
  if (![...CUSTOMER_STEPS, ...TECH_STEPS].includes(to))
    return err('That is not possible at this step.');
  const kindRaw = str(f, 'kind');
  const kind = (DisputeKinds as readonly string[]).includes(kindRaw)
    ? (kindRaw as DisputeKind)
    : undefined;
  if (to === 'disputed' && !kind) return err('Choose what happened.');
  const note = str(f, 'note').slice(0, 1000);
  if (to === 'disputed' && kind !== 'cancel_after_accept' && note.length < 5)
    return err('Tell us what happened in a few words.');
  const res = await svc.transition(id, to, note || undefined, kind);
  if (!res.ok) return err(res.message);
  revalidatePath(`/me/bookings/${id}`);
  revalidatePath(`/technicians/jobs/${id}`);
  if (to === 'accepted') redirect(`/technicians/jobs/${id}`);
  return { status: 'ok' };
}

export async function rescheduleAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const id = str(f, 'id');
  const window = str(f, 'window');
  if (window !== 'morning' && window !== 'afternoon') return err('Choose morning or afternoon.');
  const res = await svc.reschedule(id, str(f, 'date'), window);
  if (!res.ok) return err(res.message);
  revalidatePath(`/me/bookings/${id}`);
  revalidatePath(`/technicians/jobs/${id}`);
  return { status: 'ok', message: 'New date saved.' };
}

// ---------------------------------------------------------------- technician
export async function technicianAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  const uid = await getAccountService()?.currentUserId();
  if (!svc || !uid) return err('Sign in first.');
  const values = Object.fromEntries(
    [
      'kind',
      'companyId',
      'name',
      'phone',
      'licenceType',
      'licenceNo',
      'licenceExpiry',
      'lat',
      'lng',
      'city',
    ].map((k) => [k, str(f, k)]),
  );
  const submit = str(f, 'intent') === 'submit';
  const kind = values.kind === 'company' ? 'company' : 'individual';
  const phone = values.phone ? normalizePhMobile(values.phone) : null;
  if (values.phone && !phone) return err('Enter a mobile number like 0917 123 4567.', values);
  const folder = `technicians/${kind === 'company' ? values.companyId : uid}`;
  const paths: Record<string, string | null> = { id: null, licence: null };
  for (const k of ['id', 'licence'] as const) {
    const doc = file(f, `${k}Doc`);
    if (doc) {
      const up = await svc.upload(folder, doc);
      if (!up.ok) return err(up.message, values);
      paths[k] = up.value;
    }
  }
  const lat = num(f, 'lat');
  const lng = num(f, 'lng');
  const parsed = TechnicianInputSchema.safeParse({
    kind,
    company_id: kind === 'company' ? values.companyId || null : null,
    display_name: values.name,
    phone_e164: phone,
    licence_type: values.licenceType || null,
    licence_no: values.licenceNo || null,
    licence_expiry: values.licenceExpiry || null,
    id_document_path: paths.id,
    licence_document_path: paths.licence,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    base_city: values.city || null,
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    const text: Record<string, string> = {
      display_name: 'Enter your name or business name.',
      company_id: 'Choose the company.',
      lat: 'Your base location must be in the Philippines.',
      lng: 'Your base location must be in the Philippines.',
    };
    return err(text[field] ?? 'Check the form and try again.', values);
  }
  const res = await svc.saveTechnician(parsed.data, submit);
  if (!res.ok) return err(res.message, values);
  revalidatePath('/technicians/apply');
  return {
    status: 'ok',
    message: submit
      ? 'Sent for review. VServe checks applications within 2 working days.'
      : 'Saved.',
    values,
  };
}

export async function photoAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const id = str(f, 'id');
  const kind = str(f, 'kind') === 'after' ? 'after' : 'before';
  const files = f.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0);
  if (files.length === 0) return err('Choose at least one photo.');
  for (const p of files.slice(0, 10)) {
    const res = await svc.addPhoto(id, kind, p);
    if (!res.ok) return err(res.message);
  }
  revalidatePath(`/technicians/jobs/${id}`);
  return {
    status: 'ok',
    message: `${files.length} ${files.length === 1 ? 'photo' : 'photos'} added.`,
  };
}

export async function checklistAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Bookings are not switched on yet.');
  const id = str(f, 'id');
  const b = await svc.booking(id);
  if (!b) return err('That booking was not found.');
  const items = Object.fromEntries(
    checklistFor(b.service).map((c) => [c.key, f.get(c.key) === 'on']),
  );
  const res = await svc.saveChecklist(id, items);
  if (!res.ok) return err(res.message);
  revalidatePath(`/technicians/jobs/${id}`);
  return {
    status: 'ok',
    message: Object.values(items).every(Boolean) ? 'Checklist complete.' : 'Checklist saved.',
  };
}

// ---------------------------------------------------------------- VServe admin
export async function reviewTechnicianAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const decision = str(f, 'decision');
  if (!['approved', 'rejected', 'suspended'].includes(decision)) return err('Choose a decision.');
  const res = await svc.review(str(f, 'techId'), decision as 'approved', str(f, 'reason'));
  if (!res.ok) return err(res.message);
  revalidatePath('/admin/services');
  return { status: 'ok' };
}

export async function priceQuoteAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const price = num(f, 'price');
  if (!(price >= 100)) return err('Enter a price from ₱100.');
  const res = await svc.priceQuote(str(f, 'id'), centavos(price));
  if (!res.ok) return err(res.message);
  revalidatePath('/admin/services');
  return { status: 'ok' };
}

export async function submitTechReviewAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const id = str(f, 'id');
  const values = { rating: str(f, 'rating'), body: str(f, 'body') };
  const p = TechReviewSchema.safeParse({ rating: num(f, 'rating'), body: values.body });
  if (!p.success) return err(p.error.issues[0]!.message, values);
  const res = await svc.submitReview(id, p.data.rating, p.data.body);
  if (!res.ok) return err(res.message, values);
  revalidatePath(`/me/bookings/${id}`);
  return { status: 'ok' };
}

export async function replyTechReviewAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const res = await svc.replyReview(str(f, 'reviewId'), str(f, 'reply'));
  if (!res.ok) return err(res.message, { reply: str(f, 'reply') });
  revalidatePath('/technicians/reviews');
  return { status: 'ok' };
}

export async function moderateTechReviewAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const decision = str(f, 'decision');
  if (decision !== 'publish' && decision !== 'hide') return err('Choose a decision.');
  const res = await svc.moderateReview(str(f, 'reviewId'), decision === 'publish', str(f, 'note'));
  if (!res.ok) return err(res.message);
  revalidatePath('/admin/services');
  return { status: 'ok' };
}

export async function resolveDisputeAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err('Not available.');
  const outcome = str(f, 'outcome');
  if (!['completed', 'broadcasted', 'cancelled'].includes(outcome))
    return err('Choose an outcome.');
  const refund = num(f, 'refund');
  const res = await svc.resolve(
    str(f, 'id'),
    outcome as 'completed',
    outcome === 'cancelled' ? (Number.isFinite(refund) ? centavos(refund) : null) : null,
    str(f, 'note'),
    f.get('strike') === 'on',
  );
  if (!res.ok) return err(res.message);
  revalidatePath('/admin/services');
  return { status: 'ok' };
}
