// google-leads: Google Ads lead form webhook. The company pastes this function's URL and its
// webhook key into Google Ads; the key arrives in the body and picks the company.
// No JWT (Google does not send one): deploy with verify_jwt = false.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { type Deps, handleGoogle } from '../_shared/ad-leads.ts';
import { supabaseDeps } from '../_shared/ad-deps.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const raw = await req.text();
  if (raw.length > 100_000) return new Response('too large', { status: 413 });
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const deps: Deps = supabaseDeps(db);
  try {
    const r = await handleGoogle(raw, deps);
    return new Response(r.body, { status: r.status });
  } catch (e) {
    console.error('google-leads: failed', e instanceof Error ? e.message : 'unknown');
    return new Response('error', { status: 500 });
  }
});
