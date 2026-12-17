import { accountDriver } from '../auth';
import { FakeLandingService } from './fake-service';
import { SupabaseLandingService } from './supabase-service';
import type { LandingService } from './types';

export type * from './types';

export function getLandingService(): LandingService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeLandingService();
  if (driver === 'supabase') return new SupabaseLandingService();
  return null;
}
