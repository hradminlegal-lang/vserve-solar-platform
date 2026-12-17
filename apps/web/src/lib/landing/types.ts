import type { Source } from '../crm/stages';
import type { LandingContent, Template } from './content';

export interface EditablePage {
  template: Template;
  content: LandingContent;
  published: boolean;
  heroUrl: string | null;
}
export interface PublicPage {
  companyId: string;
  companyName: string;
  logoUrl: string | null;
  verificationLevel: string;
  template: Template;
  content: LandingContent;
  heroUrl: string | null;
}
export interface PublicLead {
  full_name: string;
  phone_e164: string;
  email: string | null;
  city: string | null;
  monthly_bill_centavos: number | null;
  consent: true;
  utm: Record<string, string>;
}
export type LR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface LandingService {
  get(companyId: string, companyName: string): Promise<EditablePage>;
  save(
    companyId: string,
    template: Template,
    content: LandingContent,
    published: boolean,
  ): Promise<LR>;
  uploadHero(companyId: string, file: File): Promise<LR<string>>;
  publicPage(slug: string): Promise<PublicPage | null>;
  submit(
    slug: string,
    source: Extract<Source, 'landing_page' | 'website_embed'>,
    ipHash: string,
    lead: PublicLead,
  ): Promise<LR<'created' | 'duplicate'>>;
}
