import { accountDriver } from '../auth';
import { FakeVerificationService } from './fake-service';
import { SupabaseVerificationService } from './supabase-service';
import type { VerificationService } from './types';

export type * from './types';

export function getVerificationService(): VerificationService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeVerificationService();
  if (driver === 'supabase') return new SupabaseVerificationService();
  return null;
}
