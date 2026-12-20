// simulate-energy: per-plane energy profiles for the design studio (prompt 11).
// Called by the web app with the user's session. PVWatts v8 first (needs NLR_API_KEY in Supabase
// secrets), PVGIS as fallback; results are cached in energy_cache by rounded inputs, so reopening
// a design makes no new API calls. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { type EnergyDeps, type EnergyProfile, runEnergy } from '../_shared/energy.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const auth = req.headers.get('authorization');
  if (!auth) return json(401, { error: 'signed_out' });
  const raw = await req.text();
  if (raw.length > 20_000) return json(413, { error: 'too_large' });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_request' });
  }

  const url = Deno.env.get('SUPABASE_URL')!;
  // The access check runs as the user, so roles and tenancy apply.
  const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  // The shared cache is written with the service role.
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const deps: EnergyDeps = {
    async site(designId) {
      const { data, error } = await user.rpc('design_energy_site', { p_design: designId });
      if (error) {
        if (error.message.includes('no location')) return 'no_location';
        if (error.message.includes('only owner')) return 'forbidden';
        return 'not_found';
      }
      const r = Array.isArray(data) ? data[0] : null;
      return r
        ? { lat: Number(r.lat), lng: Number(r.lng), lossesPct: Number(r.losses_pct) }
        : 'not_found';
    },
    async cacheGet(keys) {
      const { data } = await service.from('energy_cache').select('key, profile').in('key', keys);
      return new Map((data ?? []).map((r) => [r.key as string, r.profile as EnergyProfile]));
    },
    async cachePut(key, request, profile) {
      const { error } = await service.from('energy_cache').upsert({
        key,
        source: profile.source,
        request,
        profile,
        fetched_at: new Date().toISOString(),
      });
      if (error) console.error('simulate-energy: cache write failed', error.code);
    },
    async fetchJson(u) {
      const res = await fetch(u, { signal: AbortSignal.timeout(25_000) });
      const left = res.headers.get('x-ratelimit-remaining');
      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      return { status: res.status, json: parsed, remaining: left === null ? null : Number(left) };
    },
    nlrKey: Deno.env.get('NLR_API_KEY') ?? null,
    now: () => new Date().toISOString(),
    // Statuses and counts only; never the key or the URL (it carries the key).
    log: (m) => console.log(`simulate-energy: ${m}`),
  };

  try {
    const r = await runEnergy(body, deps);
    return json(r.status, r.body);
  } catch (e) {
    console.error('simulate-energy: failed', e instanceof Error ? e.message : 'unknown');
    return json(500, { error: 'failed' });
  }
});
