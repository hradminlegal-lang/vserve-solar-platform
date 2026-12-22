// odoo-sync: every 15 minutes (pg_cron + pg_net, x-cron-key from Vault) sends VServe's paid shop orders
// to Odoo as draft quotations and copies Odoo's free stock to VServe's listings. No JWT: deploy with
// verify_jwt = false. Needs ODOO_URL, ODOO_DB and ODOO_API_KEY (and ODOO_LOGIN for Odoo 18 or older).
// Logs counts only, never customer details.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { odooRpc, type OrderPayload, syncOdoo } from '../_shared/odoo.ts';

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
  const url = Deno.env.get('ODOO_URL');
  const name = Deno.env.get('ODOO_DB');
  const key = Deno.env.get('ODOO_API_KEY');
  if (!url || !name || !key) return new Response('not configured', { status: 503 });
  const rpc = async <T>(fn: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn} ${error.code}`);
    return data as T;
  };
  try {
    const out = await syncOdoo({
      rpc: odooRpc({ url, db: name, key, login: Deno.env.get('ODOO_LOGIN') }),
      claim: () =>
        rpc<{ id: string; kind: 'order' | 'cancel'; payload: OrderPayload }[]>('claim_odoo_jobs', {
          p_limit: 10,
        }),
      finish: (id, ok, odooId, error) =>
        rpc('finish_odoo_job', { p_id: id, p_ok: ok, p_odoo_id: odooId, p_error: error }),
      skus: () => rpc<string[]>('odoo_stock_skus'),
      applyStock: (stock) => rpc<number>('apply_odoo_stock', { p_stock: stock }),
      log: (m) => console.log(m),
    });
    console.log('odoo-sync', JSON.stringify(out));
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  } catch (e) {
    console.error('odoo-sync: failed', e instanceof Error ? e.message : 'unknown');
    return new Response('error', { status: 500 });
  }
});
