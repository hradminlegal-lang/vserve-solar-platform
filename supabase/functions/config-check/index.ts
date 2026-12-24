// config-check: which secrets are set, by name only, never a value or its length. For setting up the
// live project. Needs the x-cron-key from Vault. Deploy with verify_jwt = false.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

Deno.serve(async (req) => {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const { data: ok } = await db.rpc('notify_key_ok', { p_key: req.headers.get('x-cron-key') });
  if (ok !== true) return new Response('forbidden', { status: 403 });
  const names = Object.entries(Deno.env.toObject())
    .filter(
      ([k, v]) =>
        v &&
        /GOOGLE|MAPS|NLR|NREL|ANTHROPIC|GEMINI|SUNNY|PAYMONGO|EMAIL|ODOO|SITE_URL|META/i.test(k),
    )
    .map(([k]) => k)
    .sort();
  return new Response(JSON.stringify({ names }), {
    headers: { 'content-type': 'application/json' },
  });
});
