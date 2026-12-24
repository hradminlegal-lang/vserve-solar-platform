'use server';

import { revalidatePath } from 'next/cache';
import { getVerificationService } from './index';
import {
  checkDocFile,
  checkLogoFile,
  DOC_LABELS,
  DOC_TYPES,
  type DocType,
  type Level,
  LEVELS,
} from './rules';

export type VFormState = {
  status: 'idle' | 'ok' | 'error';
  message?: string;
  field?: string;
  /** Goes up with every answer, so a form can start fresh after each one. */
  n?: number;
};

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function uploadDocumentAction(p: VFormState, form: FormData): Promise<VFormState> {
  return { ...(await uploadDocument(form)), n: (p.n ?? 0) + 1 };
}

async function uploadDocument(form: FormData): Promise<VFormState> {
  const svc = getVerificationService();
  if (!svc) return { status: 'error', message: 'Uploads are not available.' };
  const docType = str(form, 'docType') as DocType;
  if (!DOC_TYPES.includes(docType))
    return { status: 'error', field: 'docType', message: 'Choose the document type.' };
  const expiry = str(form, 'expiresAt');
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry))
    return { status: 'error', field: 'expiresAt', message: 'Enter a date.' };
  const file = form.get('file');
  if (!(file instanceof File)) return { status: 'error', field: 'file', message: 'Choose a file.' };
  const check = checkDocFile(file);
  if (!check.ok) return { status: 'error', field: 'file', message: check.message };
  const res = await svc.uploadDocument(
    str(form, 'companyId'),
    docType,
    file,
    check.ext,
    expiry || null,
  );
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${str(form, 'slug')}/settings`);
  return {
    status: 'ok',
    message: `${DOC_LABELS[docType]} uploaded. VServe staff will review it, usually within 2 working days.`,
  };
}

export async function uploadLogoAction(_p: VFormState, form: FormData): Promise<VFormState> {
  const svc = getVerificationService();
  if (!svc) return { status: 'error', message: 'Uploads are not available.' };
  const file = form.get('logo');
  if (!(file instanceof File))
    return { status: 'error', field: 'logo', message: 'Choose an image.' };
  const check = checkLogoFile(file);
  if (!check.ok) return { status: 'error', field: 'logo', message: check.message };
  const res = await svc.uploadLogo(str(form, 'companyId'), file, check.ext);
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${str(form, 'slug')}/settings`);
  return { status: 'ok', message: 'Logo saved.' };
}

export async function reviewAction(_p: VFormState, form: FormData): Promise<VFormState> {
  const svc = getVerificationService();
  if (!svc) return { status: 'error', message: 'Not available.' };
  const status = str(form, 'decision');
  if (status !== 'approved' && status !== 'rejected')
    return { status: 'error', message: 'Choose approve or reject.' };
  const res = await svc.review(str(form, 'docId'), status, str(form, 'reason') || null);
  if (!res.ok) return { status: 'error', field: 'reason', message: res.message };
  revalidatePath(`/admin/verifications/${str(form, 'companyId')}`);
  revalidatePath('/admin/verifications');
  return {
    status: 'ok',
    message: status === 'approved' ? 'Approved.' : 'Rejected. The company sees the reason.',
  };
}

export async function setLevelAction(_p: VFormState, form: FormData): Promise<VFormState> {
  const svc = getVerificationService();
  if (!svc) return { status: 'error', message: 'Not available.' };
  const level = str(form, 'level') as Level;
  if (!LEVELS.includes(level)) return { status: 'error', message: 'Choose a level.' };
  const res = await svc.setLevel(str(form, 'companyId'), level, str(form, 'reason'));
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/admin/verifications/${str(form, 'companyId')}`);
  return { status: 'ok', message: 'Level saved. The company has been told.' };
}
