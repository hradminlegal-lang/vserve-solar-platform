/**
 * Lead capture from Meta Lead Ads and Google Ads lead forms: payload parsing, field mapping,
 * signature checks and the webhook handlers. Pure (WebCrypto only), shared by the Edge Functions
 * and unit-tested from the web app.
 */

export const TARGETS = [
  'full_name',
  'phone',
  'email',
  'city',
  'monthly_bill',
  'note',
  'ignore',
] as const;
export type Target = (typeof TARGETS)[number];
export type FieldMap = Record<string, Target>;

/** Standard field names each platform uses, mapped by default. Custom questions go to the note. */
export const DEFAULT_MAPS: Record<'meta' | 'google', FieldMap> = {
  meta: {
    full_name: 'full_name',
    first_name: 'full_name',
    last_name: 'full_name',
    phone_number: 'phone',
    email: 'email',
    city: 'city',
  },
  google: {
    FULL_NAME: 'full_name',
    FIRST_NAME: 'full_name',
    LAST_NAME: 'full_name',
    PHONE_NUMBER: 'phone',
    EMAIL: 'email',
    CITY: 'city',
  },
};

export interface MappedLead {
  full_name: string | null;
  phone_e164: string | null;
  email: string | null;
  city: string | null;
  monthly_bill_centavos: number | null;
  note: string | null;
  ad_ref: string | null;
  is_test: boolean;
}

/** Philippine mobile numbers to +63; other international numbers kept if they look valid. */
export function toE164(raw: string): string | null {
  const d = raw.replace(/[^\d+]/g, '');
  if (/^09\d{9}$/.test(d)) return `+63${d.slice(1)}`;
  if (/^9\d{9}$/.test(d)) return `+63${d}`;
  if (/^639\d{9}$/.test(d)) return `+${d}`;
  if (/^\+639\d{9}$/.test(d)) return d;
  if (/^\+[1-9]\d{7,14}$/.test(d)) return d;
  return null;
}

const pesos = (raw: string): number | null => {
  const m = raw.replace(/[,₱\s]|php/gi, '').match(/^\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) && n <= 10_000_000 ? Math.round(n * 100) : null;
};

/** Applies the company's field map (falling back to the platform defaults). */
export function mapFields(
  provider: 'meta' | 'google',
  fields: Record<string, string>,
  map: FieldMap,
  extra: { adRef: string | null; isTest: boolean },
): MappedLead {
  const m = { ...DEFAULT_MAPS[provider], ...map };
  const names: string[] = [];
  const notes: string[] = [];
  const out: MappedLead = {
    full_name: null,
    phone_e164: null,
    email: null,
    city: null,
    monthly_bill_centavos: null,
    note: null,
    ad_ref: extra.adRef,
    is_test: extra.isTest,
  };
  for (const [key, rawValue] of Object.entries(fields)) {
    const value = rawValue.trim().slice(0, 500);
    if (!value) continue;
    const target = m[key] ?? 'note';
    switch (target) {
      case 'full_name':
        names.push(value);
        break;
      case 'phone':
        out.phone_e164 ??= toE164(value);
        if (!toE164(value)) notes.push(`${key}: ${value}`);
        break;
      case 'email':
        out.email ??= /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value.toLowerCase() : null;
        break;
      case 'city':
        out.city ??= value.slice(0, 80);
        break;
      case 'monthly_bill':
        out.monthly_bill_centavos ??= pesos(value);
        notes.push(`${key}: ${value}`);
        break;
      case 'note':
        notes.push(`${key.replace(/_/g, ' ')}: ${value}`);
        break;
      case 'ignore':
        break;
    }
  }
  out.full_name = names.join(' ').slice(0, 120) || null;
  out.note = notes.length ? `From the ad form:\n${notes.join('\n')}`.slice(0, 2000) : null;
  return out;
}

// ---------------------------------------------------------------- Google Ads lead form webhook
export interface GooglePayload {
  leadId: string;
  key: string;
  fields: Record<string, string>;
  adRef: string | null;
  isTest: boolean;
}

export function readGoogle(body: unknown): GooglePayload | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (
    typeof b.lead_id !== 'string' ||
    typeof b.google_key !== 'string' ||
    !Array.isArray(b.user_column_data)
  )
    return null;
  const fields: Record<string, string> = {};
  for (const c of b.user_column_data as Record<string, unknown>[]) {
    const id =
      typeof c?.column_id === 'string'
        ? c.column_id
        : typeof c?.column_name === 'string'
          ? c.column_name
          : null;
    if (id && typeof c.string_value === 'string') fields[id] = c.string_value;
  }
  const ref = b.creative_id ?? b.adgroup_id ?? b.campaign_id;
  return {
    leadId: b.lead_id,
    key: b.google_key,
    fields,
    adRef: ref === undefined || ref === null ? null : String(ref),
    isTest: b.is_test === true,
  };
}

// ---------------------------------------------------------------- Meta Lead Ads webhook
export interface MetaChange {
  leadgenId: string;
  pageId: string;
  adId: string | null;
}

export function readMeta(body: unknown): MetaChange[] {
  const b = body as {
    object?: string;
    entry?: { id?: string; changes?: { field?: string; value?: Record<string, unknown> }[] }[];
  };
  if (!b || b.object !== 'page' || !Array.isArray(b.entry)) return [];
  const out: MetaChange[] = [];
  for (const e of b.entry) {
    for (const c of e.changes ?? []) {
      const v = c.value ?? {};
      if (c.field !== 'leadgen' || typeof v.leadgen_id !== 'string') continue;
      out.push({
        leadgenId: v.leadgen_id,
        pageId: String(v.page_id ?? e.id ?? ''),
        adId: v.ad_id ? String(v.ad_id) : null,
      });
    }
  }
  return out;
}

/** field_data from the Graph API lead: [{name, values: [...]}] -> {name: "v1, v2"}. */
export function metaFields(lead: unknown): Record<string, string> {
  const f = (lead as { field_data?: { name?: unknown; values?: unknown }[] })?.field_data;
  const out: Record<string, string> = {};
  for (const x of Array.isArray(f) ? f : []) {
    if (typeof x?.name === 'string' && Array.isArray(x.values))
      out[x.name] = x.values.filter((v) => typeof v === 'string').join(', ');
  }
  return out;
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Checks X-Hub-Signature-256 ("sha256=<hex>") against the raw body with the app secret. */
export async function metaSignatureOk(
  rawBody: string,
  header: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const given = header.slice(7);
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- handlers
export interface Connection {
  id: string;
  fieldMap: FieldMap;
  pageToken: string | null;
}
export interface Deps {
  find(provider: 'meta' | 'google', key: string): Promise<Connection | null>;
  ingest(
    connectionId: string,
    externalId: string,
    lead: MappedLead,
  ): Promise<'created' | 'duplicate'>;
  fetchMetaLead?(leadgenId: string, pageToken: string): Promise<unknown>;
  log?(msg: string): void;
}
export interface Reply {
  status: number;
  body: string;
}

export async function handleGoogle(rawBody: string, deps: Deps): Promise<Reply> {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: 'bad json' };
  }
  const p = readGoogle(body);
  if (!p) return { status: 400, body: 'bad payload' };
  const conn = await deps.find('google', p.key);
  if (!conn) return { status: 403, body: 'unknown key' };
  const res = await deps.ingest(
    conn.id,
    p.leadId,
    mapFields('google', p.fields, conn.fieldMap, { adRef: p.adRef, isTest: p.isTest }),
  );
  return { status: 200, body: res };
}

export function metaVerify(url: URL, verifyToken: string): Reply {
  const ok =
    url.searchParams.get('hub.mode') === 'subscribe' &&
    url.searchParams.get('hub.verify_token') === verifyToken;
  return ok
    ? { status: 200, body: url.searchParams.get('hub.challenge') ?? '' }
    : { status: 403, body: 'forbidden' };
}

export async function handleMeta(
  rawBody: string,
  signature: string | null,
  appSecret: string,
  deps: Deps,
): Promise<Reply> {
  if (!(await metaSignatureOk(rawBody, signature, appSecret)))
    return { status: 401, body: 'bad signature' };
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: 'bad json' };
  }
  const results: string[] = [];
  for (const ch of readMeta(body)) {
    const conn = await deps.find('meta', ch.pageId);
    if (!conn || !conn.pageToken || !deps.fetchMetaLead) {
      deps.log?.(`meta-leads: no connection or token for page ${ch.pageId}`);
      results.push('skipped');
      continue;
    }
    const lead = await deps.fetchMetaLead(ch.leadgenId, conn.pageToken);
    results.push(
      await deps.ingest(
        conn.id,
        ch.leadgenId,
        mapFields('meta', metaFields(lead), conn.fieldMap, { adRef: ch.adId, isTest: false }),
      ),
    );
  }
  // Meta retries on anything but 200, so problems with one lead are logged, not returned.
  return { status: 200, body: results.join(',') || 'nothing' };
}
