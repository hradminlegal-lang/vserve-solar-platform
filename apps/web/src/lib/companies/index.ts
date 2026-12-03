import { accountDriver } from '../auth';
import { FakeCompanyService } from './fake-service';
import { SupabaseCompanyService } from './supabase-service';
import type { CompanyService } from './types';

export type * from './types';

/** Null when accounts are not configured. Uses the same driver as sign-in. */
export function getCompanyService(): CompanyService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeCompanyService();
  if (driver === 'supabase') return new SupabaseCompanyService();
  return null;
}
