// read-bill: reads an uploaded electricity bill with the Claude API (vision) and returns the
// values as strict JSON. Called by the web app with the user's session.
// Rules (prompt 07): editors only, at most 3 reads per lead per day (record_bill_read), images
// are never logged, fields under 0.8 confidence are confirmed by a person in the app.
// Secrets: ANTHROPIC_API_KEY (Supabase secrets). SUPABASE_URL and SUPABASE_ANON_KEY are provided.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { MODEL, parseReading, SYSTEM_PROMPT, TOOL } from './bill.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const MEDIA = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const auth = req.headers.get('authorization');
  if (!auth) return json(401, { error: 'signed_out' });
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return json(503, { error: 'not_configured' });

  let leadId: string, fileId: string;
  try {
    ({ leadId, fileId } = await req.json());
  } catch {
    return json(400, { error: 'bad_request' });
  }
  if (typeof leadId !== 'string' || typeof fileId !== 'string')
    return json(400, { error: 'bad_request' });

  // Everything below runs as the signed-in user, so row-level security applies.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });

  const { data: file } = await db
    .from('files')
    .select('id, path, mime, kind, lead_id')
    .eq('id', fileId)
    .eq('lead_id', leadId)
    .maybeSingle();
  if (!file || file.kind !== 'bill') return json(404, { error: 'not_found' });
  if (!MEDIA.has(file.mime)) return json(415, { error: 'unsupported_type' });

  const limit = await db.rpc('record_bill_read', { p_lead: leadId, p_file: fileId });
  if (limit.error) {
    const m = limit.error.message;
    if (m.includes('limit')) return json(429, { error: 'daily_limit' });
    if (m.includes('only owner')) return json(403, { error: 'forbidden' });
    return json(404, { error: 'not_found' });
  }

  const blob = await db.storage.from('company-files').download(file.path);
  if (blob.error || !blob.data) return json(404, { error: 'not_found' });
  const image = toBase64(new Uint8Array(await blob.data.arrayBuffer()));

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 600,
      system: SYSTEM_PROMPT,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL.name },
      messages: [
        {
          role: 'user',
          content: [
            file.mime === 'application/pdf'
              ? {
                  type: 'document',
                  source: { type: 'base64', media_type: 'application/pdf', data: image },
                }
              : { type: 'image', source: { type: 'base64', media_type: file.mime, data: image } },
            { type: 'text', text: 'Read this electricity bill.' },
          ],
        },
      ],
    }),
  });
  if (!res.ok) {
    // Status only: never log the request, which contains the image.
    console.error('read-bill: Claude API status', res.status);
    return json(502, { error: 'reader_failed' });
  }
  const out = await res.json();
  const tool = Array.isArray(out.content)
    ? out.content.find((c: { type: string }) => c.type === 'tool_use')
    : null;
  const reading = parseReading(tool?.input);
  if (!reading) return json(502, { error: 'reader_failed' });
  return json(200, { reading, readsLeftToday: limit.data });
});
