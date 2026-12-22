'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAccountService } from './index';
import { claimReferralCookie } from '../referrals/claim';
import { PENDING, pendingEmail } from './pending';
import {
  normalizeCode,
  normalizeEmail,
  normalizeName,
  normalizePhMobile,
  safeNext,
} from './validation';

function back(params: Record<string, string>): never {
  redirect(`/sign-in?${new URLSearchParams(params).toString()}`);
}

export async function sendCodeAction(form: FormData) {
  const next = safeNext(form.get('next'));
  const svc = getAccountService();
  if (!svc) back({ error: 'unavailable', next });
  const email = normalizeEmail(form.get('email'));
  if (!email) back({ error: 'email', next });
  const res = await svc.sendCode(email);
  if (!res.ok) back({ error: res.reason === 'rate_limited' ? 'rate' : 'send', next });
  (await cookies()).set(PENDING, email, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && !!process.env.VERCEL,
    maxAge: 15 * 60,
    path: '/sign-in',
  });
  back({ step: 'code', next });
}

export async function verifyCodeAction(form: FormData) {
  const next = safeNext(form.get('next'));
  const svc = getAccountService();
  const email = await pendingEmail();
  if (!svc || !email) back({ error: 'expired', next });
  const code = normalizeCode(form.get('code'));
  if (!code) back({ step: 'code', error: 'code', next });
  const res = await svc.verifyCode(email, code);
  if (!res.ok) back({ step: 'code', error: res.reason === 'rate_limited' ? 'rate' : 'code', next });
  (await cookies()).delete({ name: PENDING, path: '/sign-in' });
  const account = await svc.getAccount();
  await claimReferralCookie();
  if (!account?.privacyConsentAt) {
    redirect(`/sign-in/consent?${new URLSearchParams({ next }).toString()}`);
  }
  redirect(next);
}

export async function consentAction(form: FormData) {
  const next = safeNext(form.get('next'));
  const svc = getAccountService();
  if (!svc) redirect('/sign-in');
  if (form.get('agree') !== 'on') {
    redirect(`/sign-in/consent?${new URLSearchParams({ next, error: 'agree' }).toString()}`);
  }
  const res = await svc.recordConsent();
  if (!res.ok) redirect(`/sign-in?${new URLSearchParams({ next }).toString()}`);
  redirect(next);
}

export type ProfileFormState = {
  status: 'idle' | 'saved' | 'error';
  message?: string;
  field?: 'fullName' | 'phone';
  values: { fullName: string; phone: string };
};

/** Saves name and mobile number. Returns the entered values so nothing is lost on an error. */
export async function saveProfileAction(
  _prev: ProfileFormState,
  form: FormData,
): Promise<ProfileFormState> {
  const values = {
    fullName: String(form.get('fullName') ?? '').trim(),
    phone: String(form.get('phone') ?? '').trim(),
  };
  const svc = getAccountService();
  if (!svc) redirect('/sign-in');
  const fullName = values.fullName === '' ? null : normalizeName(values.fullName);
  const phone = values.phone === '' ? null : normalizePhMobile(values.phone);
  if (values.fullName !== '' && !fullName) {
    return {
      status: 'error',
      field: 'fullName',
      message: 'Enter your name (at least 2 letters), or leave it empty.',
      values,
    };
  }
  if (values.phone !== '' && !phone) {
    return {
      status: 'error',
      field: 'phone',
      message: 'Enter a Philippine mobile number like 0917 123 4567, or leave it empty.',
      values,
    };
  }
  const res = await svc.updateAccount({ fullName, phone });
  if (!res.ok) {
    if (res.reason === 'signed_out') redirect('/sign-in?next=%2Fme');
    return { status: 'error', message: 'Could not save. Please try again.', values };
  }
  return {
    status: 'saved',
    message: 'Profile saved.',
    values: { fullName: fullName ?? '', phone: phone ? `0${phone.slice(3)}` : '' },
  };
}

export async function signOutAction() {
  await getAccountService()?.signOut();
  redirect('/');
}
