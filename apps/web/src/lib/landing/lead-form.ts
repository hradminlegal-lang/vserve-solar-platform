/** The public lead form (landing page and website widget). Pure so it can be unit-tested. */
import { createHash } from 'node:crypto';
import { normalizeEmail, normalizeName, normalizePhMobile } from '../auth/validation';
import type { PublicLead } from './types';

export function parsePublicLead(
  get: (k: string) => string,
  utm: Record<string, string>,
): { lead: PublicLead | null; errors: Record<string, string>; bot: boolean } {
  const errors: Record<string, string> = {};
  // Hidden field people never see; bots fill it in.
  const bot = get('website') !== '';
  const name = normalizeName(get('fullName'));
  if (!name) errors.fullName = 'Enter your name.';
  const phone = normalizePhMobile(get('phone'));
  if (!phone) errors.phone = 'Enter a mobile number like 0917 123 4567.';
  const emailRaw = get('email');
  const email = emailRaw ? normalizeEmail(emailRaw) : null;
  if (emailRaw && !email) errors.email = 'Enter a valid email, or leave it blank.';
  const billRaw = get('bill').replace(/[,₱\s]/g, '');
  const bill = billRaw ? Number(billRaw) : null;
  if (bill !== null && !(Number.isFinite(bill) && bill >= 0 && bill <= 10_000_000))
    errors.bill = 'Enter your monthly bill in pesos.';
  if (get('consent') !== 'on') errors.consent = 'Please agree so the company can contact you.';
  const city = get('city').slice(0, 80) || null;
  if (Object.keys(errors).length) return { lead: null, errors, bot };
  return {
    bot,
    errors,
    lead: {
      full_name: name!,
      phone_e164: phone!,
      email,
      city,
      monthly_bill_centavos: bill === null ? null : Math.round(bill * 100),
      consent: true,
      utm,
    },
  };
}

/** The visitor's IP, hashed with a secret salt. The address itself is never stored. */
export function hashIp(ip: string, salt: string): string {
  return createHash('sha256').update(`${salt}|${ip}`).digest('hex');
}

export function clientIp(h: Headers): string {
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
}
