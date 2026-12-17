/** Where the widget may run: origin checks and the signed token the widget form carries. */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** "https://www.example.ph/contact" -> "https://www.example.ph"; null if not http(s). */
export function normalizeOrigin(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (!/^[a-z0-9.-]+$/.test(u.hostname)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** One origin per line or comma. Returns the clean list and the entries that were not valid. */
export function parseOrigins(text: string): { origins: string[]; bad: string[] } {
  const origins: string[] = [];
  const bad: string[] = [];
  for (const part of text.split(/[\n,]/)) {
    if (!part.trim()) continue;
    const o = normalizeOrigin(part);
    if (!o) bad.push(part.trim());
    else if (!origins.includes(o)) origins.push(o);
  }
  return { origins, bad };
}

/** The origin of the page that embeds the widget, from the Referer the browser sends. */
export function embedderOrigin(h: Headers): string | null {
  const ref = h.get('referer');
  if (!ref) return null;
  try {
    return new URL(ref).origin;
  } catch {
    return null;
  }
}

const sign = (secret: string, body: string) =>
  createHmac('sha256', `widget|${secret}`).update(body).digest('base64url');

/** A token saying "this form was shown on <origin> for <slug>", valid for 2 hours. */
export function widgetToken(
  slug: string,
  origin: string,
  secret: string,
  now = Date.now(),
): string {
  const exp = Math.floor(now / 1000) + 2 * 3600;
  const body = `${slug}|${origin}|${exp}`;
  return `${Buffer.from(body).toString('base64url')}.${sign(secret, body)}`;
}

export function readWidgetToken(
  token: string,
  slug: string,
  secret: string,
  now = Date.now(),
): { origin: string } | null {
  const [b64, mac] = token.split('.');
  if (!b64 || !mac) return null;
  const body = Buffer.from(b64, 'base64url').toString();
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [s, origin, exp] = body.split('|');
  if (s !== slug || !origin || !exp || Number(exp) * 1000 < now) return null;
  return { origin };
}
