// meta-leads: Meta Lead Ads webhook (one URL for the whole Meta app). Checks the app signature,
// finds the company by Facebook Page, reads the lead from the Graph API with that Page's token.
// Secrets: META_APP_SECRET, META_VERIFY_TOKEN. Deploy with verify_jwt = false.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { handleMeta, metaVerify } from '../_shared/ad-leads.ts';
import { supabaseDeps } from '../_shared/ad-deps.ts';

Deno.serve(async (req) => {
  const secret = Deno.env.get('META_APP_SECRET');
  const verifyToken = Deno.env.get('META_VERIFY_TOKEN');
  if (!secret || !verifyToken) return new Response('not configured', { status: 503 });
  if (req.method === 'GET') {
    const r = metaVerify(new URL(req.url), verifyToken);
    return new Response(r.body, { status: r.status });
  }
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const raw = await req.text();
  if (raw.length > 200_000) return new Response('too large', { status: 413 });
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  try {
    const r = await handleMeta(
      raw,
      req.headers.get('x-hub-signature-256'),
      secret,
      supabaseDeps(db),
    );
    return new Response(r.body, { status: r.status });
  } catch (e) {
    console.error('meta-leads: failed', e instanceof Error ? e.message : 'unknown');
    return new Response('error', { status: 500 });
  }
});
