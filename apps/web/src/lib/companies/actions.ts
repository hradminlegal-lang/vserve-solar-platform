'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { normalizeEmail, normalizeName } from '../auth/validation';
import { siteUrl } from '../seo';
import { getCompanyService } from './index';
import {
  COMPANY_TYPES,
  type CompanyType,
  INVITABLE_ROLES,
  inviteLink,
  isReservedSlug,
  isValidSlug,
  LICENCE_TYPES,
  type LicenceType,
  type MemberRole,
  normalizeRegNo,
  parseCities,
  parsePercent,
  slugify,
} from './rules';
import { FAIL_TEXT } from './messages';

export type FormState = {
  status: 'idle' | 'ok' | 'error';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
  link?: string;
};

const str = (form: FormData, k: string) => String(form.get(k) ?? '').trim();

// ------------------------------------------------------------------ sign-up
export async function createCompanyAction(_prev: FormState, form: FormData): Promise<FormState> {
  const svc = getCompanyService();
  if (!svc) return { status: 'error', message: FAIL_TEXT.failed };
  const values = {
    type: str(form, 'type'),
    legalName: str(form, 'legalName'),
    tradeName: str(form, 'tradeName'),
    slug: str(form, 'slug').toLowerCase(),
  };
  const errors: Record<string, string> = {};
  if (!COMPANY_TYPES.includes(values.type as CompanyType))
    errors.type = 'Choose what your company does.';
  if (values.legalName.length < 2 || values.legalName.length > 200)
    errors.legalName = 'Enter the registered business name.';
  if (values.tradeName.length > 120) errors.tradeName = 'Keep the trade name under 120 characters.';
  const slug = values.slug || slugify(values.tradeName || values.legalName);
  if (!isValidSlug(slug)) errors.slug = 'Use 3–60 lowercase letters, numbers and dashes.';
  else if (isReservedSlug(slug)) errors.slug = 'That web address is reserved. Try another.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };

  const res = await svc.create({
    type: values.type as CompanyType,
    legalName: values.legalName,
    tradeName: values.tradeName || null,
    slug,
  });
  if (!res.ok) {
    return res.reason === 'slug_taken'
      ? { status: 'error', errors: { slug: FAIL_TEXT.slug_taken }, values: { ...values, slug } }
      : { status: 'error', message: FAIL_TEXT[res.reason], values };
  }
  redirect(`/w/${res.value}/settings?welcome=1`);
}

// ------------------------------------------------------------------ details
export async function saveDetailsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const svc = getCompanyService();
  const companyId = str(form, 'companyId');
  const slug = str(form, 'slug');
  if (!svc) return { status: 'error', message: FAIL_TEXT.failed };
  const values: Record<string, string> = {
    legalName: str(form, 'legalName'),
    tradeName: str(form, 'tradeName'),
    dtiSecNo: str(form, 'dtiSecNo'),
    cities: str(form, 'cities'),
    vatRegistered: form.get('vatRegistered') === 'on' ? 'on' : '',
    margin: str(form, 'margin'),
    edge: str(form, 'edge'),
    ridge: str(form, 'ridge'),
  };
  const errors: Record<string, string> = {};
  if (values.legalName!.length < 2) errors.legalName = 'Enter the registered business name.';
  const dtiSecNo = values.dtiSecNo ? normalizeRegNo(values.dtiSecNo) : null;
  if (values.dtiSecNo && !dtiSecNo)
    errors.dtiSecNo = 'Use the number on your DTI or SEC certificate.';
  const margin = values.margin ? parsePercent(values.margin, 0, 95) : null;
  if (values.margin && margin === null) errors.margin = 'Enter a margin from 0 to 95%.';
  const edge = parsePercent(values.edge || '0.4', 0, 3);
  const ridge = parsePercent(values.ridge || '0.6', 0, 3);
  if (edge === null) errors.edge = 'Enter 0 to 3 metres.';
  if (ridge === null) errors.ridge = 'Enter 0 to 3 metres.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };

  const res = await svc.updateDetails(companyId, {
    legalName: values.legalName!,
    tradeName: values.tradeName || null,
    dtiSecNo,
    cities: parseCities(values.cities!),
    vatRegistered: values.vatRegistered === 'on',
    defaultMarginPct: margin,
    setbacks: { edgeM: edge!, ridgeM: ridge! },
  });
  if (!res.ok) return { status: 'error', message: FAIL_TEXT[res.reason], values };
  revalidatePath(`/w/${slug}/settings`);
  return { status: 'ok', message: 'Company details saved.', values };
}

// ------------------------------------------------------------------ licences
export async function addLicenceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const svc = getCompanyService();
  if (!svc) return { status: 'error', message: FAIL_TEXT.failed };
  const values = {
    fullName: str(form, 'fullName'),
    licenceType: str(form, 'licenceType'),
    licenceNo: str(form, 'licenceNo').toUpperCase(),
    expiry: str(form, 'expiry'),
  };
  const errors: Record<string, string> = {};
  const fullName = normalizeName(values.fullName);
  if (!fullName) errors.fullName = 'Enter the name on the licence.';
  if (!LICENCE_TYPES.includes(values.licenceType as LicenceType))
    errors.licenceType = 'Choose the licence type.';
  if (!/^[A-Z0-9-]{3,40}$/.test(values.licenceNo)) errors.licenceNo = 'Enter the licence number.';
  if (values.expiry && !/^\d{4}-\d{2}-\d{2}$/.test(values.expiry)) errors.expiry = 'Enter a date.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };
  const res = await svc.addLicence(str(form, 'companyId'), {
    fullName: fullName!,
    licenceType: values.licenceType as LicenceType,
    licenceNo: values.licenceNo,
    expiry: values.expiry || null,
    memberId: str(form, 'memberId') || null,
  });
  if (!res.ok) return { status: 'error', message: FAIL_TEXT[res.reason], values };
  revalidatePath(`/w/${str(form, 'slug')}/settings`);
  return { status: 'ok', message: `${fullName} added.` };
}

export async function removeLicenceAction(form: FormData) {
  await getCompanyService()?.removeLicence(str(form, 'companyId'), str(form, 'licenceId'));
  revalidatePath(`/w/${str(form, 'slug')}/settings`);
}

// ------------------------------------------------------------------ team
export async function createInviteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const svc = getCompanyService();
  if (!svc) return { status: 'error', message: FAIL_TEXT.failed };
  const values = { email: str(form, 'email'), role: str(form, 'role') };
  const email = normalizeEmail(values.email);
  const errors: Record<string, string> = {};
  if (!email) errors.email = 'Enter a valid email address.';
  if (!INVITABLE_ROLES.includes(values.role as Exclude<MemberRole, 'owner'>))
    errors.role = 'Choose a role.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };
  const res = await svc.createInvite(str(form, 'companyId'), email!, values.role as MemberRole);
  if (!res.ok) return { status: 'error', message: FAIL_TEXT[res.reason], values };
  revalidatePath(`/w/${str(form, 'slug')}/team`);
  return {
    status: 'ok',
    message: `Invite ready for ${email}. Send them this link. It works once, for that email, for 7 days.`,
    link: inviteLink(siteUrl(), res.value),
  };
}

export async function revokeInviteAction(form: FormData) {
  await getCompanyService()?.revokeInvite(str(form, 'inviteId'));
  revalidatePath(`/w/${str(form, 'slug')}/team`);
}

export async function changeRoleAction(form: FormData) {
  const role = str(form, 'role') as MemberRole;
  if (INVITABLE_ROLES.includes(role as Exclude<MemberRole, 'owner'>)) {
    await getCompanyService()?.changeRole(str(form, 'companyId'), str(form, 'memberId'), role);
  }
  revalidatePath(`/w/${str(form, 'slug')}/team`);
}

export async function removeMemberAction(form: FormData) {
  await getCompanyService()?.removeMember(str(form, 'companyId'), str(form, 'memberId'));
  revalidatePath(`/w/${str(form, 'slug')}/team`);
}

export async function acceptInviteAction(form: FormData) {
  const token = str(form, 'token');
  const res = await getCompanyService()?.acceptInvite(token);
  if (!res) redirect('/');
  if (!res.ok) redirect(`/invite/${token}?error=${res.reason}`);
  redirect(`/w/${res.value}/settings`);
}
