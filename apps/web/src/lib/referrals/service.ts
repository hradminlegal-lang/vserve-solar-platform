/** Referral codes, links, rewards and payouts (docs/referrals.md). Amounts come from the database. */
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeProjects } from '../delivery/service';
import { fakeCustomerOf, type OR } from '../market/orders';
import { createSupabaseServerClient } from '../supabase/server';
import { FAKE_RATES, fakeReferrals, syncReferrals } from './fake';
import type { MyReferrals, ProjectReferral, ReferralQueue } from './types';

export interface ReferralService {
  mine(): Promise<MyReferrals | null>;
  getCode(): Promise<OR>;
  apply(note: string): Promise<OR>;
  saveDetails(d: { method: string; bank: string; name: string; number: string }): Promise<OR>;
  /** Records a visit to /r/{code}; null for an unknown code. */
  click(code: string): Promise<string | null>;
  /** Links the signed-in person to the referrer, once. */
  claim(clickId: string): Promise<void>;
  companyEnabled(companyId: string): Promise<boolean>;
  setCompany(companyId: string, on: boolean): Promise<OR>;
  rates(): Promise<MyReferrals['rates'] | null>;
  forProject(projectId: string): Promise<ProjectReferral | null>;
  queue(): Promise<ReferralQueue | null>;
  decide(profileId: string, approve: boolean): Promise<OR>;
  pay(profileId: string, reference: string): Promise<OR>;
  reverse(referralId: string, reason: string): Promise<OR>;
}

const TEXT: Record<string, string> = {
  'codes are for customers with a finished installation and approved ambassadors':
    'Codes are for customers with a finished installation and approved ambassadors.',
  'tell us about yourself in 10 to 500 characters':
    'Tell us about yourself in 10 to 500 characters.',
  'you already applied': 'You already applied.',
  'choose GCash or bank': 'Choose GCash or bank.',
  'write the bank': 'Write the bank.',
  'write the account name': 'Write the account name.',
  'check the account number': 'Check the account number. A GCash number looks like 09171234567.',
  'only the owner or an admin can change this': 'Only the owner or an admin can change this.',
  'admins only': 'Only VServe staff can do this.',
  'write the transfer reference': 'Write the transfer reference.',
  'below the smallest payout': 'This balance is below the smallest payout.',
  'write the reason': 'Write the reason (at least 5 characters).',
  'this reward is already reversed': 'This reward is already reversed.',
};
const fail = (m?: string): OR<never> => ({
  ok: false,
  message: (m && TEXT[m]) || 'Something went wrong. Try again.',
});
const done: OR = { ok: true, value: undefined };

class SupabaseReferrals implements ReferralService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async run(fn: string, args: Record<string, unknown> = {}): Promise<OR> {
    const { error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : done;
  }
  private async read<T>(fn: string, args: Record<string, unknown> = {}): Promise<T | null> {
    const { data } = await (await this.db()).rpc(fn, args);
    return (data as T | null) ?? null;
  }
  mine() {
    return this.read<MyReferrals>('my_referrals');
  }
  getCode() {
    return this.run('get_referral_code');
  }
  apply(note: string) {
    return this.run('apply_ambassador', { p_note: note });
  }
  saveDetails(d: { method: string; bank: string; name: string; number: string }) {
    return this.run('set_referral_payout_details', {
      p_method: d.method,
      p_bank: d.bank,
      p_name: d.name,
      p_number: d.number,
    });
  }
  click(code: string) {
    return this.read<string>('record_referral_click', { p_code: code });
  }
  async claim(clickId: string) {
    await this.run('claim_referral', { p_click: clickId });
  }
  async companyEnabled(companyId: string) {
    const { data } = await (await this.db())
      .from('company_referral_settings')
      .select('enabled')
      .eq('company_id', companyId)
      .maybeSingle();
    return data?.enabled === true;
  }
  setCompany(companyId: string, on: boolean) {
    return this.run('set_company_referrals', { p_company: companyId, p_enabled: on });
  }
  async rates() {
    const { data } = await (await this.db())
      .from('settings')
      .select('value')
      .eq('key', 'referrals.rates')
      .maybeSingle();
    return (data?.value as MyReferrals['rates'] | undefined) ?? null;
  }
  forProject(projectId: string) {
    return this.read<ProjectReferral>('project_referral', { p_project: projectId });
  }
  queue() {
    return this.read<ReferralQueue>('admin_referral_queue');
  }
  decide(profileId: string, approve: boolean) {
    return this.run('admin_decide_ambassador', { p_profile: profileId, p_approve: approve });
  }
  pay(profileId: string, reference: string) {
    return this.run('admin_pay_referrer', { p_profile: profileId, p_reference: reference });
  }
  reverse(referralId: string, reason: string) {
    return this.run('admin_reverse_referral', { p_referral: referralId, p_reason: reason });
  }
}

class FakeReferralService implements ReferralService {
  private auth = new FakeAccountService();
  private async uid() {
    return (await this.auth.currentUserId()) ?? null;
  }
  private async admin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  private finished(uid: string) {
    return [...fakeProjects.values()].some(
      (p) => p.commissionedAt && fakeCustomerOf(p.leadId ?? undefined) === uid,
    );
  }
  async mine(): Promise<MyReferrals | null> {
    const uid = await this.uid();
    if (!uid) return null;
    syncReferrals();
    const application = fakeReferrals.applications.get(uid)?.status ?? null;
    const list = [...fakeReferrals.referrals.values()].filter((r) => r.referrerId === uid);
    return {
      eligible: this.finished(uid) || application === 'approved',
      application,
      code: fakeReferrals.codes.get(uid) ?? null,
      rates: FAKE_RATES,
      minPayoutCentavos: 50000,
      balanceCentavos: 0,
      details: fakeReferrals.details.get(uid) ?? null,
      referrals: list,
      payouts: [],
    };
  }
  async getCode() {
    const me = await this.mine();
    const account = await this.auth.getAccount();
    if (!me?.eligible || !account)
      return fail('codes are for customers with a finished installation and approved ambassadors');
    if (me.code) return done;
    const first = (account.fullName ?? '').split(' ')[0]!.replace(/[^A-Za-z]/g, '');
    const base = `${(first.length < 2 ? 'FRIEND' : first).toUpperCase()}-SOLAR`;
    const taken = new Set(fakeReferrals.codes.values());
    let code = base;
    for (let n = 2; taken.has(code); n++) code = `${base}${n}`;
    fakeReferrals.codes.set(account.id, code);
    return done;
  }
  async apply(note: string) {
    const uid = await this.uid();
    if (!uid) return fail();
    if (note.trim().length < 10) return fail('tell us about yourself in 10 to 500 characters');
    if (fakeReferrals.applications.has(uid)) return fail('you already applied');
    fakeReferrals.applications.set(uid, {
      note: note.trim(),
      status: 'pending',
      at: new Date().toISOString(),
    });
    return done;
  }
  async saveDetails(d: { method: string; bank: string; name: string; number: string }) {
    const uid = await this.uid();
    if (!uid || (d.method !== 'gcash' && d.method !== 'bank')) return fail('choose GCash or bank');
    if (d.method === 'bank' && d.bank.length < 2) return fail('write the bank');
    if (d.name.length < 2) return fail('write the account name');
    if (!(d.method === 'gcash' ? /^09\d{9}$/ : /^[\d -]{6,30}$/).test(d.number))
      return fail('check the account number');
    fakeReferrals.details.set(uid, {
      method: d.method,
      bankName: d.method === 'bank' ? d.bank : null,
      accountName: d.name,
      accountNumber: d.number,
    });
    return done;
  }
  async click(code: string) {
    const c = code.trim().toUpperCase();
    if (![...fakeReferrals.codes.values()].includes(c)) return null;
    const id = randomUUID();
    fakeReferrals.clicks.set(id, { code: c, at: new Date().toISOString() });
    return id;
  }
  async claim(clickId: string) {
    const uid = await this.uid();
    const k = fakeReferrals.clicks.get(clickId);
    const referrer = [...fakeReferrals.codes].find(([, c]) => c === k?.code)?.[0];
    if (!uid || !k || !referrer || referrer === uid || fakeReferrals.attributions.has(uid)) return;
    fakeReferrals.attributions.set(uid, { referrerId: referrer, at: k.at });
  }
  async companyEnabled(companyId: string) {
    return fakeReferrals.enabled.has(companyId);
  }
  async setCompany(companyId: string, on: boolean) {
    const uid = await this.uid();
    const role = fakeCompanies.members.find(
      (m) => m.companyId === companyId && m.profileId === uid,
    )?.role;
    if (role !== 'owner' && role !== 'admin')
      return fail('only the owner or an admin can change this');
    if (on) fakeReferrals.enabled.set(companyId, new Date().toISOString());
    else fakeReferrals.enabled.delete(companyId);
    return done;
  }
  async rates() {
    return FAKE_RATES;
  }
  async forProject(projectId: string): Promise<ProjectReferral | null> {
    syncReferrals();
    const p = fakeProjects.get(projectId);
    const uid = await this.uid();
    const r = p && fakeReferrals.referrals.get(p.contractId);
    if (
      !r ||
      !fakeCompanies.members.some((m) => m.companyId === p.companyId && m.profileId === uid)
    )
      return null;
    return {
      status: r.status,
      amountCentavos: r.amountCentavos,
      pct: r.pct,
      maxCentavos: Math.round((r.baseCentavos * FAKE_RATES.tier3) / 100),
    };
  }
  async queue(): Promise<ReferralQueue | null> {
    if (!(await this.admin())) return null;
    syncReferrals();
    return {
      applications: [...fakeReferrals.applications]
        .filter(([, a]) => a.status === 'pending')
        .map(([profileId, a]) => ({
          profileId,
          name: fakeState.accounts.get(profileId)?.fullName ?? null,
          email: fakeState.accounts.get(profileId)?.email ?? null,
          note: a.note,
          createdAt: a.at,
        })),
      payouts: [],
      referrals: [...fakeReferrals.referrals.values()].map((r) => ({
        id: r.id,
        code: fakeReferrals.codes.get(r.referrerId) ?? '',
        companyName: fakeCompanies.companies.get(r.companyId)?.legalName ?? '',
        status: r.status,
        amountCentavos: r.amountCentavos,
        approveAt: r.approveAt,
        createdAt: r.createdAt,
      })),
    };
  }
  async decide(profileId: string, approve: boolean) {
    if (!(await this.admin())) return fail('admins only');
    const a = fakeReferrals.applications.get(profileId);
    if (!a) return fail();
    a.status = approve ? 'approved' : 'declined';
    return done;
  }
  async pay() {
    return fail('below the smallest payout');
  }
  async reverse(referralId: string, reason: string) {
    if (!(await this.admin())) return fail('admins only');
    if (reason.trim().length < 5) return fail('write the reason');
    const r = [...fakeReferrals.referrals.values()].find((x) => x.id === referralId);
    if (!r || r.status === 'reversed') return fail('this reward is already reversed');
    Object.assign(r, { status: 'reversed', reason: reason.trim() });
    return done;
  }
}

export function getReferralService(): ReferralService | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeReferralService()
    : d === 'supabase'
      ? new SupabaseReferrals()
      : null;
}
