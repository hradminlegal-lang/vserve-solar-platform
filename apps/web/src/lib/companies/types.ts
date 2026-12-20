import type { CompanyType, LicenceType, MemberRole } from './rules';

export interface CompanySummary {
  id: string;
  slug: string;
  name: string;
  role: MemberRole;
}

export interface Company {
  id: string;
  slug: string;
  type: CompanyType;
  legalName: string;
  tradeName: string | null;
  dtiSecNo: string | null;
  cities: string[];
  vatRegistered: boolean;
  defaultMarginPct: number | null;
  setbacks: { edgeM: number; ridgeM: number };
  verificationLevel: 'unverified' | 'basic' | 'verified' | 'pro';
  myRole: MemberRole;
}

export interface CompanyDetailsPatch {
  legalName: string;
  tradeName: string | null;
  dtiSecNo: string | null;
  cities: string[];
  vatRegistered: boolean;
  defaultMarginPct: number | null;
  setbacks: { edgeM: number; ridgeM: number };
}

export interface Licence {
  id: string;
  fullName: string;
  licenceType: LicenceType;
  licenceNo: string;
  expiry: string | null;
  /** The team member who holds it, when they use the platform (needed to sign off designs). */
  memberId: string | null;
}

export interface TeamMember {
  memberId: string;
  profileId: string;
  fullName: string | null;
  email: string | null;
  role: MemberRole;
  joinedAt: string;
}

export interface Invite {
  id: string;
  email: string;
  role: MemberRole;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export type Fail =
  | 'signed_out'
  | 'forbidden'
  | 'slug_taken'
  | 'already_member'
  | 'not_found'
  | 'expired'
  | 'used'
  | 'cancelled'
  | 'wrong_email'
  | 'invalid'
  | 'failed';
export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: Fail };

/**
 * Company workspace data for the signed-in person. Supabase implementation acts as the user
 * (row-level security and database functions decide); the fake mirrors the same rules for local
 * browser tests. Server code only.
 */
export interface CompanyService {
  myCompanies(): Promise<CompanySummary[]>;
  create(input: {
    type: CompanyType;
    legalName: string;
    tradeName: string | null;
    slug: string;
  }): Promise<Result<string>>;
  bySlug(slug: string): Promise<Company | null>;
  updateDetails(companyId: string, patch: CompanyDetailsPatch): Promise<Result>;
  licences(companyId: string): Promise<Licence[]>;
  addLicence(companyId: string, l: Omit<Licence, 'id'>): Promise<Result>;
  removeLicence(companyId: string, licenceId: string): Promise<Result>;
  team(companyId: string): Promise<TeamMember[]>;
  invites(companyId: string): Promise<Invite[]>;
  createInvite(companyId: string, email: string, role: MemberRole): Promise<Result<string>>;
  revokeInvite(inviteId: string): Promise<Result>;
  changeRole(companyId: string, memberId: string, role: MemberRole): Promise<Result>;
  removeMember(companyId: string, memberId: string): Promise<Result>;
  acceptInvite(token: string): Promise<Result<string>>;
}
