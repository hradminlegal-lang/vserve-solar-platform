import { describe, expect, it } from 'vitest';
import { accountDriver } from './index';

describe('account driver', () => {
  const sb = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k',
  };
  it('uses Supabase when configured', () => {
    expect(accountDriver(sb)).toBe('supabase');
  });
  it('is off without configuration', () => {
    expect(accountDriver({})).toBe('none');
  });
  it('allows the fake only off Vercel', () => {
    expect(accountDriver({ AUTH_DRIVER: 'fake' })).toBe('fake');
    expect(() => accountDriver({ ...sb, AUTH_DRIVER: 'fake', VERCEL: '1' })).toThrow(/not allowed/);
  });
});
