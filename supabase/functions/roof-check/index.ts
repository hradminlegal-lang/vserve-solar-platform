// roof-check: what Google's Solar API knows about the roof under a pin (prompt 06).
// Called by the web app with the customer's session: at most 5 lookups a person a day, buildings
// cached for 29 days (Google's terms allow 30). Deploy with verify_jwt = false: the sign-in is checked
// here, and staff can run a coverage report with the x-cron-key from Vault.
// Secrets: GOOGLE_MAPS_SERVER_KEY (Geocoding and Solar APIs). Never logs a location or the key.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import {
  insightsUrl,
  parseInsights,
  type RoofBuilding,
  type RoofDeps,
  runRoofCheck,
} from '../_shared/roof.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function fetchJson(u: string): Promise<{ status: number; json: unknown }> {
  const res = await fetch(u, { signal: AbortSignal.timeout(15_000) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

/** Coverage report: is there roof data for each address? Nothing is stored. */
async function coverage(addresses: string[], key: string) {
  const out = [];
  for (const address of addresses.slice(0, 25)) {
    const q = new URLSearchParams({ address, region: 'ph', components: 'country:PH', key });
    const g = await fetchJson(`https://maps.googleapis.com/maps/api/geocode/json?${q}`);
    // deno-lint-ignore no-explicit-any
    const gj = g.json as any;
    const hit = gj?.results?.[0];
    if (!hit) {
      out.push({ address, geocode: gj?.status ?? g.status, error: gj?.error_message });
      continue;
    }
    const { lat, lng } = hit.geometry.location;
    const s = await fetchJson(insightsUrl(lat, lng, key));
    // deno-lint-ignore no-explicit-any
    const sj = s.json as any;
    const b = s.status === 200 ? parseInsights(sj, lat, lng) : null;
    out.push({
      address,
      precision: hit.geometry.location_type,
      status: s.status,
      error: s.status === 200 || s.status === 404 ? undefined : sj?.error?.message,
      quality: sj?.imageryQuality,
      imagery: sj?.imageryDate,
      atPin: Boolean(b),
      panels: b?.panels,
      watts: b?.panelWatts,
      dcPerKwp: b ? Math.round((b.dcKwhYear / (b.panels * b.panelWatts)) * 1000) : undefined,
    });
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const raw = await req.text();
  if (raw.length > 5000) return json(413, { error: 'too_large' });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const url = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('GOOGLE_MAPS_SERVER_KEY') ?? null;
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const cron = req.headers.get('x-cron-key');
  if (cron) {
    const { data: ok } = await service.rpc('notify_key_ok', { p_key: cron });
    if (ok !== true) return json(403, { error: 'forbidden' });
    if (!key) return json(503, { error: 'not_configured' });
    if (!Array.isArray(body.addresses)) return json(400, { error: 'bad_request' });
    return json(200, await coverage(body.addresses.map(String), key));
  }

  const auth = req.headers.get('authorization');
  if (!auth) return json(401, { error: 'signed_out' });
  const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const deps: RoofDeps = {
    async userId() {
      const { data } = await user.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
      return data.user?.id ?? null;
    },
    async begin() {
      const { data, error } = await user.rpc('begin_roof_lookup');
      if (!error) return Number(data);
      if (error.message.includes('site limit')) return 'site_limit';
      if (error.message.includes('daily limit')) return 'daily_limit';
      throw new Error(`begin_roof_lookup ${error.code}`);
    },
    async cacheGet(k) {
      const { data } = await service
        .from('roof_cache')
        .select('building')
        .eq('key', k)
        .gt('fetched_at', new Date(Date.now() - 29 * 86_400_000).toISOString())
        .maybeSingle();
      return (data?.building as RoofBuilding | undefined) ?? null;
    },
    async cachePut(k, b) {
      const { error } = await service.from('roof_cache').upsert({
        key: k,
        building_id: b.buildingId,
        building: b,
        fetched_at: new Date().toISOString(),
      });
      if (error) console.error('roof-check: cache write failed', error.code);
    },
    fetchJson,
    async lossesPct() {
      const { data } = await service
        .from('settings')
        .select('value')
        .eq('key', 'roof.losses_pct')
        .single();
      const v = Number(data?.value);
      if (!Number.isFinite(v)) throw new Error('roof.losses_pct is not set');
      return v;
    },
    async save(owner, lat, lng, b, kwp, annualKwh) {
      const { data, error } = await service
        .from('roof_checks')
        .insert({
          owner_id: owner,
          building_id: b.buildingId,
          location: `SRID=4326;POINT(${lng} ${lat})`,
          source: 'solar_api',
          imagery_quality: b.quality,
          imagery_date: b.imageryDate,
          segments: b.segments,
          max_panels: b.panels,
          est_kwp: kwp,
          est_annual_kwh: annualKwh,
        })
        .select('id')
        .single();
      if (error) throw new Error(`save ${error.code}`);
      return data.id as string;
    },
    key,
    log: (m) => console.log(`roof-check: ${m}`),
  };
  try {
    const r = await runRoofCheck(body, deps);
    return json(r.status, r.body);
  } catch (e) {
    console.error('roof-check: failed', e instanceof Error ? e.message : 'unknown');
    return json(500, { error: 'failed' });
  }
});
