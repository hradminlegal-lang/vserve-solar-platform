import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '../supabase/server';
import { onboardingBillPath } from './answers';
import type { LinkInfo, LinkStatus, OnboardingAnswers, OnboardingService, OResult } from './types';

function message(e: { message?: string } | null): string {
  const m = e?.message ?? '';
  if (m === 'link not valid')
    return 'This link has expired or was already used. Ask the company for a new one.';
  if (m === 'consent required') return 'Please agree so the company can use your details.';
  if (m === 'sign in first') return 'Sign in to continue.';
  if (m.startsWith('only owner, admin or sales'))
    return 'Only the owner, an admin or sales can send links.';
  if (m === 'too many files') return 'You can send up to 12 bills.';
  return 'Something went wrong. Please try again.';
}

export class SupabaseOnboardingService implements OnboardingService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }

  async info(token: string): Promise<LinkInfo | null> {
    const { data } = await (await this.db()).rpc('onboarding_link_info', { p_token: token });
    const row = Array.isArray(data) ? data[0] : null;
    return row ? { companyName: row.company_name, status: row.status as LinkStatus } : null;
  }

  async complete(token: string, answers: OnboardingAnswers) {
    const { data, error } = await (
      await this.db()
    ).rpc('complete_onboarding', { p_token: token, p: answers });
    if (error) return { ok: false as const, message: message(error) };
    return {
      ok: true as const,
      value: { linkId: data.link_id as string, companyId: data.company_id as string },
    };
  }

  async uploadBill(linkId: string, companyId: string, file: File): Promise<OResult> {
    const db = await this.db();
    const path = onboardingBillPath(companyId, linkId, file.name, randomUUID());
    const up = await db.storage
      .from('company-files')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) return { ok: false, message: `Could not upload ${file.name}.` };
    const { error } = await db.rpc('add_onboarding_bill', {
      p_path: path,
      p_name: file.name,
      p_mime: file.type,
      p_size: file.size,
    });
    return error ? { ok: false, message: message(error) } : { ok: true, value: undefined };
  }

  async createLink(leadId: string): Promise<OResult<string>> {
    const { data, error } = await (
      await this.db()
    ).rpc('create_onboarding_link', { p_lead: leadId });
    return error ? { ok: false, message: message(error) } : { ok: true, value: data as string };
  }

  async latest(leadId: string) {
    const { data } = await (await this.db())
      .from('onboarding_links')
      .select('created_at, expires_at, used_at, revoked_at')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return data
      ? {
          createdAt: data.created_at,
          expiresAt: data.expires_at,
          usedAt: data.used_at,
          revokedAt: data.revoked_at,
        }
      : null;
  }
}
