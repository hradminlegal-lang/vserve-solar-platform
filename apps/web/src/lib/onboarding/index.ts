import { accountDriver } from '../auth';
import { FakeOnboardingService } from './fake-service';
import { SupabaseOnboardingService } from './supabase-service';
import type { OnboardingService } from './types';

export type * from './types';

export function getOnboardingService(): OnboardingService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeOnboardingService();
  if (driver === 'supabase') return new SupabaseOnboardingService();
  return null;
}
