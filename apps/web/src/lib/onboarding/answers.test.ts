import { describe, expect, it } from 'vitest';
import { onboardingBillPath, parseOnboarding } from './answers';

const form = (v: Record<string, string>) => (k: string) => v[k] ?? '';

describe('parseOnboarding', () => {
  it('needs a name, a mobile number and consent', () => {
    expect(Object.keys(parseOnboarding(form({})).errors).sort()).toEqual([
      'consent',
      'fullName',
      'phone',
    ]);
  });
  it('returns answers in centavos with consent recorded', () => {
    const r = parseOnboarding(
      form({
        fullName: 'Rosa Santos',
        phone: '0917 555 1234',
        bill: '6200',
        occupancy: 'owner',
        consent: 'on',
      }),
    );
    expect(r.errors).toEqual({});
    expect(r.answers).toMatchObject({
      full_name: 'Rosa Santos',
      phone_e164: '+639175551234',
      monthly_bill_centavos: 620_000,
      occupancy: 'owner',
      consent: true,
      financing_share_consent: false,
    });
  });
  it('ignores fields only the company sets', () => {
    const r = parseOnboarding(
      form({ fullName: 'Ana', phone: '09175551234', consent: 'on', lat: '99', value: 'x' }),
    );
    expect(r.errors).toEqual({});
  });
});

it('puts bills in the link folder', () => {
  expect(onboardingBillPath('c', 'l', 'Bill Oct.JPG', 'f')).toBe('c/onboarding/l/f.jpg');
});
