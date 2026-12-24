'use server';

import { cookies } from 'next/headers';
import { getAccountService } from '../auth';
import { clearPendingEmail, pendingEmail, setPendingEmail } from '../auth/pending';
import { normalizeCode, normalizeEmail } from '../auth/validation';
import { getCompanyService } from '../companies';
import { FAIL_TEXT } from '../companies/messages';
import {
  COMPANY_TYPES,
  type CompanyType,
  isReservedSlug,
  isValidSlug,
  normalizeRegNo,
  parseCities,
} from '../companies/rules';
import { claimReferralCookie } from '../referrals/claim';
import { getRequestService } from '../requests/service';
import { saveCalculationCore } from '../save-calculation';
import { loadCalcSettings } from '../settings';
import {
  type CustomerDraft,
  CustomerDraftSchema,
  FIRST_GOALS,
  slugChoices,
  startProfile,
} from './draft';
import { FIRST_GOAL_COOKIE } from './cookies';

/** Sign-up steps called from the browser. Each one checks its input again on the server. */
export type StartResult<T = undefined> = { ok: true; value: T } | { ok: false; message: string };
const no = (message: string) => ({ ok: false, message }) as const;
const done = { ok: true, value: undefined } as const;
const OFF = 'Sign-up is not available right now. Please try again later.';

export async function startSendCode(emailRaw: string, agreed: boolean): Promise<StartResult> {
  const svc = getAccountService();
  if (!svc) return no(OFF);
  const email = normalizeEmail(emailRaw);
  if (!email) return no('Type your email, like ana@example.com.');
  if (agreed !== true) return no('Tick the box so we can save your details.');
  const res = await svc.sendCode(email);
  if (!res.ok)
    return no(
      res.reason === 'rate_limited'
        ? 'Too many tries. Wait a minute, then try again.'
        : 'We could not send the email. Please try again.',
    );
  await setPendingEmail(email);
  return done;
}

export async function startVerifyCode(codeRaw: string, agreed: boolean): Promise<StartResult> {
  const svc = getAccountService();
  const email = await pendingEmail();
  if (!svc) return no(OFF);
  if (!email) return no('That took too long. Send a new code.');
  const code = normalizeCode(codeRaw);
  if (!code) return no('Type the 6 numbers from the email.');
  const res = await svc.verifyCode(email, code);
  if (!res.ok)
    return no(
      res.reason === 'rate_limited'
        ? 'Too many tries. Wait a minute, then try again.'
        : 'That code is wrong or has expired. Check the latest email, or send a new code.',
    );
  await clearPendingEmail();
  await claimReferralCookie();
  return startAgree(agreed);
}

/** Records the privacy consent, once, for the signed-in person. */
export async function startAgree(agreed: boolean): Promise<StartResult> {
  const svc = getAccountService();
  const account = await svc?.getAccount();
  if (!svc || !account) return no('Sign in first.');
  if (account.privacyConsentAt) return done;
  if (agreed !== true) return no('Tick the box so we can save your details.');
  const res = await svc.recordConsent();
  return res.ok ? done : no('Could not save. Please try again.');
}

async function signedIn() {
  const account = await getAccountService()?.getAccount();
  return account?.privacyConsentAt ? account : null;
}

/** Saves the customer's answers to their solar profile, and the estimate to their account. */
export async function startSaveCustomer(draft: CustomerDraft): Promise<StartResult> {
  const account = await signedIn();
  if (!account) return no('Sign in first.');
  const parsed = CustomerDraftSchema.safeParse(draft);
  if (!parsed.success) return no('Something is missing. Go back and check your answers.');
  const settings = await loadCalcSettings();
  const saved = await getRequestService()?.saveStart(
    startProfile(parsed.data, settings.config.ratePhpPerKwh),
  );
  if (!saved?.ok) return no(saved?.message ?? OFF);
  const form = new FormData();
  form.set('kind', 'bill');
  form.set('bill', String(parsed.data.bill));
  const store = getAccountService()!;
  await saveCalculationCore(form, {
    settings,
    userId: account.id,
    now: new Date(),
    store: {
      async saveCalculation(_id, record, columns) {
        const r = await store.saveCalculation(record, columns);
        if (!r.ok) throw new Error(r.reason);
      },
    },
  });
  return done;
}

export interface CompanyStart {
  type: string;
  legalName: string;
  regNo: string;
  cities: string[];
  first: string;
  /** Set after the company exists, so going back edits it instead of making another. */
  slug: string | null;
}

export async function startSaveCompany(
  c: CompanyStart,
): Promise<StartResult<{ id: string; slug: string }>> {
  if (!(await signedIn())) return no('Sign in first.');
  const svc = getCompanyService();
  if (!svc) return no(OFF);
  const type = COMPANY_TYPES.find((t) => t === c.type) as CompanyType | undefined;
  if (!type) return no('Choose what your company does.');
  const legalName = String(c.legalName ?? '').trim();
  if (legalName.length < 2 || legalName.length > 200)
    return no('Type your registered business name.');
  const regNo = c.regNo ? normalizeRegNo(String(c.regNo)) : null;
  if (c.regNo && !regNo)
    return no('Use the number on your DTI or SEC certificate, or leave it empty.');
  const cities = parseCities((Array.isArray(c.cities) ? c.cities : []).join('\n'));

  let slug = c.slug;
  if (!slug) {
    for (const choice of slugChoices(legalName)) {
      if (!isValidSlug(choice) || isReservedSlug(choice)) continue;
      const res = await svc.create({ type, legalName, tradeName: null, slug: choice });
      if (res.ok) {
        slug = res.value;
        break;
      }
      if (res.reason !== 'slug_taken') return no(FAIL_TEXT[res.reason]);
    }
    if (!slug) return no('That name is taken. Add your city or a word to it.');
  }
  const company = await svc.bySlug(slug);
  if (!company) return no('That company was not found.');
  const res = await svc.updateDetails(company.id, {
    legalName,
    tradeName: company.tradeName,
    dtiSecNo: regNo,
    cities,
    vatRegistered: company.vatRegistered,
    defaultMarginPct: company.defaultMarginPct,
    setbacks: company.setbacks,
  });
  if (!res.ok) return no(FAIL_TEXT[res.reason]);
  const first = FIRST_GOALS.find((g) => g === c.first);
  if (first)
    (await cookies()).set(FIRST_GOAL_COOKIE, first, {
      sameSite: 'lax',
      httpOnly: true,
      path: '/w',
      maxAge: 365 * 86_400,
    });
  return { ok: true, value: { id: company.id, slug } };
}
