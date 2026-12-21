import { describe, expect, it } from 'vitest';
import {
  type Outgoing,
  renderEmail,
  resendProvider,
  sendBatch,
  smsProviderFor,
} from '@fn/_shared/notify';

const row = (over: Partial<Outgoing> = {}): Outgoing => ({
  id: 'n1',
  channel: 'email',
  to_address: 'a@b.test',
  subject: 'Quote received',
  body: 'Alpha <sent> prices.',
  link: '/w/alpha/parts/1',
  ...over,
});

describe('notifications', () => {
  it('renders a plain email with an absolute link and escapes text', () => {
    const m = renderEmail(row(), 'https://example.test/');
    expect(m.text).toContain('Open: https://example.test/w/alpha/parts/1');
    expect(m.html).toContain('Alpha &lt;sent&gt; prices.');
    expect(m.html).toContain('href="https://example.test/w/alpha/parts/1"');
  });

  it('sends through Resend and reports failures without throwing', async () => {
    const calls: { url: string; body: string }[] = [];
    const ok = resendProvider('key', 'VServe <no-reply@x.test>', async (url, init) => {
      calls.push({ url, body: String(init.body) });
      return new Response(JSON.stringify({ id: 're_1' }), { status: 200 });
    });
    expect(await ok.send('a@b.test', 's', '<p>h</p>', 't')).toEqual({
      ok: true,
      providerId: 're_1',
      error: null,
    });
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ to: ['a@b.test'], subject: 's' });
    const bad = resendProvider('key', 'f', async () => new Response('no', { status: 422 }));
    expect(await bad.send('a', 's', 'h', 't')).toEqual({
      ok: false,
      providerId: null,
      error: 'resend 422',
    });
  });

  it('sends only on channels that are set up, and records each result', async () => {
    const finished: [string, boolean][] = [];
    const claimed: string[][] = [];
    const out = await sendBatch({
      email: { send: async (to) => ({ ok: to !== 'bad@x.test', providerId: null, error: null }) },
      sms: null,
      siteUrl: 'https://x.test',
      claim: async (channels) => {
        claimed.push(channels);
        return [row(), row({ id: 'n2', to_address: 'bad@x.test' })];
      },
      finish: async (id, r) => {
        finished.push([id, r.ok]);
      },
    });
    expect(claimed).toEqual([['email']]);
    expect(out).toEqual({ sent: 1, failed: 1, channels: ['email'] });
    expect(finished).toEqual([
      ['n1', true],
      ['n2', false],
    ]);
  });

  it('does nothing until a provider is set up; no SMS provider is chosen yet', async () => {
    let claimed = false;
    const out = await sendBatch({
      email: null,
      sms: smsProviderFor(() => 'any'),
      siteUrl: 'https://x.test',
      claim: async () => {
        claimed = true;
        return [];
      },
      finish: async () => {},
    });
    expect(out.sent).toBe(0);
    expect(claimed).toBe(false);
  });
});
