import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { FakeAccountService, fakeState as accounts } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeDetail } from '../crm/lead-fake';
import { fakeLeads } from '../crm/fake-service';
import type { LinkStatus, OnboardingAnswers, OnboardingService, OResult } from './types';

/** In-memory stand-in (AUTH_DRIVER=fake). Mirrors complete_onboarding and friends. */
interface Link {
  id: string;
  hash: string;
  companyId: string;
  leadId: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
  revokedAt: string | null;
}
const g = globalThis as unknown as { __vsFakeOnboarding?: Link[] };
export const fakeLinks: Link[] = (g.__vsFakeOnboarding ??= []);
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const status = (l: Link): LinkStatus =>
  l.revokedAt
    ? 'revoked'
    : l.usedAt
      ? 'used'
      : new Date(l.expiresAt) <= new Date()
        ? 'expired'
        : 'open';

export class FakeOnboardingService implements OnboardingService {
  private auth = new FakeAccountService();

  async info(token: string) {
    const l = fakeLinks.find((x) => x.hash === hash(token));
    if (!l) return null;
    const c = fakeCompanies.companies.get(l.companyId)!;
    return { companyName: c.tradeName ?? c.legalName, status: status(l) };
  }

  async complete(token: string, a: OnboardingAnswers) {
    const uid = await this.auth.currentUserId();
    if (!uid) return { ok: false as const, message: 'Sign in to continue.' };
    const l = fakeLinks.find((x) => x.hash === hash(token));
    if (!l || status(l) !== 'open')
      return {
        ok: false as const,
        message: 'This link has expired or was already used. Ask the company for a new one.',
      };
    const lead = fakeLeads.get(l.leadId)!;
    const email = accounts.accounts.get(uid)?.email ?? null;
    const d = fakeDetail.details.get(l.leadId) ?? {};
    const keep = <T>(v: T | null, old: T | null | undefined) =>
      v === null || v === '' ? (old ?? null) : v;
    fakeDetail.details.set(l.leadId, {
      ...d,
      phoneE164: keep(a.phone_e164, d.phoneE164),
      email: d.email ?? email,
      preferredChannel: keep(a.preferred_channel, d.preferredChannel) as never,
      address: keep(a.address, d.address),
      barangay: keep(a.barangay, d.barangay),
      province: keep(a.province, d.province),
      propertyType: keep(a.property_type, d.propertyType) as never,
      occupancy: keep(a.occupancy, d.occupancy) as never,
      roofType: keep(a.roof_type, d.roofType),
      roofAgeYears: keep(a.roof_age_years, d.roofAgeYears),
      utility: keep(a.utility, d.utility),
      monthlyKwh: keep(a.monthly_kwh, d.monthlyKwh),
      daytimeSharePct: keep(a.daytime_share_pct, d.daytimeSharePct),
      appliances: keep(a.appliances, d.appliances),
      plannedAdditions: keep(a.planned_additions, d.plannedAdditions),
      goal: keep(a.goal, d.goal) as never,
      budgetCentavos: keep(a.budget_centavos, d.budgetCentavos),
      financingInterest: a.financing_interest,
      timelineMonths: keep(a.timeline_months, d.timelineMonths),
      consentAt: new Date().toISOString(),
      financingShareConsent: a.financing_share_consent,
    });
    lead.fullName = a.full_name;
    lead.city = keep(a.city, lead.city);
    lead.monthlyBillCentavos = keep(a.monthly_bill_centavos, lead.monthlyBillCentavos);
    l.usedAt = new Date().toISOString();
    l.usedBy = uid;
    this.event(l, 'Customer filled in their details', uid);
    return { ok: true as const, value: { linkId: l.id, companyId: l.companyId } };
  }

  private event(l: Link, body: string, actorId: string | null) {
    const list = fakeDetail.events.get(l.leadId) ?? [];
    list.unshift({
      id: randomUUID(),
      kind: 'onboarding',
      body,
      data: {},
      actorId,
      createdAt: new Date().toISOString(),
    });
    fakeDetail.events.set(l.leadId, list);
  }

  async uploadBill(linkId: string, companyId: string, file: File): Promise<OResult> {
    const uid = await this.auth.currentUserId();
    const l = fakeLinks.find((x) => x.id === linkId && x.companyId === companyId);
    if (!l || l.usedBy !== uid || Date.now() - Date.parse(l.usedAt!) > 86_400_000)
      return { ok: false, message: `Could not upload ${file.name}.` };
    const files = fakeDetail.files.get(l.leadId) ?? [];
    const id = randomUUID();
    files.unshift({
      id,
      leadId: l.leadId,
      kind: 'bill',
      name: file.name,
      mime: file.type,
      sizeBytes: file.size,
      createdAt: new Date().toISOString(),
      url: null,
    });
    fakeDetail.files.set(l.leadId, files);
    const ev = fakeDetail.events.get(l.leadId) ?? [];
    ev.unshift({
      id: randomUUID(),
      kind: 'file',
      body: file.name,
      data: { file_id: id },
      actorId: uid,
      createdAt: new Date().toISOString(),
    });
    fakeDetail.events.set(l.leadId, ev);
    return { ok: true, value: undefined };
  }

  async createLink(leadId: string): Promise<OResult<string>> {
    const uid = await this.auth.currentUserId();
    const lead = fakeLeads.get(leadId);
    const role =
      lead &&
      fakeCompanies.members.find((m) => m.companyId === lead.companyId && m.profileId === uid)
        ?.role;
    if (!lead || !role) return { ok: false, message: 'Something went wrong. Please try again.' };
    if (!['owner', 'admin', 'sales'].includes(role))
      return { ok: false, message: 'Only the owner, an admin or sales can send links.' };
    const now = new Date();
    for (const l of fakeLinks)
      if (l.leadId === leadId && !l.usedAt && !l.revokedAt) l.revokedAt = now.toISOString();
    const token = randomBytes(24).toString('hex');
    const link: Link = {
      id: randomUUID(),
      hash: hash(token),
      companyId: lead.companyId,
      leadId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
      usedAt: null,
      usedBy: null,
      revokedAt: null,
    };
    fakeLinks.push(link);
    this.event(link, 'Onboarding link created', uid);
    return { ok: true, value: token };
  }

  async latest(leadId: string) {
    const l = fakeLinks.filter((x) => x.leadId === leadId).at(-1);
    return l
      ? { createdAt: l.createdAt, expiresAt: l.expiresAt, usedAt: l.usedAt, revokedAt: l.revokedAt }
      : null;
  }
}
