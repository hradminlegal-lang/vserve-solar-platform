import { notFound, redirect } from 'next/navigation';
import { getAccountService } from '../auth';
import { getCompanyService } from './index';
import type { Company, CompanyService } from './types';

/** The public sample workspace (sample data, no sign-in). Every other slug needs membership. */
export const DEMO_SLUG = 'demo';

/**
 * Loads a company the signed-in person belongs to, or sends them to sign in. Companies they do
 * not belong to are "not found", so slugs of other companies are not confirmed.
 */
export async function requireCompany(
  slug: string,
  next = `/w/${slug}`,
): Promise<{ svc: CompanyService; company: Company }> {
  const svc = getCompanyService();
  const accounts = getAccountService();
  if (!svc || !accounts) notFound();
  if (!(await accounts.currentUserId())) {
    redirect(`/sign-in?${new URLSearchParams({ next }).toString()}`);
  }
  const company = await svc.bySlug(slug);
  if (!company) notFound();
  return { svc, company };
}

export async function requireSignedIn(next: string) {
  const accounts = getAccountService();
  const companies = getCompanyService();
  if (!accounts || !companies) notFound();
  const account = await accounts.getAccount();
  if (!account) redirect(`/sign-in?${new URLSearchParams({ next }).toString()}`);
  if (!account.privacyConsentAt) {
    redirect(`/sign-in/consent?${new URLSearchParams({ next }).toString()}`);
  }
  return { account, companies };
}
