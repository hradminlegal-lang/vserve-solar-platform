// Sending queued notifications (public.notifications). Shared by the send-notifications Edge
// Function and the web app's tests. No imports.
//
// Email: Resend (docs/integrations.md), switched on by the EMAIL_API_KEY and EMAIL_FROM secrets.
// SMS: built for later. Rows are queued only when the notify.sms.enabled setting is on, and are
// sent only once an SmsProvider is added to smsProviderFor() and its secrets are set.

export interface Outgoing {
  id: string;
  channel: 'email' | 'sms';
  to_address: string;
  subject: string;
  body: string;
  link: string | null;
}

export interface SendResult {
  ok: boolean;
  providerId: string | null;
  error: string | null;
}

export interface EmailProvider {
  send(to: string, subject: string, html: string, text: string): Promise<SendResult>;
}
export interface SmsProvider {
  send(toE164: string, text: string): Promise<SendResult>;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const RESEND_API = 'https://api.resend.com/emails';

export function resendProvider(
  apiKey: string,
  from: string,
  fetchImpl: Fetch = fetch,
): EmailProvider {
  return {
    async send(to, subject, html, text) {
      try {
        const res = await fetchImpl(RESEND_API, {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject, html, text }),
        });
        if (!res.ok) return { ok: false, providerId: null, error: `resend ${res.status}` };
        const out = (await res.json().catch(() => ({}))) as { id?: unknown };
        return { ok: true, providerId: typeof out.id === 'string' ? out.id : null, error: null };
      } catch {
        return { ok: false, providerId: null, error: 'network' };
      }
    },
  };
}

/**
 * The SMS provider named by SMS_PROVIDER. None is chosen yet (needs a registered Philippine sender
 * name), so this returns null and SMS rows wait in the queue. To add one: write an adapter that
 * implements SmsProvider here, return it for its name, and set its secrets.
 */
export function smsProviderFor(env: (k: string) => string | undefined): SmsProvider | null {
  const name = env('SMS_PROVIDER');
  if (!name) return null;
  return null;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain email: the message, one button to open the page, and why they got it. */
export function renderEmail(n: Pick<Outgoing, 'subject' | 'body' | 'link'>, siteUrl: string) {
  const url = n.link ? `${siteUrl.replace(/\/$/, '')}${n.link}` : null;
  const text = `${n.body}\n\n${url ? `Open: ${url}\n\n` : ''}You get this email because you work with a company on VServe Solar.`;
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1d2433;line-height:1.5;max-width:560px;margin:0 auto;padding:16px">
<p style="font-size:16px;margin:0 0 16px">${esc(n.body)}</p>
${url ? `<p><a href="${esc(url)}" style="display:inline-block;background:#f5b400;color:#1d2433;font-weight:bold;padding:12px 18px;border-radius:10px;text-decoration:none">Open in VServe Solar</a></p>` : ''}
<p style="font-size:12px;color:#5b6474;margin-top:24px">You get this email because you work with a company on VServe Solar.</p>
</body></html>`;
  return { subject: n.subject, html, text };
}

export interface BatchDeps {
  email: EmailProvider | null;
  sms: SmsProvider | null;
  siteUrl: string;
  claim(channels: ('email' | 'sms')[], limit: number): Promise<Outgoing[]>;
  finish(id: string, r: SendResult): Promise<void>;
}

/** Sends one batch on the channels that are set up. Returns counts for the log (no addresses). */
export async function sendBatch(d: BatchDeps, limit = 50) {
  const channels = [...(d.email ? (['email'] as const) : []), ...(d.sms ? (['sms'] as const) : [])];
  if (channels.length === 0) return { sent: 0, failed: 0, channels: [] as string[] };
  const rows = await d.claim(channels, limit);
  let sent = 0;
  let failed = 0;
  for (const n of rows) {
    let r: SendResult;
    if (n.channel === 'email' && d.email) {
      const m = renderEmail(n, d.siteUrl);
      r = await d.email.send(n.to_address, m.subject, m.html, m.text);
    } else if (n.channel === 'sms' && d.sms) {
      r = await d.sms.send(n.to_address, n.body);
    } else {
      r = { ok: false, providerId: null, error: 'channel not set up' };
    }
    await d.finish(n.id, r);
    if (r.ok) sent++;
    else failed++;
  }
  return { sent, failed, channels };
}
