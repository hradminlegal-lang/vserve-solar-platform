// create-checkout: starts PayMongo Hosted Checkout for one of the caller's bookings ({ bookingId }) or
// charges ({ chargeId }: shop order, parts purchase order, project milestone). Needs PAYMONGO_SECRET_KEY
// and SITE_URL (Supabase secrets). Nothing is marked paid by the redirect back; only the verified
// webhook (or the 15-minute reconciliation) records a payment.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { chargeCheckoutBody, checkoutBody, PAYMONGO_API } from '../_shared/paymongo.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const LABEL: Record<string, string> = {
  cleaning: 'Solar panel cleaning',
  inspection: 'Solar system inspection',
  diagnostics: 'Inverter diagnostics',
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const auth = req.headers.get('authorization');
  if (!auth) return json(401, { error: 'signed_out' });
  const key = Deno.env.get('PAYMONGO_SECRET_KEY');
  const site = Deno.env.get('SITE_URL');
  if (!key || !site) return json(503, { error: 'not_configured' });
  let bookingId: unknown;
  let chargeId: unknown;
  let returnPath: unknown;
  try {
    ({ bookingId, chargeId, returnPath } = await req.json());
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
  if (uuid(chargeId)) {
    // Return to a page on our own site only.
    const back =
      typeof returnPath === 'string' && /^\/[a-z0-9/_-]{1,200}$/i.test(returnPath)
        ? returnPath
        : '/me/orders';
    const { data: c } = await db
      .from('charges')
      .select('id, status, amount_centavos, description, expires_at')
      .eq('id', chargeId)
      .maybeSingle();
    if (!c) return json(404, { error: 'not_found' });
    if (c.status !== 'pending' || new Date(c.expires_at) < new Date())
      return json(409, { error: 'not_payable' });
    const res = await fetch(`${PAYMONGO_API}/v2/checkout_sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Basic ${btoa(`${key}:`)}` },
      body: JSON.stringify(
        chargeCheckoutBody({
          chargeId: c.id,
          description: c.description,
          amountCentavos: c.amount_centavos,
          successUrl: `${site}${back}?paid=1`,
          cancelUrl: `${site}${back}`,
        }),
      ),
    });
    if (!res.ok) {
      console.error('create-checkout: paymongo status', res.status);
      return json(502, { error: 'payment_provider' });
    }
    const out = await res.json();
    const sessionId = out?.data?.id;
    const url = out?.data?.attributes?.checkout_url;
    if (typeof sessionId !== 'string' || typeof url !== 'string')
      return json(502, { error: 'payment_provider' });
    const { error } = await db.rpc('set_charge_session', { p_charge: c.id, p_session: sessionId });
    if (error) return json(409, { error: 'not_payable' });
    return json(200, { url });
  }
  if (!uuid(bookingId)) return json(400, { error: 'bad_request' });
  const { data: b } = await db
    .from('service_bookings')
    .select('id, service, status, price_centavos, payment_due_at')
    .eq('id', bookingId)
    .maybeSingle();
  if (!b) return json(404, { error: 'not_found' });
  if (b.status !== 'pending_payment' || new Date(b.payment_due_at) < new Date())
    return json(409, { error: 'not_payable' });
  const res = await fetch(`${PAYMONGO_API}/v2/checkout_sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Basic ${btoa(`${key}:`)}` },
    body: JSON.stringify(
      checkoutBody({
        bookingId: b.id,
        description: LABEL[b.service] ?? 'Solar service',
        amountCentavos: b.price_centavos,
        successUrl: `${site}/me/bookings/${b.id}?paid=1`,
        cancelUrl: `${site}/me/bookings/${b.id}`,
      }),
    ),
  });
  if (!res.ok) {
    console.error('create-checkout: paymongo status', res.status);
    return json(502, { error: 'payment_provider' });
  }
  const out = await res.json();
  const sessionId = out?.data?.id;
  const url = out?.data?.attributes?.checkout_url;
  if (typeof sessionId !== 'string' || typeof url !== 'string')
    return json(502, { error: 'payment_provider' });
  await db.rpc('set_checkout_session', { p_booking: b.id, p_session: sessionId });
  return json(200, { url });
});
