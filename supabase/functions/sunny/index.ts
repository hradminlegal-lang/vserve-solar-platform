// sunny: the helper on VServe Solar, with the Gemini API.
// Deploy with verify_jwt = false: visitors may ask before they sign in. Limits come from sunny_use().
// Secrets: GEMINI_API_KEY switches the chat on. SUNNY_PHOTOS=on also reads bills and certificates: only
// with a PAID key, because Google may keep and read what is sent with a free one. GEMINI_MODEL is optional.
// Never logs or stores a message, a photo or an answer.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import {
  chatBody,
  DEFAULT_MODEL,
  type Facts,
  MAX_PHOTO,
  olderFormat,
  photoBody,
  readBill,
  readCertificate,
  readReply,
  readTurns,
} from './sunny.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

async function gemini(key: string, body: Record<string, unknown>): Promise<unknown> {
  const model = Deno.env.get('GEMINI_MODEL') || DEFAULT_MODEL;
  const call = (b: unknown) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(b),
      signal: AbortSignal.timeout(25_000),
    });
  let res = await call(body);
  if (res.status === 400) {
    await res.body?.cancel();
    res = await call(olderFormat(body));
  }
  if (!res.ok) {
    // Status only: the request holds what the person wrote.
    console.error('sunny: Gemini status', res.status);
    await res.body?.cancel();
    throw new Error(res.status === 429 ? 'busy' : 'failed');
  }
  return await res.json();
}

/** Today's numbers from our own tables, so Sunny never quotes an old rate. */
async function facts(): Promise<Facts> {
  const day = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
  const [{ data: s }, { data: l }] = await Promise.all([
    db
      .from('settings')
      .select('key, value')
      .in('key', ['calc.ratePhpPerKwh', 'calc.priceLowPerKwp', 'calc.priceHighPerKwp']),
    db
      .from('lender_products')
      .select('lender, product_name, annual_rate_pct, term_years_options, max_loan_centavos')
      .eq('active', true)
      .gte('checked_on', day)
      .limit(10),
  ]);
  const n = (k: string) => {
    const v = Number(s?.find((r) => r.key === k)?.value);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  return {
    ratePhpPerKwh: n('calc.ratePhpPerKwh'),
    priceLowPerKwp: n('calc.priceLowPerKwp'),
    priceHighPerKwp: n('calc.priceHighPerKwp'),
    loans: (l ?? []).map(
      (r) =>
        `${r.lender} ${r.product_name}: up to ₱${(Number(r.max_loan_centavos) / 100).toLocaleString('en-PH')}, ${r.annual_rate_pct}% a year, ${(r.term_years_options ?? []).join(' or ')} years.`,
    ),
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const raw = await req.text();
  if (raw.length > MAX_PHOTO + 2000) return json(413, { error: 'too_large' });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const key = Deno.env.get('GEMINI_API_KEY') || null;
  const photos = Boolean(key) && Deno.env.get('SUNNY_PHOTOS') === 'on';
  if (b.do === 'status') return json(200, { chat: Boolean(key), photos });
  if (!key) return json(503, { error: 'not_configured' });
  if (typeof b.conn !== 'string' || !/^[0-9a-f]{64}$/.test(b.conn))
    return json(400, { error: 'bad_request' });

  const count = async (kind: 'chat' | 'photo') => {
    const { data, error } = await db.rpc('sunny_use', { p_kind: kind, p_conn: b.conn });
    if (!error) return Number(data);
    if (error.message.includes('daily limit')) throw new Error('daily_limit');
    if (error.message.includes('site limit')) throw new Error('site_limit');
    throw new Error('failed');
  };
  try {
    if (b.do === 'chat') {
      const turns = readTurns(b.turns);
      if (!turns) return json(400, { error: 'bad_request' });
      const left = await count('chat');
      const reply = readReply(await gemini(key, chatBody(turns, await facts())));
      return reply ? json(200, { reply, left }) : json(502, { error: 'failed' });
    }
    if (b.do === 'photo') {
      if (!photos) return json(503, { error: 'not_configured' });
      const kind = b.kind === 'bill' || b.kind === 'certificate' ? b.kind : null;
      const mime = b.mime === 'image/jpeg' || b.mime === 'image/png' ? b.mime : null;
      if (!kind || !mime || typeof b.data !== 'string' || !/^[A-Za-z0-9+/=]{100,}$/.test(b.data))
        return json(400, { error: 'bad_request' });
      const left = await count('photo');
      const out = await gemini(key, photoBody(kind, mime, b.data));
      const values = kind === 'bill' ? readBill(out) : readCertificate(out);
      return values ? json(200, { values, left }) : json(502, { error: 'failed' });
    }
    return json(400, { error: 'bad_request' });
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    if (m === 'daily_limit' || m === 'site_limit' || m === 'busy') return json(429, { error: m });
    return json(502, { error: 'failed' });
  }
});
