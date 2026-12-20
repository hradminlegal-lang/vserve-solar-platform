import { randomBytes, randomUUID } from 'node:crypto';
import { FakeAccountService, fakeState as accounts } from '../auth/fake-service';
import { can, type CompanyType, type MemberRole } from './rules';
import type {
  Company,
  CompanyDetailsPatch,
  CompanyService,
  Fail,
  Invite,
  Licence,
  Result,
  TeamMember,
} from './types';

/** In-memory stand-in for local development and browser tests (AUTH_DRIVER=fake). */
interface Member {
  id: string;
  companyId: string;
  profileId: string;
  role: MemberRole;
  joinedAt: string;
}
export interface State {
  companies: Map<string, Omit<Company, 'myRole'>>;
  members: Member[];
  licences: Map<string, Licence[]>;
  invites: (Invite & { companyId: string; token: string })[];
}
const g = globalThis as unknown as { __vsFakeCompanies?: State };
export const fakeCompanies: State = (g.__vsFakeCompanies ??= {
  companies: new Map(),
  members: [],
  licences: new Map(),
  invites: [],
});

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (reason: Fail): Result<never> => ({ ok: false, reason });
const DAY = 24 * 60 * 60 * 1000;

export class FakeCompanyService implements CompanyService {
  private auth = new FakeAccountService();

  private async roleIn(companyId: string): Promise<MemberRole | null> {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async manages(companyId: string) {
    return can(await this.roleIn(companyId), 'manage_team');
  }

  async myCompanies() {
    const uid = await this.auth.currentUserId();
    return fakeCompanies.members
      .filter((m) => m.profileId === uid)
      .map((m) => {
        const c = fakeCompanies.companies.get(m.companyId)!;
        return { id: c.id, slug: c.slug, name: c.tradeName ?? c.legalName, role: m.role };
      });
  }

  async create(input: {
    type: CompanyType;
    legalName: string;
    tradeName: string | null;
    slug: string;
  }) {
    const uid = await this.auth.currentUserId();
    if (!uid) return fail('signed_out');
    if ([...fakeCompanies.companies.values()].some((c) => c.slug === input.slug))
      return fail('slug_taken');
    const id = randomUUID();
    fakeCompanies.companies.set(id, {
      id,
      slug: input.slug,
      type: input.type,
      legalName: input.legalName,
      tradeName: input.tradeName,
      dtiSecNo: null,
      cities: [],
      vatRegistered: false,
      defaultMarginPct: null,
      setbacks: { edgeM: 0.4, ridgeM: 0.6 },
      verificationLevel: 'unverified',
    });
    fakeCompanies.members.push({
      id: randomUUID(),
      companyId: id,
      profileId: uid,
      role: 'owner',
      joinedAt: new Date().toISOString(),
    });
    return ok(input.slug);
  }

  async bySlug(slug: string) {
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    if (!c) return null;
    const role = await this.roleIn(c.id);
    return role ? { ...c, myRole: role } : null;
  }

  async updateDetails(companyId: string, p: CompanyDetailsPatch) {
    if (!(await this.manages(companyId))) return fail('forbidden');
    const c = fakeCompanies.companies.get(companyId)!;
    fakeCompanies.companies.set(companyId, { ...c, ...p });
    return ok(undefined);
  }

  async licences(companyId: string) {
    return (await this.roleIn(companyId)) ? (fakeCompanies.licences.get(companyId) ?? []) : [];
  }
  async addLicence(companyId: string, l: Omit<Licence, 'id'>) {
    if (!(await this.manages(companyId))) return fail('forbidden');
    if (
      l.memberId &&
      !fakeCompanies.members.some((m) => m.id === l.memberId && m.companyId === companyId)
    )
      return fail('forbidden');
    fakeCompanies.licences.set(companyId, [
      ...(fakeCompanies.licences.get(companyId) ?? []),
      { ...l, id: randomUUID() },
    ]);
    return ok(undefined);
  }
  async removeLicence(companyId: string, licenceId: string) {
    if (!(await this.manages(companyId))) return fail('forbidden');
    fakeCompanies.licences.set(
      companyId,
      (fakeCompanies.licences.get(companyId) ?? []).filter((l) => l.id !== licenceId),
    );
    return ok(undefined);
  }

  async team(companyId: string): Promise<TeamMember[]> {
    if (!(await this.roleIn(companyId))) return [];
    return fakeCompanies.members
      .filter((m) => m.companyId === companyId)
      .sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'))
      .map((m) => {
        const a = accounts.accounts.get(m.profileId);
        return {
          memberId: m.id,
          profileId: m.profileId,
          fullName: a?.fullName ?? null,
          email: a?.email ?? null,
          role: m.role,
          joinedAt: m.joinedAt,
        };
      });
  }

  async invites(companyId: string) {
    if (!(await this.manages(companyId))) return [];
    return fakeCompanies.invites
      .filter((i) => i.companyId === companyId)
      .map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        createdAt: i.createdAt,
        expiresAt: i.expiresAt,
        acceptedAt: i.acceptedAt,
        revokedAt: i.revokedAt,
      }))
      .reverse();
  }

  async createInvite(companyId: string, rawEmail: string, role: MemberRole) {
    if (!(await this.manages(companyId))) return fail('forbidden');
    if (role === 'owner') return fail('invalid');
    const email = rawEmail.trim().toLowerCase();
    const team = await this.team(companyId);
    if (team.some((m) => m.email === email)) return fail('already_member');
    const now = new Date();
    for (const i of fakeCompanies.invites) {
      if (i.companyId === companyId && i.email === email && !i.acceptedAt && !i.revokedAt)
        i.revokedAt = now.toISOString();
    }
    const token = randomBytes(24).toString('hex');
    fakeCompanies.invites.push({
      id: randomUUID(),
      companyId,
      email,
      role,
      token,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 7 * DAY).toISOString(),
      acceptedAt: null,
      revokedAt: null,
    });
    return ok(token);
  }

  async revokeInvite(inviteId: string) {
    const inv = fakeCompanies.invites.find((i) => i.id === inviteId);
    if (!inv || !(await this.manages(inv.companyId))) return fail('forbidden');
    if (!inv.acceptedAt && !inv.revokedAt) inv.revokedAt = new Date().toISOString();
    return ok(undefined);
  }

  async changeRole(companyId: string, memberId: string, role: MemberRole) {
    if (!(await this.manages(companyId)) || role === 'owner') return fail('forbidden');
    const m = fakeCompanies.members.find((x) => x.id === memberId && x.companyId === companyId);
    if (!m || m.role === 'owner') return fail('forbidden');
    m.role = role;
    return ok(undefined);
  }

  async removeMember(companyId: string, memberId: string) {
    if (!(await this.manages(companyId))) return fail('forbidden');
    const m = fakeCompanies.members.find((x) => x.id === memberId && x.companyId === companyId);
    if (!m || m.role === 'owner') return fail('forbidden');
    fakeCompanies.members = fakeCompanies.members.filter((x) => x !== m);
    return ok(undefined);
  }

  async acceptInvite(token: string) {
    const account = await this.auth.getAccount();
    if (!account) return fail('signed_out');
    const inv = fakeCompanies.invites.find((i) => i.token === token);
    if (!inv) return fail('not_found');
    if (inv.acceptedAt) return fail('used');
    if (inv.revokedAt) return fail('cancelled');
    if (new Date(inv.expiresAt).getTime() <= Date.now()) return fail('expired');
    if (account.email !== inv.email) return fail('wrong_email');
    if (
      fakeCompanies.members.some((m) => m.companyId === inv.companyId && m.profileId === account.id)
    )
      return fail('already_member');
    fakeCompanies.members.push({
      id: randomUUID(),
      companyId: inv.companyId,
      profileId: account.id,
      role: inv.role,
      joinedAt: new Date().toISOString(),
    });
    inv.acceptedAt = new Date().toISOString();
    return ok(fakeCompanies.companies.get(inv.companyId)!.slug);
  }
}
