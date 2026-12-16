import { accountDriver } from '../auth';
import { FakeCampaignService, SupabaseCampaignService } from './campaign-service';
import type { CampaignService } from './campaign-types';
import { FakeCrmService } from './fake-service';
import { SupabaseCrmService } from './supabase-service';
import type { LeadService } from './detail-types';
import { FakeLeadService } from './lead-fake';
import { SupabaseLeadService } from './lead-supabase';
import type { CrmService } from './types';

export type * from './types';

export function getCrmService(): CrmService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeCrmService();
  if (driver === 'supabase') return new SupabaseCrmService();
  return null;
}

export function getLeadService(): LeadService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeLeadService();
  if (driver === 'supabase') return new SupabaseLeadService();
  return null;
}

export function getCampaignService(): CampaignService | null {
  const driver = accountDriver();
  if (driver === 'fake') return new FakeCampaignService();
  if (driver === 'supabase') return new SupabaseCampaignService();
  return null;
}
