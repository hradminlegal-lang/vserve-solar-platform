'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getAccountService } from '../auth';
import { normalizePhMobile } from '../auth/validation';
import type { FormState } from '../services/actions';
import { getMarketService } from '../services/service';
import { TechReviewSchema } from '../services/types';
import { checkLogoFile } from '../verification/rules';
import { getBoardService } from './service';
import { CaptionSchema, PostSchema, ProfileSchema } from './types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const err = (message: string, values?: Record<string, string>): FormState => ({
  status: 'error',
  message,
  values,
});
const done = (message: string): FormState => ({ status: 'ok', message });
const echo = (f: FormData) =>
  Object.fromEntries(
    [...f.entries()]
      .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
      .map(([k, v]) => [k, String(v)]),
  );
const OFF = 'The marketplace is not switched on yet.';
/** Pesos typed by a person, as centavos. Empty: null. Not a number: NaN. */
const centavos = (v: string) => {
  if (!v) return null;
  return Math.round(Number(v.replace(/[,₱\s]/g, '')) * 100);
};
const whole = (v: string, otherwise: number) => (v === '' ? otherwise : Number(v));

export async function createPostAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getBoardService();
  const uid = await getAccountService()?.currentUserId();
  if (!svc || !uid) return err('Sign in first.');
  const values = echo(f);
  const phone = normalizePhMobile(str(f, 'phone'));
  if (!phone) return err('Enter a mobile number like 0917 123 4567.', values);
  if (!str(f, 'lat') || !str(f, 'lng'))
    return err('Set the location: press “Use my location” or type it in.', values);
  const pay = centavos(str(f, 'pay'));
  if (Number.isNaN(pay)) return err('Enter the pay in pesos.', values);
  const input = {
    company_id: str(f, 'company') || null,
    service: str(f, 'service'),
    details: str(f, 'details'),
    declared_kwp: Number(str(f, 'kwp') || NaN),
    people: whole(str(f, 'people'), 1),
    days: whole(str(f, 'days'), 1),
    day_price_centavos: pay,
    start_date: str(f, 'date'),
    visit_window: str(f, 'window') || 'morning',
    address: str(f, 'address'),
    barangay: str(f, 'barangay'),
    city: str(f, 'city'),
    province: str(f, 'province'),
    lat: Number(str(f, 'lat')),
    lng: Number(str(f, 'lng')),
    contact_phone: phone,
    photo_path: null as string | null,
    on_board: f.get('board') === 'on',
  };
  const checked = PostSchema.safeParse(input);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    const text: Record<string, string> = {
      lat: 'The location must be in the Philippines.',
      lng: 'The location must be in the Philippines.',
      people: 'Ask for 1 to 20 people.',
      days: 'Choose 1 to 60 days.',
      day_price_centavos: 'Enter the pay in pesos, at least ₱100 a day.',
    };
    return err(text[String(issue?.path[0])] ?? issue?.message ?? 'Check the form.', values);
  }
  const photo = f.get('photo');
  if (photo instanceof File && photo.size > 0 && !input.company_id) {
    const up = await getMarketService()?.upload(`uploads/${uid}`, photo);
    if (!up?.ok) return err(up?.message ?? OFF, values);
    checked.data.photo_path = up.value;
  }
  const r = await svc.createPost(checked.data);
  if (!r.ok) return err(r.message, values);
  revalidatePath('/market');
  redirect(`/market/${r.value}`);
}

export async function answerPostAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getBoardService();
  if (!svc) return err(OFF);
  const values = echo(f);
  const price = centavos(str(f, 'price'));
  if (Number.isNaN(price)) return err('Enter your price in pesos.', values);
  const post = str(f, 'post');
  const r = await svc.answer(post, price, str(f, 'note'));
  if (!r.ok) return err(r.message, values);
  revalidatePath(`/market/${post}`);
  return done('Sent. We tell you when they pick someone.');
}

export async function takeBackAction(_: FormState, f: FormData): Promise<FormState> {
  const post = str(f, 'post');
  const r = await getBoardService()?.takeBack(post);
  if (!r?.ok) return err(r?.message ?? OFF);
  revalidatePath(`/market/${post}`);
  return done('Taken back.');
}

export async function pickAnswerAction(_: FormState, f: FormData): Promise<FormState> {
  const r = await getBoardService()?.pick(str(f, 'answer'));
  if (!r?.ok) return err(r?.message ?? OFF);
  revalidatePath(`/market/${str(f, 'post')}`);
  redirect(`/me/bookings/${r.value}`);
}

export async function closePostAction(_: FormState, f: FormData): Promise<FormState> {
  const post = str(f, 'post');
  const r = await getBoardService()?.close(post);
  if (!r?.ok) return err(r?.message ?? OFF);
  revalidatePath(`/market/${post}`);
  revalidatePath('/market');
  return done('Closed.');
}

// ---------------------------------------------------------------- company profile
export async function saveProfileAction(_: FormState, f: FormData): Promise<FormState> {
  const values = echo(f);
  const p = ProfileSchema.safeParse({
    about: str(f, 'about'),
    serves: ['home', 'business'].filter((x) => f.get(x) === 'on'),
  });
  if (!p.success) return err(p.error.issues[0]?.message ?? 'Check the form.', values);
  const r = await getBoardService()?.saveProfile(str(f, 'companyId'), p.data.about, p.data.serves);
  if (!r?.ok) return err(r?.message ?? OFF, values);
  revalidatePath(`/w/${str(f, 'company')}/settings/profile`);
  return { status: 'ok', message: 'Saved. Everyone can see it now.', values };
}

export async function addPhotoAction(_: FormState, f: FormData): Promise<FormState> {
  const values = echo(f);
  const file = f.get('photo');
  if (!(file instanceof File) || !file.size) return err('Choose a photo.', values);
  const check = checkLogoFile(file);
  if (!check.ok) return err('Use a JPG, PNG or WebP photo under 2 MB.', values);
  const caption = CaptionSchema.safeParse(str(f, 'caption'));
  if (!caption.success) return err(caption.error.issues[0]?.message ?? 'Check the text.', values);
  const r = await getBoardService()?.addPhoto(str(f, 'companyId'), file, check.ext, caption.data);
  if (!r?.ok) return err(r?.message ?? OFF, values);
  revalidatePath(`/w/${str(f, 'company')}/settings/profile`);
  return done('Photo added.');
}

export async function deletePhotoAction(_: FormState, f: FormData): Promise<FormState> {
  const r = await getBoardService()?.deletePhoto(str(f, 'photo'));
  if (!r?.ok) return err(r?.message ?? OFF);
  revalidatePath(`/w/${str(f, 'company')}/settings/profile`);
  return done('Photo removed.');
}

// ---------------------------------------------------------------- shop order review
export async function reviewOrderAction(_: FormState, f: FormData): Promise<FormState> {
  const values = echo(f);
  const p = TechReviewSchema.safeParse({
    rating: Number(str(f, 'rating') || NaN),
    body: str(f, 'body'),
  });
  if (!p.success) return err(p.error.issues[0]?.message ?? 'Check the review.', values);
  const r = await getBoardService()?.reviewOrder(str(f, 'order'), p.data.rating, p.data.body);
  if (!r?.ok) return err(r?.message ?? OFF, values);
  revalidatePath(`/me/orders/${str(f, 'order')}`);
  return done(
    r.value === 'published'
      ? 'Thank you. Your review is public now.'
      : 'Thank you. VServe reads it before it is public.',
  );
}

// ---------------------------------------------------------------- VServe staff
export async function takeDownAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getBoardService();
  const note = str(f, 'note');
  const r = str(f, 'photo')
    ? await svc?.removePhoto(str(f, 'photo'), note)
    : await svc?.removePost(str(f, 'post'), note);
  if (!r?.ok) return err(r?.message ?? OFF, { note });
  revalidatePath('/admin/market');
  revalidatePath('/market');
  return done('Taken down.');
}
