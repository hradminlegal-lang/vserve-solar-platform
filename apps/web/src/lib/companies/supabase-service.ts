import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '../supabase/server';
import type { CompanyType, LicenceType, MemberRole } from './rules';
import type {
  Company,
  CompanyDetailsPatch,
  CompanyService,
  CompanySummary,
  Fail,
  Invite,
  Licence,
  Result,
  TeamMember,
} from './types';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (reason: Fail): Result<never> => ({ ok: false, reason });

/** Maps database errors (codes and messages from the migration) to screen reasons. */
export function reasonFrom(error: Pick<PostgrestError, 'code' | 'message'>): Fail {
  const m = error.message ?? '';
  if (m.includes('invite expired')) return 'expired';
  if (m.includes('invite already used')) return 'used';
  if (m.includes('invite cancelled')) return 'cancelled';
  if (m.includes('invite is for another email')) return 'wrong_email';
  if (m.includes('invite not found')) return 'not_found';
  if (m.includes('already a member')) return 'already_member';
  if (m.includes('sign in')) return 'signed_out';
  if (error.code === '23505') return 'slug_taken';
  if (error.code === '42501') return 'forbidden';
  if (error.code === '22023' || error.code === '23514') return 'invalid';
  return 'failed';
}

interface CompanyRow {
  id: string;
  slug: string;
  type: CompanyType;
  legal_name: string;
  trade_name: string | null;
  dti_sec_no: string | null;
  cities: string[];
  vat_registered: boolean;
  default_margin_pct: number | null;
  default_setbacks: { edge_m?: number; ridge_m?: number } | null;
  verification_level: Company['verificationLevel'];
}

export class SupabaseCompanyService implements CompanyService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async uid() {
    const { data } = await (await this.db()).auth.getUser();
    return data.user?.id ?? null;
  }

  async myCompanies(): Promise<CompanySummary[]> {
    const db = await this.db();
    const uid = await this.uid();
    if (!uid) return [];
    const { data } = await db
      .from('company_members')
      .select('role, companies(id, slug, legal_name, trade_name)')
      .eq('profile_id', uid)
      .order('created_at');
    return (data ?? []).flatMap((r) => {
      const c = r.companies as unknown as {
        id: string;
        slug: string;
        legal_name: string;
        trade_name: string | null;
      } | null;
      return c
        ? [
            {
              id: c.id,
              slug: c.slug,
              name: c.trade_name ?? c.legal_name,
              role: r.role as MemberRole,
            },
          ]
        : [];
    });
  }

  async create(input: {
    type: CompanyType;
    legalName: string;
    tradeName: string | null;
    slug: string;
  }) {
    const db = await this.db();
    const { data, error } = await db.rpc('create_company', {
      p_type: input.type,
      p_legal_name: input.legalName,
      p_slug: input.slug,
    });
    if (error) return fail(reasonFrom(error));
    if (input.tradeName) {
      await db
        .from('companies')
        .update({ trade_name: input.tradeName })
        .eq('id', data as string);
    }
    return ok(input.slug);
  }

  async bySlug(slug: string): Promise<Company | null> {
    const db = await this.db();
    const uid = await this.uid();
    if (!uid) return null;
    const { data } = await db
      .from('companies')
      .select(
        'id, slug, type, legal_name, trade_name, dti_sec_no, cities, vat_registered, default_margin_pct, default_setbacks, verification_level',
      )
      .eq('slug', slug)
      .maybeSingle<CompanyRow>();
    if (!data) return null;
    const { data: m } = await db
      .from('company_members')
      .select('role')
      .eq('company_id', data.id)
      .eq('profile_id', uid)
      .maybeSingle();
    if (!m) return null;
    return {
      id: data.id,
      slug: data.slug,
      type: data.type,
      legalName: data.legal_name,
      tradeName: data.trade_name,
      dtiSecNo: data.dti_sec_no,
      cities: data.cities ?? [],
      vatRegistered: data.vat_registered,
      defaultMarginPct: data.default_margin_pct === null ? null : Number(data.default_margin_pct),
      setbacks: {
        edgeM: Number(data.default_setbacks?.edge_m ?? 0.4),
        ridgeM: Number(data.default_setbacks?.ridge_m ?? 0.6),
      },
      verificationLevel: data.verification_level,
      myRole: m.role as MemberRole,
    };
  }

  async updateDetails(companyId: string, p: CompanyDetailsPatch) {
    const { data, error } = await (
      await this.db()
    )
      .from('companies')
      .update({
        legal_name: p.legalName,
        trade_name: p.tradeName,
        dti_sec_no: p.dtiSecNo,
        cities: p.cities,
        vat_registered: p.vatRegistered,
        default_margin_pct: p.defaultMarginPct,
        default_setbacks: { edge_m: p.setbacks.edgeM, ridge_m: p.setbacks.ridgeM },
      })
      .eq('id', companyId)
      .select('id');
    if (error) return fail(reasonFrom(error));
    return data && data.length > 0 ? ok(undefined) : fail('forbidden');
  }

  async licences(companyId: string): Promise<Licence[]> {
    const { data } = await (await this.db())
      .from('company_licences')
      .select('id, full_name, licence_type, licence_no, expiry, member_id')
      .eq('company_id', companyId)
      .order('created_at');
    return (data ?? []).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      licenceType: r.licence_type as LicenceType,
      licenceNo: r.licence_no,
      expiry: r.expiry,
      memberId: r.member_id ?? null,
    }));
  }

  async addLicence(companyId: string, l: Omit<Licence, 'id'>) {
    const { error } = await (await this.db()).from('company_licences').insert({
      company_id: companyId,
      full_name: l.fullName,
      licence_type: l.licenceType,
      licence_no: l.licenceNo,
      expiry: l.expiry,
      member_id: l.memberId,
    });
    return error ? fail(reasonFrom(error)) : ok(undefined);
  }

  async removeLicence(companyId: string, licenceId: string) {
    const { data, error } = await (await this.db())
      .from('company_licences')
      .delete()
      .eq('id', licenceId)
      .eq('company_id', companyId)
      .select('id');
    if (error) return fail(reasonFrom(error));
    return data && data.length > 0 ? ok(undefined) : fail('forbidden');
  }

  async team(companyId: string): Promise<TeamMember[]> {
    const { data } = await (await this.db()).rpc('company_team', { p_company: companyId });
    return ((data ?? []) as Record<string, string>[]).map((r) => ({
      memberId: r.member_id!,
      profileId: r.profile_id!,
      fullName: r.full_name ?? null,
      email: r.email ?? null,
      role: r.role as MemberRole,
      joinedAt: r.joined_at!,
    }));
  }

  async invites(companyId: string): Promise<Invite[]> {
    const { data } = await (await this.db())
      .from('company_invites')
      .select('id, email, role, created_at, expires_at, accepted_at, revoked_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(50);
    return (data ?? []).map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role as MemberRole,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      acceptedAt: r.accepted_at,
      revokedAt: r.revoked_at,
    }));
  }

  async createInvite(companyId: string, email: string, role: MemberRole) {
    const { data, error } = await (
      await this.db()
    ).rpc('create_invite', {
      p_company: companyId,
      p_email: email,
      p_role: role,
    });
    return error ? fail(reasonFrom(error)) : ok(data as string);
  }

  async revokeInvite(inviteId: string) {
    const { error } = await (await this.db()).rpc('revoke_invite', { p_invite: inviteId });
    return error ? fail(reasonFrom(error)) : ok(undefined);
  }

  async changeRole(companyId: string, memberId: string, role: MemberRole) {
    if (role === 'owner') return fail('forbidden');
    const { data, error } = await (await this.db())
      .from('company_members')
      .update({ role })
      .eq('id', memberId)
      .eq('company_id', companyId)
      .select('id');
    if (error) return fail(reasonFrom(error));
    return data && data.length > 0 ? ok(undefined) : fail('forbidden');
  }

  async removeMember(companyId: string, memberId: string) {
    const { data, error } = await (await this.db())
      .from('company_members')
      .delete()
      .eq('id', memberId)
      .eq('company_id', companyId)
      .select('id');
    if (error) return fail(reasonFrom(error));
    return data && data.length > 0 ? ok(undefined) : fail('forbidden');
  }

  async acceptInvite(token: string) {
    const db = await this.db();
    const { data, error } = await db.rpc('accept_invite', { p_token: token });
    if (error) return fail(reasonFrom(error));
    const { data: c } = await db
      .from('companies')
      .select('slug')
      .eq('id', data as string)
      .maybeSingle();
    return c ? ok(c.slug as string) : fail('failed');
  }
}
