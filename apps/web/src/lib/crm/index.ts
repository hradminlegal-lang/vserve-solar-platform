import { accountDriver } from '../auth';
import { FakeCrmService } from './fake-service';
import { SupabaseCrmService } from './supabase-service';
import type { CrmService } from './types';

export type * from './types';

export function getCrmService(): CrmService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeCrmService();
  if (driver === 'supabase') return new SupabaseCrmService();
  return null;
}
