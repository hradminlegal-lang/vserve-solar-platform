/** Verification documents and levels (docs/trust.md). Pure functions, unit-tested. */

export const DOC_TYPES = [
  'owner_id',
  'dti_sec',
  'business_permit',
  'prc_licence',
  'insurance',
  'portfolio',
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_LABELS: Record<DocType, string> = {
  owner_id: "Owner's government ID",
  dti_sec: 'DTI or SEC registration',
  business_permit: "Mayor's or business permit",
  prc_licence: 'PRC licence (REE or RME)',
  insurance: 'Liability insurance',
  portfolio: 'Completed jobs with photos',
};

/** Documents that usually expire; the upload form asks for the date. */
export const EXPIRING: ReadonlySet<DocType> = new Set([
  'owner_id',
  'business_permit',
  'prc_licence',
  'insurance',
]);

export const LEVELS = ['unverified', 'basic', 'verified', 'pro'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Record<Level, string> = {
  unverified: 'Not verified yet',
  basic: 'Registered business',
  verified: 'Verified',
  pro: 'Pro',
};

/** Documents each level needs (other checks such as jobs and ratings are done by staff). */
export const LEVEL_DOCS: Record<Exclude<Level, 'unverified'>, DocType[]> = {
  basic: ['owner_id', 'dti_sec'],
  verified: ['owner_id', 'dti_sec', 'business_permit', 'prc_licence'],
  pro: ['owner_id', 'dti_sec', 'business_permit', 'prc_licence', 'insurance'],
};

export type DocStatus = 'pending' | 'approved' | 'rejected' | 'expired';

/** Highest level the approved, unexpired documents support (mirrors public.document_level). */
export function documentLevel(
  docs: { docType: DocType; status: DocStatus; expiresAt: string | null }[],
  today: string,
): Level {
  const ok = new Set(
    docs
      .filter((d) => d.status === 'approved' && (!d.expiresAt || d.expiresAt >= today))
      .map((d) => d.docType),
  );
  const has = (l: Exclude<Level, 'unverified'>) => LEVEL_DOCS[l].every((t) => ok.has(t));
  return has('pro') ? 'pro' : has('verified') ? 'verified' : has('basic') ? 'basic' : 'unverified';
}

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const DOC_TYPES_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};
const LOGO_TYPES_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type FileCheck = { ok: true; ext: string } | { ok: false; message: string };

export function checkDocFile(f: { size: number; type: string }): FileCheck {
  if (f.size === 0) return { ok: false, message: 'Choose a file.' };
  const ext = DOC_TYPES_MIME[f.type];
  if (!ext) return { ok: false, message: 'Upload a PDF, JPG or PNG.' };
  if (f.size > MAX_DOC_BYTES)
    return { ok: false, message: 'The file is over 10 MB. Upload a smaller scan.' };
  return { ok: true, ext };
}

export function checkLogoFile(f: { size: number; type: string }): FileCheck {
  if (f.size === 0) return { ok: false, message: 'Choose an image.' };
  const ext = LOGO_TYPES_MIME[f.type];
  if (!ext) return { ok: false, message: 'Upload a JPG, PNG or WebP image.' };
  if (f.size > MAX_LOGO_BYTES) return { ok: false, message: 'The logo is over 2 MB.' };
  return { ok: true, ext };
}

/** Storage path: the company id must be the first folder (database rules check this). */
export function docPath(companyId: string, docType: DocType, ext: string, id: string): string {
  return `${companyId}/${docType}-${id}.${ext}`;
}

export function todayManila(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
}
