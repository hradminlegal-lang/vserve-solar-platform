// reconcile-payments: every 15 minutes (pg_cron + pg_net, x-cron-key from Vault) asks PayMongo about
// checkout sessions still unpaid in our records, and records any payment the webhook missed.
// No JWT: deploy with verify_jwt = false. Needs PAYMONGO_SECRET_KEY. Each payment is counted once
// (record_charge_payment deduplicates by PayMongo payment id), so a late webhook does nothing.
// It then sends refunds that are waiting and checks the ones PayMongo is still working on.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { PAYMONGO_API, reconcile } from '../_shared/paymongo.ts';
import { refundApi, type RefundJob, sendRefunds } from '../_shared/refunds.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {
      auth: { persistSession: false },
    },
  );
  const { data: keyOk } = await db.rpc('notify_key_ok', { p_key: req.headers.get('x-cron-key') });
  if (keyOk !== true) return new Response('forbidden', { status: 403 });
  const key = Deno.env.get('PAYMONGO_SECRET_KEY');
  if (!key) return new Response('not configured', { status: 503 });
  try {
    const r = await reconcile({
      async unsettled() {
        const { data, error } = await db.rpc('unsettled_charges');
        if (error) throw new Error(`unsettled_charges ${error.code}`);
        return (data ?? []) as { id: string; session_id: string }[];
      },
      async fetchSession(id) {
        const res = await fetch(`${PAYMONGO_API}/v1/checkout_sessions/${encodeURIComponent(id)}`, {
          headers: { authorization: `Basic ${btoa(`${key}:`)}` },
        });
        if (!res.ok) {
          console.error('reconcile-payments: paymongo status', res.status);
          return null;
        }
        return await res.json();
      },
      async record(chargeId, paymentId, amount) {
        const { data, error } = await db.rpc('record_charge_payment', {
          p_event: `reconcile:${paymentId}`,
          p_charge: chargeId,
          p_amount: amount,
          p_payment: paymentId,
          p_source: 'reconcile',
        });
        if (error) throw new Error(`record_charge_payment ${error.code}`);
        return data as string;
      },
      log: (m) => console.log(m),
    });
    const rpc = async <T>(fn: string, args: Record<string, unknown> = {}) => {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Error(`${fn} ${error.code}`);
      return data as T;
    };
    const refunds = await sendRefunds({
      api: refundApi(key),
      claim: async () => (await rpc<RefundJob[] | null>('claim_refunds')) ?? [],
      inProgress: async () =>
        (await rpc<{ id: string; provider_refund_id: string }[] | null>('refunds_in_progress')) ??
        [],
      finish: (id, status, refundId, error, claimLink) =>
        rpc('finish_refund', {
          p_id: id,
          p_status: status,
          p_provider_id: refundId,
          p_error: error,
          p_claim_link: claimLink ?? null,
        }),
      log: (m) => console.log(m),
    });
    return new Response(JSON.stringify({ ...r, refunds }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  } catch (e) {
    console.error('reconcile-payments: failed', e instanceof Error ? e.message : 'unknown');
    return new Response('error', { status: 500 });
  }
});
