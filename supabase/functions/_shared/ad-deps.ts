// Supabase-backed dependencies for the ad lead Edge Functions (service role).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2';
import type { Deps, FieldMap } from './ad-leads.ts';

const GRAPH = 'https://graph.facebook.com/v21.0';

export function supabaseDeps(db: SupabaseClient): Deps {
  return {
    async find(provider, key) {
      const { data } = await db.rpc('ad_connection_for', { p_provider: provider, p_key: key });
      const r = Array.isArray(data) ? data[0] : null;
      return r
        ? {
            id: r.id as string,
            fieldMap: (r.field_map ?? {}) as FieldMap,
            pageToken: (r.page_token as string | null) ?? null,
          }
        : null;
    },
    async ingest(connectionId, externalId, lead) {
      const { data, error } = await db.rpc('ingest_ad_lead', {
        p_connection: connectionId,
        p_external_id: externalId,
        p_lead: lead,
      });
      if (error) throw new Error(`ingest failed: ${error.code}`);
      return data === 'duplicate' ? 'duplicate' : 'created';
    },
    async fetchMetaLead(leadgenId, pageToken) {
      const res = await fetch(
        `${GRAPH}/${encodeURIComponent(leadgenId)}?access_token=${encodeURIComponent(pageToken)}`,
      );
      if (!res.ok) throw new Error(`graph status ${res.status}`);
      return res.json();
    },
    // Ids and statuses only; never names, numbers or tokens.
    log: (msg) => console.log(msg),
  };
}
