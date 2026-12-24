// sample-sign-in: opens a sample account from the private link (/sample/open/…), without a code.
// Deploy with verify_jwt = false: the link itself is the key, checked by sample_sign_in_email(), which knows
// only the three sample people. Answers with a one-use sign-in token; the website turns it into a session.
// No email is sent. Never logs the link or the token.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const body = (await req.json().catch(() => null)) as { key?: unknown; person?: unknown } | null;
  if (typeof body?.key !== 'string' || !/^[\w-]{43}$/.test(body.key))
    return json(404, { error: 'ended' });
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const { data: email, error } = await db.rpc('sample_sign_in_email', {
    p_token: body.key,
    p_person: String(body.person),
  });
  if (error) {
    console.error('sample-sign-in: lookup failed', error.code);
    return json(500, { error: 'failed' });
  }
  if (!email) return json(404, { error: 'ended' });
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error || !link.data.properties) {
    console.error('sample-sign-in: no sign-in token', link.error?.status);
    return json(500, { error: 'failed' });
  }
  return json(200, { token_hash: link.data.properties.hashed_token });
});
