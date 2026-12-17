import { describe, expect, it } from 'vitest';
import {
  type Connection,
  type Deps,
  handleGoogle,
  handleMeta,
  mapFields,
  type MappedLead,
  metaVerify,
  readGoogle,
  toE164,
} from '@fn/_shared/ad-leads';
import { normalizePhMobile } from '../auth/validation';

/** A fake store that behaves like ingest_ad_lead: one lead per provider id. */
function fakeDeps(conns: Record<string, Connection>) {
  const leads: { connectionId: string; externalId: string; lead: MappedLead }[] = [];
  const seen = new Set<string>();
  const deps: Deps = {
    async find(provider, key) {
      return conns[`${provider}:${key}`] ?? null;
    },
    async ingest(connectionId, externalId, lead) {
      if (seen.has(externalId)) return 'duplicate';
      seen.add(externalId);
      leads.push({ connectionId, externalId, lead });
      return 'created';
    },
    async fetchMetaLead(leadgenId) {
      return {
        id: leadgenId,
        field_data: [
          { name: 'full_name', values: ['Rosa Santos'] },
          { name: 'phone_number', values: ['+63 917 555 1234'] },
          { name: 'magkano_ang_bill_mo', values: ['₱6,500'] },
        ],
      };
    },
  };
  return { deps, leads };
}

const googleBody = (leadId: string, key = 'secret-key') =>
  JSON.stringify({
    lead_id: leadId,
    google_key: key,
    campaign_id: 123,
    creative_id: 456,
    is_test: false,
    user_column_data: [
      { column_id: 'FULL_NAME', string_value: 'Ana Reyes' },
      { column_id: 'PHONE_NUMBER', string_value: '09175551234' },
      { column_id: 'EMAIL', string_value: 'Ana@Example.ph' },
      { column_name: 'Roof type', string_value: 'Metal' },
    ],
  });

describe('Google Ads lead webhook', () => {
  it('duplicate deliveries create one lead', async () => {
    const { deps, leads } = fakeDeps({
      'google:secret-key': { id: 'c1', fieldMap: {}, pageToken: null },
    });
    expect(await handleGoogle(googleBody('L-1'), deps)).toEqual({ status: 200, body: 'created' });
    expect(await handleGoogle(googleBody('L-1'), deps)).toEqual({ status: 200, body: 'duplicate' });
    expect(leads).toHaveLength(1);
    expect(leads[0]!.lead).toMatchObject({
      full_name: 'Ana Reyes',
      phone_e164: '+639175551234',
      email: 'ana@example.ph',
      ad_ref: '456',
    });
    expect(leads[0]!.lead.note).toContain('Roof type: Metal');
  });
  it('refuses unknown keys and bad payloads', async () => {
    const { deps, leads } = fakeDeps({});
    expect((await handleGoogle(googleBody('L-2', 'wrong'), deps)).status).toBe(403);
    expect((await handleGoogle('{nope', deps)).status).toBe(400);
    expect((await handleGoogle('{"lead_id": "x"}', deps)).status).toBe(400);
    expect(leads).toHaveLength(0);
  });
  it('reads test leads', () => {
    expect(readGoogle({ ...JSON.parse(googleBody('t')), is_test: true })!.isTest).toBe(true);
  });
});

describe('Meta Lead Ads webhook', () => {
  const secret = 'app-secret';
  const body = JSON.stringify({
    object: 'page',
    entry: [
      {
        id: '1234567890',
        changes: [
          { field: 'leadgen', value: { leadgen_id: 'LG-1', page_id: '1234567890', ad_id: '777' } },
        ],
      },
    ],
  });
  const sign = async (b: string, s = secret) => {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(s),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(b)));
    return `sha256=${[...mac].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  };

  it('checks the signature, fetches the lead, and ignores repeats', async () => {
    const { deps, leads } = fakeDeps({
      'meta:1234567890': {
        id: 'c2',
        fieldMap: { magkano_ang_bill_mo: 'monthly_bill' },
        pageToken: 'tok',
      },
    });
    expect(await handleMeta(body, await sign(body), secret, deps)).toEqual({
      status: 200,
      body: 'created',
    });
    expect(await handleMeta(body, await sign(body), secret, deps)).toEqual({
      status: 200,
      body: 'duplicate',
    });
    expect(leads).toHaveLength(1);
    expect(leads[0]!.lead).toMatchObject({
      full_name: 'Rosa Santos',
      phone_e164: '+639175551234',
      monthly_bill_centavos: 650_000,
      ad_ref: '777',
    });
  });
  it('refuses a wrong or missing signature', async () => {
    const { deps, leads } = fakeDeps({
      'meta:1234567890': { id: 'c2', fieldMap: {}, pageToken: 'tok' },
    });
    expect((await handleMeta(body, await sign(body, 'other'), secret, deps)).status).toBe(401);
    expect((await handleMeta(body, null, secret, deps)).status).toBe(401);
    expect((await handleMeta(`${body} `, await sign(body), secret, deps)).status).toBe(401);
    expect(leads).toHaveLength(0);
  });
  it('skips pages with no connection but still answers 200', async () => {
    const { deps, leads } = fakeDeps({});
    expect(await handleMeta(body, await sign(body), secret, deps)).toEqual({
      status: 200,
      body: 'skipped',
    });
    expect(leads).toHaveLength(0);
  });
  it('answers the subscription check only with the right token', () => {
    const u = new URL(
      'https://x/meta-leads?hub.mode=subscribe&hub.verify_token=abc&hub.challenge=42',
    );
    expect(metaVerify(u, 'abc')).toEqual({ status: 200, body: '42' });
    expect(metaVerify(u, 'zzz').status).toBe(403);
  });
});

describe('field mapping', () => {
  it('joins first and last names and sends unmapped questions to the note', () => {
    const m = mapFields(
      'google',
      { FIRST_NAME: 'Ana', LAST_NAME: 'Reyes', 'When to install': 'ASAP' },
      {},
      { adRef: null, isTest: false },
    );
    expect(m.full_name).toBe('Ana Reyes');
    expect(m.note).toBe('From the ad form:\nWhen to install: ASAP');
  });
  it('lets the company ignore a field or map it elsewhere', () => {
    const m = mapFields(
      'meta',
      { city: 'Bacoor', promo: 'x', bill: '4000' },
      { promo: 'ignore', bill: 'monthly_bill' },
      { adRef: null, isTest: false },
    );
    expect(m).toMatchObject({ city: 'Bacoor', monthly_bill_centavos: 400_000 });
    expect(m.note).not.toContain('promo');
  });
  it('phone numbers match the app rules for Philippine mobiles', () => {
    for (const p of [
      '09175551234',
      '9175551234',
      '639175551234',
      '+63 917 555 1234',
      '0917-555-1234',
    ])
      expect(toE164(p)).toBe(normalizePhMobile(p));
  });
});
