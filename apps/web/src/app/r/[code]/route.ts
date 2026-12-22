import { type NextRequest, NextResponse } from 'next/server';
import { getAccountService } from '@/lib/auth';
import { REFERRAL_COOKIE } from '@/lib/referrals/claim';
import { getReferralService } from '@/lib/referrals/service';

/** A shared referral link: remembers the visit for 90 days, then shows the bill calculator. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const svc = getReferralService();
  const click = /^[a-z0-9-]{3,30}$/i.test(code) ? await svc?.click(code) : null;
  const res = NextResponse.redirect(new URL('/', req.nextUrl), 303);
  if (!click || !svc) return res;
  if (await getAccountService()?.currentUserId()) await svc.claim(click);
  // First referrer wins: an earlier link in this browser stays.
  else if (!req.cookies.get(REFERRAL_COOKIE))
    res.cookies.set(REFERRAL_COOKIE, click, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' && !!process.env.VERCEL,
      maxAge: 90 * 86_400,
      path: '/',
    });
  return res;
}
