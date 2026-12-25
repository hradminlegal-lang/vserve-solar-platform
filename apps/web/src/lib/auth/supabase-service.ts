import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProfileColumns, SavedRecord } from '../save-calculation';
import { isSamplePerson } from '../demo';
import { createSupabaseServerClient } from '../supabase/server';
import type { Person } from '../tools';
import type { Account, AccountService, AuthResult } from './types';

type Calculators = Record<string, SavedRecord>;

function calculatorsFrom(goals: unknown): Calculators {
  if (goals && typeof goals === 'object' && 'calculators' in goals) {
    const c = (goals as { calculators: unknown }).calculators;
    if (c && typeof c === 'object') return c as Calculators;
  }
  return {};
}

export class SupabaseAccountService implements AccountService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }

  async sendCode(email: string): Promise<AuthResult> {
    const { error } = await (
      await this.db()
    ).auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    if (!error) return { ok: true };
    return { ok: false, reason: error.status === 429 ? 'rate_limited' : 'failed' };
  }

  async verifyCode(email: string, code: string): Promise<AuthResult> {
    const { error } = await (await this.db()).auth.verifyOtp({ email, token: code, type: 'email' });
    if (!error) return { ok: true };
    if (error.status === 429) return { ok: false, reason: 'rate_limited' };
    return { ok: false, reason: 'invalid_code' };
  }

  async signOut() {
    // Several people can be inside one sample account, so signing out ends only this one's visit.
    const id = await this.currentUserId();
    await (await this.db()).auth.signOut(id && isSamplePerson(id) ? { scope: 'local' } : undefined);
  }

  async sampleLinkOpen(key: string) {
    const { data } = await (await this.db()).rpc('sample_link_open', { p_token: key });
    return data === true;
  }

  async openSample(key: string, person: Person): Promise<AuthResult> {
    const db = await this.db();
    const { data, error } = await db.functions.invoke('sample-sign-in', { body: { key, person } });
    if (error) {
      const status = (error as { context?: Response }).context?.status;
      return { ok: false, reason: status === 404 ? 'invalid_code' : 'failed' };
    }
    const { token_hash } = data as { token_hash: string };
    const res = await db.auth.verifyOtp({ token_hash, type: 'email' });
    return res.error ? { ok: false, reason: 'failed' } : { ok: true };
  }

  async currentUserId() {
    const { data } = await (await this.db()).auth.getUser();
    return data.user?.id ?? null;
  }

  async getAccount(): Promise<Account | null> {
    const db = await this.db();
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) return null;
    const { data } = await db
      .from('profiles')
      .select('id, email, full_name, phone_e164, privacy_consent_at, is_admin')
      .eq('id', auth.user.id)
      .maybeSingle();
    return {
      id: auth.user.id,
      email: data?.email ?? auth.user.email ?? null,
      fullName: data?.full_name ?? null,
      phone: data?.phone_e164 ?? null,
      privacyConsentAt: data?.privacy_consent_at ?? null,
      isAdmin: data?.is_admin ?? false,
    };
  }

  async updateAccount(patch: {
    fullName: string | null;
    phone: string | null;
  }): Promise<AuthResult> {
    const db = await this.db();
    const id = await this.currentUserId();
    if (!id) return { ok: false, reason: 'signed_out' };
    const { error } = await db
      .from('profiles')
      .update({ full_name: patch.fullName, phone_e164: patch.phone })
      .eq('id', id);
    return error ? { ok: false, reason: 'failed' } : { ok: true };
  }

  async recordConsent(): Promise<AuthResult> {
    const db = await this.db();
    const id = await this.currentUserId();
    if (!id) return { ok: false, reason: 'signed_out' };
    const { error } = await db
      .from('profiles')
      .update({ privacy_consent_at: new Date().toISOString() })
      .eq('id', id);
    return error ? { ok: false, reason: 'failed' } : { ok: true };
  }

  async saveCalculation(record: SavedRecord, columns: ProfileColumns): Promise<AuthResult> {
    const db = await this.db();
    const id = await this.currentUserId();
    if (!id) return { ok: false, reason: 'signed_out' };
    const { data: existing } = await db
      .from('customer_profiles')
      .select('id, goals')
      .eq('owner_id', id)
      .order('created_at')
      .limit(1)
      .maybeSingle();
    const goals = {
      ...((existing?.goals as object | null) ?? {}),
      calculators: { ...calculatorsFrom(existing?.goals), [record.kind]: record },
    };
    const { error } = existing
      ? await db
          .from('customer_profiles')
          .update({ ...columns, goals })
          .eq('id', existing.id)
      : await db.from('customer_profiles').insert({ ...columns, goals, owner_id: id });
    return error ? { ok: false, reason: 'failed' } : { ok: true };
  }

  async savedCalculations(): Promise<SavedRecord[]> {
    const db = await this.db();
    const id = await this.currentUserId();
    if (!id) return [];
    const { data } = await db
      .from('customer_profiles')
      .select('goals')
      .eq('owner_id', id)
      .order('created_at')
      .limit(1)
      .maybeSingle();
    return Object.values(calculatorsFrom(data?.goals)).sort((a, b) =>
      b.savedAt.localeCompare(a.savedAt),
    );
  }
}
