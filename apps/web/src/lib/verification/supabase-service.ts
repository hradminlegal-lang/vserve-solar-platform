import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LicenceType } from '../companies/rules';
import { createSupabaseServerClient } from '../supabase/server';
import { type DocType, docPath, type Level } from './rules';
import type {
  Notice,
  PublicCompany,
  QueueItem,
  ReviewCompany,
  VerificationDoc,
  VerificationService,
  VResult,
} from './types';

const DOCS = 'company-docs';
const LOGOS = 'company-logos';

interface DocRow {
  id: string;
  doc_type: DocType;
  status: VerificationDoc['status'];
  reason: string | null;
  expires_at: string | null;
  created_at: string;
  file_path: string;
}
const toDoc = (r: DocRow): VerificationDoc => ({
  id: r.id,
  docType: r.doc_type,
  status: r.status,
  reason: r.reason,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  filePath: r.file_path,
});

/** Database messages from the migration that are already written for people. */
function message(e: { message?: string } | null, fallback: string): string {
  const m = e?.message ?? '';
  if (m.startsWith('documents missing for this level'))
    return 'The approved documents do not support that level yet.';
  if (m === 'give the company a reason' || m === 'give a reason')
    return 'Write a reason (at least 5 characters).';
  if (m.startsWith('only VServe admins')) return 'Only VServe admins can do that.';
  return fallback;
}

export class SupabaseVerificationService implements VerificationService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }

  async documents(companyId: string) {
    const { data } = await (await this.db())
      .from('verifications')
      .select('id, doc_type, status, reason, expires_at, created_at, file_path')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    return ((data ?? []) as DocRow[]).map(toDoc);
  }

  async notices(companyId: string): Promise<Notice[]> {
    const { data } = await (await this.db())
      .from('company_notices')
      .select('id, kind, message, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(10);
    return (data ?? []).map((n) => ({
      id: n.id,
      kind: n.kind,
      message: n.message,
      createdAt: n.created_at,
    }));
  }

  async uploadDocument(
    companyId: string,
    docType: DocType,
    file: File,
    ext: string,
    expiresAt: string | null,
  ): Promise<VResult> {
    const db = await this.db();
    const path = docPath(companyId, docType, ext, randomUUID());
    const up = await db.storage
      .from(DOCS)
      .upload(path, file, { contentType: file.type, upsert: false });
    if (up.error)
      return {
        ok: false,
        message: 'Could not upload the file. Only the owner or an admin can upload.',
      };
    const { error } = await db
      .from('verifications')
      .insert({ company_id: companyId, doc_type: docType, file_path: path, expires_at: expiresAt });
    return error
      ? { ok: false, message: 'Could not save the document. Please try again.' }
      : { ok: true };
  }

  async uploadLogo(companyId: string, file: File, ext: string): Promise<VResult> {
    const db = await this.db();
    const path = `${companyId}/logo-${Date.now()}.${ext}`;
    const up = await db.storage
      .from(LOGOS)
      .upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) return { ok: false, message: 'Could not upload the logo.' };
    const { data, error } = await db
      .from('companies')
      .update({ logo_path: path })
      .eq('id', companyId)
      .select('id');
    return error || !data?.length
      ? { ok: false, message: 'Only the owner or an admin can change the logo.' }
      : { ok: true };
  }

  async isAdmin() {
    const db = await this.db();
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) return false;
    const { data } = await db
      .from('profiles')
      .select('is_admin')
      .eq('id', auth.user.id)
      .maybeSingle();
    return data?.is_admin === true;
  }

  async queue(): Promise<QueueItem[]> {
    const { data } = await (await this.db())
      .from('verifications')
      .select('created_at, companies(id, slug, legal_name, trade_name, verification_level)')
      .eq('status', 'pending')
      .order('created_at');
    const by = new Map<string, QueueItem>();
    for (const r of data ?? []) {
      const c = r.companies as unknown as {
        id: string;
        slug: string;
        legal_name: string;
        trade_name: string | null;
        verification_level: Level;
      } | null;
      if (!c) continue;
      const item = by.get(c.id);
      if (item) item.pending += 1;
      else
        by.set(c.id, {
          companyId: c.id,
          name: c.trade_name ?? c.legal_name,
          slug: c.slug,
          level: c.verification_level,
          pending: 1,
          oldestPendingAt: r.created_at,
        });
    }
    return [...by.values()];
  }

  async forReview(companyId: string): Promise<ReviewCompany | null> {
    const db = await this.db();
    const { data: c } = await db
      .from('companies')
      .select(
        'id, slug, type, legal_name, trade_name, dti_sec_no, cities, vat_registered, default_margin_pct, default_setbacks, verification_level',
      )
      .eq('id', companyId)
      .maybeSingle();
    if (!c) return null;
    const [docs, lic, lvl] = await Promise.all([
      this.documents(companyId),
      db
        .from('company_licences')
        .select('id, full_name, licence_type, licence_no, expiry')
        .eq('company_id', companyId)
        .order('created_at'),
      db.rpc('document_level', { p_company: companyId }),
    ]);
    const urls = docs.length
      ? await db.storage.from(DOCS).createSignedUrls(
          docs.map((d) => d.filePath),
          600,
        )
      : { data: [] as { path: string | null; signedUrl: string }[] };
    const urlFor = new Map((urls.data ?? []).map((u) => [u.path, u.signedUrl]));
    return {
      company: {
        id: c.id,
        slug: c.slug,
        type: c.type,
        legalName: c.legal_name,
        tradeName: c.trade_name,
        dtiSecNo: c.dti_sec_no,
        cities: c.cities ?? [],
        vatRegistered: c.vat_registered,
        defaultMarginPct: c.default_margin_pct,
        setbacks: {
          edgeM: Number(c.default_setbacks?.edge_m ?? 0.4),
          ridgeM: Number(c.default_setbacks?.ridge_m ?? 0.6),
        },
        verificationLevel: c.verification_level,
      },
      licences: (lic.data ?? []).map((l) => ({
        id: l.id,
        fullName: l.full_name,
        licenceType: l.licence_type as LicenceType,
        licenceNo: l.licence_no,
        expiry: l.expiry,
      })),
      documents: docs.map((d) => ({ ...d, url: urlFor.get(d.filePath) ?? null })),
      documentLevel: (lvl.data as Level) ?? 'unverified',
    };
  }

  async review(
    docId: string,
    status: 'approved' | 'rejected',
    reason: string | null,
  ): Promise<VResult> {
    const { error } = await (
      await this.db()
    ).rpc('review_verification', { p_id: docId, p_status: status, p_reason: reason });
    return error
      ? { ok: false, message: message(error, 'Could not save the review.') }
      : { ok: true };
  }

  async setLevel(companyId: string, level: Level, reason: string): Promise<VResult> {
    const { error } = await (
      await this.db()
    ).rpc('set_verification_level', { p_company: companyId, p_level: level, p_reason: reason });
    return error
      ? { ok: false, message: message(error, 'Could not change the level.') }
      : { ok: true };
  }

  private async toPublic(rows: Record<string, unknown>[]): Promise<PublicCompany[]> {
    if (!rows.length) return [];
    const db = await this.db();
    const ids = rows.map((r) => r.id as string);
    const { data: lic } = await db
      .from('company_public_licences')
      .select('company_id, licence_type, people')
      .in('company_id', ids);
    return rows.map((r) => ({
      slug: r.slug as string,
      name: (r.trade_name as string | null) ?? (r.legal_name as string),
      legalName: r.legal_name as string,
      type: r.type as PublicCompany['type'],
      cities: (r.cities as string[]) ?? [],
      level: r.verification_level as PublicCompany['level'],
      logoUrl: r.logo_path
        ? db.storage.from(LOGOS).getPublicUrl(r.logo_path as string).data.publicUrl
        : null,
      licences: (lic ?? [])
        .filter((l) => l.company_id === r.id)
        .map((l) => ({ licenceType: l.licence_type, people: l.people })),
    }));
  }

  async publicCompanies() {
    const { data } = await (await this.db())
      .from('companies_public')
      .select('*')
      .order('legal_name')
      .limit(200);
    return this.toPublic(data ?? []);
  }

  async publicCompany(slug: string) {
    const { data } = await (await this.db())
      .from('companies_public')
      .select('*')
      .eq('slug', slug)
      .limit(1);
    return (await this.toPublic(data ?? []))[0] ?? null;
  }
}
