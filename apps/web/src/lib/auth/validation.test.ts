import { describe, expect, it } from 'vitest';
import {
  normalizeCode,
  normalizeEmail,
  normalizeName,
  normalizePhMobile,
  safeNext,
} from './validation';

describe('sign-in input', () => {
  it('normalises emails and rejects bad ones', () => {
    expect(normalizeEmail('  Ana@Example.PH ')).toBe('ana@example.ph');
    expect(normalizeEmail('ana@example')).toBeNull();
    expect(normalizeEmail('ana example@x.ph')).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
    expect(normalizeEmail(`${'a'.repeat(250)}@x.ph`)).toBeNull();
  });

  it('accepts a 6-digit code with spaces or dashes', () => {
    expect(normalizeCode('123 456')).toBe('123456');
    expect(normalizeCode('123-456')).toBe('123456');
    expect(normalizeCode('12345')).toBeNull();
    expect(normalizeCode('abcdef')).toBeNull();
  });

  it('turns PH mobile formats into +639…', () => {
    for (const v of [
      '09171234567',
      '9171234567',
      '639171234567',
      '+63 917 123 4567',
      '(0917) 123-4567',
    ]) {
      expect(normalizePhMobile(v), v).toBe('+639171234567');
    }
    expect(normalizePhMobile('0281234567')).toBeNull();
    expect(normalizePhMobile('+1 415 555 0100')).toBeNull();
  });

  it('cleans names', () => {
    expect(normalizeName('  Ana   Santos ')).toBe('Ana Santos');
    expect(normalizeName('A')).toBeNull();
  });

  it('only allows same-site redirects', () => {
    expect(safeNext('/calculators/savings?cost=1')).toBe('/calculators/savings?cost=1');
    expect(safeNext('https://evil.example')).toBe('/me');
    expect(safeNext('//evil.example')).toBe('/me');
    expect(safeNext('/\\evil.example')).toBe('/me');
    expect(safeNext(undefined, '/w')).toBe('/w');
  });
});
