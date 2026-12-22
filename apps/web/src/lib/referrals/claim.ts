import { cookies } from 'next/headers';
import { getReferralService } from './service';

export const REFERRAL_COOKIE = 'vs_ref';

/** After sign-in: links the person to the referrer whose link they opened, then forgets the cookie. */
export async function claimReferralCookie() {
  const jar = await cookies();
  const id = jar.get(REFERRAL_COOKIE)?.value;
  if (!id) return;
  if (/^[0-9a-f-]{36}$/.test(id)) await getReferralService()?.claim(id);
  jar.delete(REFERRAL_COOKIE);
}
