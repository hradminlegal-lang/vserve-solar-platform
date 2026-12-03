import { describe, expect, it } from 'vitest';
import {
  can,
  INVITABLE_ROLES,
  inviteLink,
  isReservedSlug,
  isValidSlug,
  MEMBER_ROLES,
  normalizeRegNo,
  parseCities,
  parsePercent,
  slugify,
} from './rules';

describe('roles', () => {
  it.each(MEMBER_ROLES)('%s can view; only owner and admin manage', (role) => {
    const manages = role === 'owner' || role === 'admin';
    expect(can(role, 'view')).toBe(true);
    expect(can(role, 'manage_company')).toBe(manages);
    expect(can(role, 'manage_team')).toBe(manages);
  });
  it('non-members can do nothing', () => {
    expect(can(null, 'view')).toBe(false);
  });
  it('nobody can be invited as owner', () => {
    expect(INVITABLE_ROLES).not.toContain('owner');
    expect(INVITABLE_ROLES).toHaveLength(5);
  });
});

describe('company inputs', () => {
  it('makes URL names', () => {
    expect(slugify('Araw & Bituin Solar Corp.')).toBe('araw-and-bituin-solar-corp');
    expect(slugify('  Niño Énergy  ')).toBe('nino-energy');
    expect(isValidSlug('ab')).toBe(false);
    expect(isValidSlug('good-name-1')).toBe(true);
    expect(isValidSlug('bad--name')).toBe(false);
  });
  it('reserves app and brand names', () => {
    expect(isReservedSlug('demo')).toBe(true);
    expect(isReservedSlug('vserve-solar')).toBe(true);
    expect(isReservedSlug('sunny-day')).toBe(false);
  });
  it('reads cities', () => {
    expect(parseCities('Bacoor, imus\nBacoor,  Dasmariñas ,x')).toEqual([
      'Bacoor',
      'imus',
      'Dasmariñas',
    ]);
  });
  it('reads registration numbers', () => {
    expect(normalizeRegNo(' cs2019-12345 ')).toBe('CS2019-12345');
    expect(normalizeRegNo('12')).toBeNull();
  });
  it('reads percentages in range', () => {
    expect(parsePercent('25.555', 0, 95)).toBe(25.56);
    expect(parsePercent('96', 0, 95)).toBeNull();
    expect(parsePercent('', 0, 95)).toBeNull();
  });
  it('builds invite links', () => {
    expect(inviteLink('https://x.ph/', 'abc')).toBe('https://x.ph/invite/abc');
  });
});
