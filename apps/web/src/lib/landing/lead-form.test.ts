import { describe, expect, it } from 'vitest';
import { clientIp, hashIp, parsePublicLead } from './lead-form';

const form = (v: Record<string, string>) => (k: string) => v[k] ?? '';

describe('parsePublicLead', () => {
  it('needs a name, mobile number and consent', () => {
    expect(Object.keys(parsePublicLead(form({}), {}).errors).sort()).toEqual([
      'consent',
      'fullName',
      'phone',
    ]);
  });
  it('returns a lead with centavos and UTMs', () => {
    const r = parsePublicLead(
      form({ fullName: 'Ana Reyes', phone: '0917 555 1234', bill: '6,000', consent: 'on' }),
      { utm_campaign: 'x' },
    );
    expect(r.lead).toEqual({
      full_name: 'Ana Reyes',
      phone_e164: '+639175551234',
      email: null,
      city: null,
      monthly_bill_centavos: 600_000,
      consent: true,
      utm: { utm_campaign: 'x' },
    });
    expect(r.bot).toBe(false);
  });
  it('flags the hidden field', () => {
    expect(parsePublicLead(form({ website: 'http://spam' }), {}).bot).toBe(true);
  });
});

describe('ip hashing', () => {
  it('takes the first forwarded address and hashes it with the salt', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }))).toBe(
      '203.0.113.5',
    );
    expect(hashIp('203.0.113.5', 'a')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIp('203.0.113.5', 'a')).not.toBe(hashIp('203.0.113.5', 'b'));
  });
});
