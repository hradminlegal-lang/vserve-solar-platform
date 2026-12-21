// send-notifications: sends queued emails (and SMS once a provider is set up). Called every minute
// by pg_cron with a key kept in Supabase Vault; deploy with verify_jwt = false. Needs EMAIL_API_KEY,
// EMAIL_FROM and SITE_URL secrets. Logs counts only, never addresses or message text.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { type Outgoing, resendProvider, sendBatch, smsProviderFor } from '../_shared/notify.ts';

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

  const apiKey = Deno.env.get('EMAIL_API_KEY');
  const from = Deno.env.get('EMAIL_FROM');
  const site = Deno.env.get('SITE_URL');
  if (!site) return new Response('not configured', { status: 503 });
  const out = await sendBatch({
    email: apiKey && from ? resendProvider(apiKey, from) : null,
    sms: smsProviderFor((k) => Deno.env.get(k)),
    siteUrl: site,
    async claim(channels, limit) {
      const { data, error } = await db.rpc('claim_notifications', {
        p_channels: channels,
        p_limit: limit,
      });
      if (error) throw new Error(`claim ${error.code}`);
      return (data ?? []) as Outgoing[];
    },
    async finish(id, r) {
      await db.rpc('finish_notification', {
        p_id: id,
        p_ok: r.ok,
        p_provider_id: r.providerId,
        p_error: r.error,
      });
    },
  });
  console.log('send-notifications', JSON.stringify(out));
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
