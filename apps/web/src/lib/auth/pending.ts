import { cookies } from 'next/headers';
import { normalizeEmail } from './validation';

/** The email waiting for its code is kept in a short-lived cookie, not in the URL. */
export const PENDING = 'vs_signin_email';

export async function pendingEmail(): Promise<string | null> {
  return normalizeEmail((await cookies()).get(PENDING)?.value);
}
