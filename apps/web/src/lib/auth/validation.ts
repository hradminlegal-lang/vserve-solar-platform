/** Input rules for sign-in and the profile. Pure functions, unit-tested. */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/** The 6-digit code from the sign-in email; spaces and dashes are ignored. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.replace(/[\s-]/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

/** Philippine mobile number to E.164 (+639XXXXXXXXX). Accepts 09…, 9…, 639… and +639…. */
export function normalizePhMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s()-]/g, '').replace(/^\+/, '');
  let national: string | null = null;
  if (/^09\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^9\d{9}$/.test(digits)) national = digits;
  else if (/^639\d{9}$/.test(digits)) national = digits.slice(2);
  return national ? `+63${national}` : null;
}

export function normalizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  return name.length >= 2 && name.length <= 120 ? name : null;
}

/** Only same-site paths are allowed as a post-sign-in destination. */
export function safeNext(raw: unknown, fallback = '/me'): string {
  if (typeof raw !== 'string') return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  return raw;
}
