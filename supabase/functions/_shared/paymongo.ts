// PayMongo (docs.paymongo.com): Hosted Checkout v2 and the paid webhook. Shared by the
// create-checkout and paymongo-webhook Edge Functions and the web app's tests. No imports.
//
// Payments are confirmed only by a verified webhook (CLAUDE.md rule 5): signature checked,
// event id stored, duplicates ignored. Never by the redirect back from the checkout page.

const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Header "t=<timestamp>,te=<test signature>,li=<live signature>"; HMAC-SHA256 of "t.<raw body>". */
export async function verifySignature(
  header: string | null,
  rawBody: string,
  secret: string,
  livemode: boolean,
): Promise<boolean> {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = parts.t;
  const sig = livemode ? parts.li : parts.te;
  if (!t || !sig) return false;
  return safeEqual(await hmacHex(secret, `${t}.${rawBody}`), sig);
}

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});

export interface PaidEvent {
  eventId: string;
  livemode: boolean;
  sessionId: string;
  /** A technician booking (prompt 13 marketplace); empty for charges. */
  bookingId: string;
  /** A charge: shop order, parts purchase order or project milestone (prompt 17); empty for bookings. */
  chargeId: string;
  paymentId: string;
  amountCentavos: number;
}

/** The fields we use from checkout_session.payment.paid; null for anything else. */
export function parsePaidEvent(
  body: unknown,
): { type: string; livemode: boolean; paid: PaidEvent | null } | null {
  const data = obj(obj(body).data);
  const attrs = obj(data.attributes);
  if (typeof data.id !== 'string' || typeof attrs.type !== 'string') return null;
  const livemode = attrs.livemode === true;
  if (attrs.type !== 'checkout_session.payment.paid')
    return { type: attrs.type, livemode, paid: null };
  const session = obj(attrs.data);
  const sa = obj(session.attributes);
  const meta = obj(sa.metadata);
  const chargeId = typeof meta.charge_id === 'string' ? meta.charge_id : '';
  const bookingId = chargeId
    ? ''
    : typeof meta.booking_id === 'string'
      ? meta.booking_id
      : typeof sa.reference_number === 'string'
        ? sa.reference_number
        : '';
  const payments = Array.isArray(sa.payments) ? sa.payments.map(obj) : [];
  const paid = payments.find((p) => obj(p.attributes).status === 'paid');
  if (!paid || typeof session.id !== 'string' || (!bookingId && !chargeId))
    return { type: attrs.type, livemode, paid: null };
  const amount = Number(obj(paid.attributes).amount);
  return {
    type: attrs.type,
    livemode,
    paid: {
      eventId: data.id,
      livemode,
      sessionId: session.id,
      bookingId,
      chargeId,
      paymentId: String(paid.id ?? ''),
      amountCentavos: Number.isInteger(amount) ? amount : 0,
    },
  };
}

export const PAYMONGO_API = 'https://api.paymongo.com';

/** Hosted Checkout v2 session for one booking. Amount in centavos, as PayMongo expects. */
export function checkoutBody(i: {
  bookingId: string;
  description: string;
  amountCentavos: number;
  successUrl: string;
  cancelUrl: string;
}) {
  return {
    data: {
      attributes: {
        line_items: [
          { name: i.description, amount: i.amountCentavos, currency: 'PHP', quantity: 1 },
        ],
        payment_method_types: ['qrph', 'gcash', 'paymaya', 'card'],
        success_url: i.successUrl,
        cancel_url: i.cancelUrl,
        reference_number: i.bookingId,
        send_email_receipt: true,
        metadata: { booking_id: i.bookingId },
      },
    },
  };
}

/** Hosted Checkout v2 session for one charge (shop order, purchase order or project milestone). */
export function chargeCheckoutBody(i: {
  chargeId: string;
  description: string;
  amountCentavos: number;
  successUrl: string;
  cancelUrl: string;
}) {
  return {
    data: {
      attributes: {
        line_items: [
          { name: i.description, amount: i.amountCentavos, currency: 'PHP', quantity: 1 },
        ],
        payment_method_types: ['qrph', 'gcash', 'paymaya', 'card'],
        success_url: i.successUrl,
        cancel_url: i.cancelUrl,
        reference_number: i.chargeId,
        send_email_receipt: true,
        metadata: { charge_id: i.chargeId },
      },
    },
  };
}

/**
 * Reconciliation: the paid payment in a checkout session fetched from PayMongo
 * (GET /v1/checkout_sessions/{id}), or null while it is unpaid.
 */
export function paidFromSession(
  body: unknown,
): { paymentId: string; amountCentavos: number } | null {
  const sa = obj(obj(obj(body).data).attributes);
  const payments = Array.isArray(sa.payments) ? sa.payments.map(obj) : [];
  const paid = payments.find((p) => obj(p.attributes).status === 'paid');
  if (!paid || typeof paid.id !== 'string') return null;
  const amount = Number(obj(paid.attributes).amount);
  return Number.isInteger(amount) && amount > 0
    ? { paymentId: paid.id, amountCentavos: amount }
    : null;
}

export interface ReconcileDeps {
  /** Charges with a session that are still pending after 15 minutes, or expired in the last day. */
  unsettled(): Promise<{ id: string; session_id: string }[]>;
  /** GET /v1/checkout_sessions/{id}; null when PayMongo did not answer. */
  fetchSession(sessionId: string): Promise<unknown | null>;
  record(chargeId: string, paymentId: string, amountCentavos: number): Promise<string>;
  log(msg: string): void;
}

/** Finds payments the webhook missed and records them (deduplicated by payment id in the database). */
export async function reconcile(d: ReconcileDeps): Promise<{ checked: number; recorded: number }> {
  let checked = 0;
  let recorded = 0;
  for (const c of await d.unsettled()) {
    checked++;
    const body = await d.fetchSession(c.session_id);
    const paid = body ? paidFromSession(body) : null;
    if (!paid) continue;
    const r = await d.record(c.id, paid.paymentId, paid.amountCentavos);
    if (r === 'recorded') recorded++;
    d.log(`reconcile-payments: ${r}`);
  }
  return { checked, recorded };
}

export interface WebhookDeps {
  secret: string | null;
  /** Calls record_payment or record_charge_payment; returns what the database did. */
  record(
    e: PaidEvent,
  ): Promise<
    | 'recorded'
    | 'duplicate'
    | 'refund_due'
    | 'unknown_booking'
    | 'unknown_charge'
    | 'amount_mismatch'
  >;
  log(msg: string): void;
}

/** Verifies and records one webhook delivery. 2xx tells PayMongo to stop retrying. */
export async function handleWebhook(
  raw: string,
  signature: string | null,
  d: WebhookDeps,
): Promise<{ status: number; body: string }> {
  if (!d.secret) return { status: 503, body: 'not configured' };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: 'bad json' };
  }
  const ev = parsePaidEvent(body);
  if (!ev) return { status: 400, body: 'not an event' };
  if (!(await verifySignature(signature, raw, d.secret, ev.livemode))) {
    d.log('paymongo-webhook: bad signature');
    return { status: 401, body: 'bad signature' };
  }
  if (!ev.paid) return { status: 200, body: 'ignored' };
  const r = await d.record(ev.paid);
  d.log(`paymongo-webhook: ${r}`);
  return { status: 200, body: r };
}
