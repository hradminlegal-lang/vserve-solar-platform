import { randomUUID } from 'node:crypto';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeCampaigns } from '../crm/campaign-service';
import { fakeLeads } from '../crm/fake-service';
import { fakeDetail } from '../crm/lead-fake';
import { fakeWidgets } from '../widget/service';
import { type LandingContent, readContent, type Template } from './content';
import type { LandingService, LR, PublicLead } from './types';

/** In-memory stand-in (AUTH_DRIVER=fake). Mirrors landing_pages and submit_public_lead. */
interface Page {
  template: Template;
  content: LandingContent;
  published: boolean;
}
interface Store {
  pages: Map<string, Page>;
  hits: { ip: string; at: number }[];
  images: Set<string>;
}
const g = globalThis as unknown as { __vsFakeLanding?: Store };
export const fakeLanding: Store = (g.__vsFakeLanding ??= {
  pages: new Map(),
  hits: [],
  images: new Set(),
});
const HOUR = 3_600_000;

export class FakeLandingService implements LandingService {
  private auth = new FakeAccountService();
  private async manager(companyId: string) {
    const uid = await this.auth.currentUserId();
    const r = fakeCompanies.members.find(
      (m) => m.companyId === companyId && m.profileId === uid,
    )?.role;
    return r === 'owner' || r === 'admin';
  }
  private heroUrl(path: string | null) {
    // A 1×1 image stands in for uploaded photos in local tests.
    return path && fakeLanding.images.has(path)
      ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
      : null;
  }

  async get(companyId: string, companyName: string) {
    const p = fakeLanding.pages.get(companyId);
    const template = p?.template ?? 'bill';
    const content = readContent(p?.content, template, companyName);
    return {
      template,
      content,
      published: p?.published ?? false,
      heroUrl: this.heroUrl(content.heroPath),
    };
  }
  async save(
    companyId: string,
    template: Template,
    content: LandingContent,
    published: boolean,
  ): Promise<LR> {
    if (!(await this.manager(companyId)))
      return { ok: false, message: 'Only the owner or an admin can change the landing page.' };
    fakeLanding.pages.set(companyId, { template, content, published });
    return { ok: true, value: undefined };
  }
  async uploadHero(companyId: string, file: File): Promise<LR<string>> {
    if (!(await this.manager(companyId)))
      return { ok: false, message: 'Could not upload the photo.' };
    const path = `${companyId}/landing/${randomUUID()}.${file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'}`;
    fakeLanding.images.add(path);
    return { ok: true, value: path };
  }
  async publicPage(slug: string) {
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    const p = c && fakeLanding.pages.get(c.id);
    if (!c || !p?.published) return null;
    const name = c.tradeName ?? c.legalName;
    return {
      companyId: c.id,
      companyName: name,
      logoUrl: null,
      verificationLevel: c.verificationLevel,
      template: p.template,
      content: readContent(p.content, p.template, name),
      heroUrl: this.heroUrl(p.content.heroPath),
    };
  }
  async submit(
    slug: string,
    source: 'landing_page' | 'website_embed',
    ipHash: string,
    lead: PublicLead,
  ): Promise<LR<'created' | 'duplicate'>> {
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    if (
      !c ||
      (source === 'landing_page' && !fakeLanding.pages.get(c.id)?.published) ||
      (source === 'website_embed' && !fakeWidgets.get(c.id)?.enabled)
    )
      return { ok: false, message: 'Could not send the form. Please try again.' };
    const now = Date.now();
    if (fakeLanding.hits.filter((h) => h.ip === ipHash && now - h.at < HOUR).length >= 5)
      return {
        ok: false,
        message: 'Too many forms sent from your connection. Please try again in an hour.',
      };
    fakeLanding.hits.push({ ip: ipHash, at: now });
    const existing = [...fakeLeads.values()].find(
      (l) =>
        l.companyId === c.id &&
        fakeDetail.details.get(l.id)?.phoneE164 === lead.phone_e164 &&
        now - Date.parse(l.createdAt ?? l.stageChangedAt) < 24 * HOUR,
    );
    if (existing) return { ok: true, value: 'duplicate' };
    const id = randomUUID();
    const campaign = lead.utm.utm_campaign
      ? [...fakeCampaigns.values()].find(
          (x) => x.companyId === c.id && x.utmCampaign === lead.utm.utm_campaign!.toLowerCase(),
        )
      : undefined;
    const at = new Date().toISOString();
    fakeLeads.set(id, {
      id,
      companyId: c.id,
      fullName: lead.full_name,
      city: lead.city,
      stage: 'new',
      stageChangedAt: at,
      createdAt: at,
      score: null,
      source,
      assignedTo: null,
      valueCentavos: null,
      monthlyBillCentavos: lead.monthly_bill_centavos,
      nextTaskAt: null,
      lostReason: null,
      campaignId: campaign?.id ?? null,
    });
    fakeDetail.details.set(id, {
      phoneE164: lead.phone_e164,
      email: lead.email,
      consentAt: at,
      createdAt: at,
    });
    return { ok: true, value: 'created' };
  }
}
