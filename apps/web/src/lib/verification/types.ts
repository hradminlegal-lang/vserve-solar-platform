import type { Company, Licence } from '../companies/types';
import type { DocStatus, DocType, Level } from './rules';

export interface VerificationDoc {
  id: string;
  docType: DocType;
  status: DocStatus;
  reason: string | null;
  expiresAt: string | null;
  createdAt: string;
  filePath: string;
}

export interface Notice {
  id: string;
  kind: string;
  message: string;
  createdAt: string;
}

export interface QueueItem {
  companyId: string;
  name: string;
  slug: string;
  level: Level;
  pending: number;
  oldestPendingAt: string;
}

export interface ReviewCompany {
  company: Omit<Company, 'myRole'>;
  licences: Licence[];
  documents: (VerificationDoc & { url: string | null })[];
  documentLevel: Level;
}

export interface PublicCompany {
  slug: string;
  name: string;
  legalName: string;
  type: Company['type'];
  cities: string[];
  level: Exclude<Level, 'unverified'>;
  logoUrl: string | null;
  licences: { licenceType: string; people: number }[];
}

export type VResult = { ok: true } | { ok: false; message: string };

/** Verification for the signed-in person (company side and VServe admin side) and public reads. */
export interface VerificationService {
  documents(companyId: string): Promise<VerificationDoc[]>;
  notices(companyId: string): Promise<Notice[]>;
  uploadDocument(
    companyId: string,
    docType: DocType,
    file: File,
    ext: string,
    expiresAt: string | null,
  ): Promise<VResult>;
  uploadLogo(companyId: string, file: File, ext: string): Promise<VResult>;

  isAdmin(): Promise<boolean>;
  queue(): Promise<QueueItem[]>;
  forReview(companyId: string): Promise<ReviewCompany | null>;
  review(docId: string, status: 'approved' | 'rejected', reason: string | null): Promise<VResult>;
  setLevel(companyId: string, level: Level, reason: string): Promise<VResult>;

  publicCompanies(): Promise<PublicCompany[]>;
  publicCompany(slug: string): Promise<PublicCompany | null>;
}
