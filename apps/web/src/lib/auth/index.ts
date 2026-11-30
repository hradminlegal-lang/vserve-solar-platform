import { supabaseConfigured } from '../supabase/server';
import { FakeAccountService } from './fake-service';
import { SupabaseAccountService } from './supabase-service';
import type { AccountService } from './types';

export type { Account, AccountService, AuthResult } from './types';

/**
 * Which account service to use. The fake is only allowed with AUTH_DRIVER=fake and never on
 * Vercel, so a wrong setting on a deployment cannot turn sign-in into "any code works".
 */
export function accountDriver(env: Record<string, string | undefined> = process.env) {
  if (env.AUTH_DRIVER === 'fake') {
    if (env.VERCEL) throw new Error('AUTH_DRIVER=fake is not allowed on a deployment');
    return 'fake' as const;
  }
  return env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? ('supabase' as const)
    : ('none' as const);
}

/** Null when sign-in is not configured (no Supabase and no fake). */
export function getAccountService(): AccountService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeAccountService();
  if (driver === 'supabase' && supabaseConfigured()) return new SupabaseAccountService();
  return null;
}
