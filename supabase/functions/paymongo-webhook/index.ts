// paymongo-webhook: PayMongo calls this when a checkout session is paid. No JWT (PayMongo does not
// send one): deploy with verify_jwt = false. The Paymongo-Signature header is checked with the
// webhook secret (PAYMONGO_WEBHOOK_SECRET); record_payment (bookings) and record_charge_payment (shop
// orders, purchase orders, milestones) store the event and payment ids and ignore repeats.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { handleWebhook } from '../_shared/paymongo.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const raw = await req.text();
  if (raw.length > 500_000) return new Response('too large', { status: 413 });
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {
      auth: { persistSession: false },
    },
  );
  try {
    const r = await handleWebhook(raw, req.headers.get('paymongo-signature'), {
      secret: Deno.env.get('PAYMONGO_WEBHOOK_SECRET') ?? null,
      async record(e) {
        if (e.chargeId) {
          const { data, error } = await db.rpc('record_charge_payment', {
            p_event: e.eventId,
            p_charge: e.chargeId,
            p_amount: e.amountCentavos,
            p_payment: e.paymentId,
            p_source: 'webhook',
          });
          if (error) throw new Error(`record_charge_payment ${error.code}`);
          return data;
        }
        const { data, error } = await db.rpc('record_payment', {
          p_event: e.eventId,
          p_booking: e.bookingId,
          p_amount: e.amountCentavos,
          p_payment: e.paymentId,
        });
        if (error) throw new Error(`record_payment ${error.code}`);
        return data;
      },
      // Event ids and outcomes only; never card or customer details.
      log: (m) => console.log(m),
    });
    return new Response(r.body, { status: r.status });
  } catch (e) {
    console.error('paymongo-webhook: failed', e instanceof Error ? e.message : 'unknown');
    // 500 makes PayMongo retry later.
    return new Response('error', { status: 500 });
  }
});
