import { cookies } from 'next/headers';
import { normalizeEmail } from './validation';

/** The email waiting for its code is kept in a short-lived cookie, not in the URL. */
const PENDING = 'vs_signin_email';

export async function pendingEmail(): Promise<string | null> {
  return normalizeEmail((await cookies()).get(PENDING)?.value);
}

export async function setPendingEmail(email: string) {
  (await cookies()).set(PENDING, email, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && !!process.env.VERCEL,
    maxAge: 15 * 60,
    path: '/',
  });
}

export async function clearPendingEmail() {
  (await cookies()).delete({ name: PENDING, path: '/' });
}
