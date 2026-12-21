'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { pinCookie } from './pin-cookie';

/** Keeps the customer's PIN in an http-only cookie for this proposal, never in the address bar. */
export async function submitPinAction(form: FormData): Promise<void> {
  const token = String(form.get('token') ?? '');
  const pin = String(form.get('pin') ?? '')
    .replace(/\D/g, '')
    .slice(0, 6);
  if (!/^[0-9a-f]{48}$/.test(token)) return;
  (await cookies()).set(pinCookie(token), pin, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: `/p/${token}`,
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect(`/p/${token}`);
}
