import { randomUUID } from 'node:crypto';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { can } from '../companies/rules';
import { type DocType, docPath, documentLevel, type Level, LEVELS, todayManila } from './rules';
import type { Notice, PublicCompany, VerificationDoc, VerificationService, VResult } from './types';

/** In-memory stand-in for local tests (AUTH_DRIVER=fake). Mirrors the database rules. */
interface VState {
  docs: (VerificationDoc & { companyId: string; dataUrl: string })[];
  notices: (Notice & { companyId: string })[];
  logos: Map<string, string>;
}
const g = globalThis as unknown as { __vsFakeVerification?: VState };
const state: VState = (g.__vsFakeVerification ??= { docs: [], notices: [], logos: new Map() });

const rank = (l: Level) => LEVELS.indexOf(l);

export class FakeVerificationService implements VerificationService {
  private auth = new FakeAccountService();

  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private notify(companyId: string, kind: string, message: string) {
    state.notices.push({
      id: randomUUID(),
      companyId,
      kind,
      message,
      createdAt: new Date().toISOString(),
    });
  }

  async documents(companyId: string) {
    if (!(await this.role(companyId)) && !(await this.isAdmin())) return [];
    return state.docs.filter((d) => d.companyId === companyId).reverse();
  }
  async notices(companyId: string) {
    if (!(await this.role(companyId))) return [];
    return state.notices
      .filter((n) => n.companyId === companyId)
      .reverse()
      .slice(0, 10);
  }
  async uploadDocument(
    companyId: string,
    docType: DocType,
    file: File,
    ext: string,
    expiresAt: string | null,
  ): Promise<VResult> {
    if (!can(await this.role(companyId), 'manage_company'))
      return { ok: false, message: 'Only the owner or an admin can upload.' };
    const id = randomUUID();
    const bytes = Buffer.from(await file.arrayBuffer()).toString('base64');
    state.docs.push({
      id,
      companyId,
      docType,
      status: 'pending',
      reason: null,
      expiresAt,
      createdAt: new Date().toISOString(),
      filePath: docPath(companyId, docType, ext, id),
      dataUrl: `data:${file.type};base64,${bytes}`,
    });
    return { ok: true };
  }
  async uploadLogo(companyId: string, file: File): Promise<VResult> {
    if (!can(await this.role(companyId), 'manage_company'))
      return { ok: false, message: 'Only the owner or an admin can change the logo.' };
    state.logos.set(
      companyId,
      `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`,
    );
    return { ok: true };
  }

  async isAdmin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  async queue() {
    if (!(await this.isAdmin())) return [];
    const pending = state.docs.filter((d) => d.status === 'pending');
    const ids = [...new Set(pending.map((d) => d.companyId))];
    return ids.map((id) => {
      const c = fakeCompanies.companies.get(id)!;
      const mine = pending.filter((d) => d.companyId === id);
      return {
        companyId: id,
        name: c.tradeName ?? c.legalName,
        slug: c.slug,
        level: c.verificationLevel,
        pending: mine.length,
        oldestPendingAt: mine[0]!.createdAt,
      };
    });
  }
  async forReview(companyId: string) {
    if (!(await this.isAdmin())) return null;
    const c = fakeCompanies.companies.get(companyId);
    if (!c) return null;
    const docs = state.docs.filter((d) => d.companyId === companyId);
    return {
      company: c,
      licences: fakeCompanies.licences.get(companyId) ?? [],
      documents: docs.map((d) => ({ ...d, url: d.dataUrl })).reverse(),
      documentLevel: documentLevel(docs, todayManila()),
    };
  }
  async review(
    docId: string,
    status: 'approved' | 'rejected',
    reason: string | null,
  ): Promise<VResult> {
    if (!(await this.isAdmin())) return { ok: false, message: 'Only VServe admins can do that.' };
    if (status === 'rejected' && (reason ?? '').trim().length < 5)
      return { ok: false, message: 'Write a reason (at least 5 characters).' };
    const d = state.docs.find((x) => x.id === docId);
    if (!d) return { ok: false, message: 'Document not found.' };
    d.status = status;
    d.reason = reason?.trim() || null;
    this.notify(
      d.companyId,
      status === 'approved' ? 'doc_approved' : 'doc_rejected',
      status === 'approved'
        ? `Document approved: ${d.docType.replace('_', ' ')}.`
        : `Document rejected: ${d.docType.replace('_', ' ')}. Reason: ${reason}`,
    );
    return { ok: true };
  }
  async setLevel(companyId: string, level: Level, reason: string): Promise<VResult> {
    if (!(await this.isAdmin())) return { ok: false, message: 'Only VServe admins can do that.' };
    if (reason.trim().length < 5)
      return { ok: false, message: 'Write a reason (at least 5 characters).' };
    const docs = state.docs.filter((d) => d.companyId === companyId);
    if (rank(level) > rank(documentLevel(docs, todayManila())))
      return { ok: false, message: 'The approved documents do not support that level yet.' };
    const c = fakeCompanies.companies.get(companyId)!;
    fakeCompanies.companies.set(companyId, { ...c, verificationLevel: level });
    this.notify(companyId, 'level_set', `Your verification level is now ${level}. ${reason}`);
    return { ok: true };
  }

  private toPublic(id: string): PublicCompany | null {
    const c = fakeCompanies.companies.get(id);
    if (!c || c.verificationLevel === 'unverified') return null;
    const counts = new Map<string, number>();
    const today = todayManila();
    for (const l of fakeCompanies.licences.get(id) ?? []) {
      if (!l.expiry || l.expiry >= today)
        counts.set(l.licenceType, (counts.get(l.licenceType) ?? 0) + 1);
    }
    return {
      slug: c.slug,
      name: c.tradeName ?? c.legalName,
      legalName: c.legalName,
      type: c.type,
      cities: c.cities,
      level: c.verificationLevel,
      logoUrl: state.logos.get(id) ?? null,
      licences: [...counts].map(([licenceType, people]) => ({ licenceType, people })),
    };
  }
  async publicCompanies() {
    return [...fakeCompanies.companies.keys()].flatMap((id) => this.toPublic(id) ?? []);
  }
  async publicCompany(slug: string) {
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    return c ? this.toPublic(c.id) : null;
  }
}
