import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '../supabase/server';
import { type LandingContent, readContent, type Template, TEMPLATES } from './content';
import type { EditablePage, LandingService, LR, PublicLead, PublicPage } from './types';

const BUCKET = 'company-logos';

export class SupabaseLandingService implements LandingService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private url(db: SupabaseClient, path: string | null) {
    return path ? db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null;
  }

  async get(companyId: string, companyName: string): Promise<EditablePage> {
    const db = await this.db();
    const { data } = await db
      .from('landing_pages')
      .select('template, content, published')
      .eq('company_id', companyId)
      .maybeSingle();
    const template: Template = TEMPLATES.includes(data?.template) ? data!.template : 'bill';
    const content = readContent(data?.content, template, companyName);
    return {
      template,
      content,
      published: Boolean(data?.published),
      heroUrl: this.url(db, content.heroPath),
    };
  }

  async save(
    companyId: string,
    template: Template,
    content: LandingContent,
    published: boolean,
  ): Promise<LR> {
    const { data, error } = await (
      await this.db()
    )
      .from('landing_pages')
      .upsert(
        {
          company_id: companyId,
          template,
          content,
          published,
          published_at: published ? new Date().toISOString() : null,
        },
        { onConflict: 'company_id' },
      )
      .select('id');
    return error || !data?.length
      ? { ok: false, message: 'Only the owner or an admin can change the landing page.' }
      : { ok: true, value: undefined };
  }

  async uploadHero(companyId: string, file: File): Promise<LR<string>> {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${companyId}/landing/${randomUUID()}.${ext}`;
    const { error } = await (await this.db()).storage
      .from(BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });
    return error
      ? { ok: false, message: 'Could not upload the photo.' }
      : { ok: true, value: path };
  }

  async publicPage(slug: string): Promise<PublicPage | null> {
    const db = await this.db();
    const { data } = await db.rpc('get_landing_page', { p_slug: slug });
    const r = Array.isArray(data) ? data[0] : null;
    if (!r) return null;
    const template: Template = TEMPLATES.includes(r.template) ? r.template : 'bill';
    const content = readContent(r.content, template, r.company_name);
    return {
      companyId: r.company_id,
      companyName: r.company_name,
      logoUrl: this.url(db, r.logo_path),
      verificationLevel: r.verification_level,
      template,
      content,
      heroUrl: this.url(db, content.heroPath),
    };
  }

  async submit(
    slug: string,
    source: 'landing_page' | 'website_embed',
    ipHash: string,
    lead: PublicLead,
  ): Promise<LR<'created' | 'duplicate'>> {
    const { data, error } = await (
      await this.db()
    ).rpc('submit_public_lead', { p_slug: slug, p_source: source, p_ip_hash: ipHash, p: lead });
    if (error) {
      if (error.message === 'too many submissions')
        return {
          ok: false,
          message: 'Too many forms sent from your connection. Please try again in an hour.',
        };
      return { ok: false, message: 'Could not send the form. Please try again.' };
    }
    return { ok: true, value: data === 'duplicate' ? 'duplicate' : 'created' };
  }
}
