'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { loadCalcSettings } from '../settings';
import type { FormState } from '../services/actions';
import { affordabilityView, buildOffers, type AffordabilityView } from './offers';
import { getFinanceService } from './service';
import {
  ApplicationInputSchema,
  type BorrowerType,
  type LoanStatus,
  NEXT_STATUS,
  ProductInputSchema,
} from './types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const echo = (f: FormData) =>
  Object.fromEntries(
    [...f.entries()]
      .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
      .map(([k, v]) => [k, String(v)]),
  );
const err = (message: string, values?: Record<string, string>): FormState => ({
  status: 'error',
  message,
  values,
});
/** Pesos as typed ("₱12,345.50") to centavos; null when blank, NaN when not a number. */
const centavos = (v: string): number | null => {
  if (!v) return null;
  const n = Number(v.replace(/[,₱\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};
const NO_SERVICE = 'Financing is not switched on yet.';
const UUID = /^[0-9a-f-]{36}$/i;

// ---------------------------------------------------------------- customer
export type AffordState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'ok'; result: AffordabilityView };

/** "Can I afford it?": nothing typed here is stored. */
export async function affordabilityAction(_: AffordState, f: FormData): Promise<AffordState> {
  const svc = getFinanceService();
  if (!svc) return { status: 'error', message: NO_SERVICE };
  const income = centavos(str(f, 'income'));
  const debts = centavos(str(f, 'debts')) ?? 0;
  const cash = centavos(str(f, 'cash')) ?? 0;
  const price = Number(str(f, 'price'));
  const savings = Number(str(f, 'savings') || 0);
  if (income === null || Number.isNaN(income) || income <= 0)
    return { status: 'error', message: 'Enter your monthly income before tax.' };
  if (Number.isNaN(debts) || Number.isNaN(cash))
    return { status: 'error', message: 'Enter amounts in pesos.' };
  if (!(price > 0)) return { status: 'error', message: 'Enter the system price first.' };
  const [products, settings] = await Promise.all([svc.products(), loadCalcSettings()]);
  const borrower = (str(f, 'borrower') || null) as BorrowerType | null;
  const offers = buildOffers(products, price, Number.isFinite(savings) ? savings : 0, borrower);
  return {
    status: 'ok',
    result: affordabilityView(
      {
        grossMonthlyIncomePhp: income / 100,
        existingMonthlyDebtPhp: debts / 100,
        cashAvailablePhp: cash / 100,
        systemPricePhp: price,
      },
      offers,
      settings.finance.maxDtiPct,
    ),
  };
}

export async function submitApplicationAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getFinanceService();
  if (!svc) return err(NO_SERVICE);
  const values = { ...echo(f), documents: f.getAll('documents').map(String).join('\n') };
  const income = centavos(str(f, 'income'));
  const debts = centavos(str(f, 'debts'));
  if (Number.isNaN(income) || Number.isNaN(debts)) return err('Enter amounts in pesos.', values);
  const parsed = ApplicationInputSchema.safeParse({
    productId: str(f, 'productId'),
    priceCentavos: Math.round(Number(str(f, 'price') || 0) * 100),
    termYears: Number(str(f, 'term')),
    proposalId: str(f, 'proposal') || null,
    option: str(f, 'option') ? Number(str(f, 'option')) : null,
    employmentType: str(f, 'employment'),
    incomeRange: str(f, 'incomeRange'),
    incomeCentavos: income,
    debtsCentavos: debts,
    membership: str(f, 'membership') || null,
    documents: f.getAll('documents').map(String),
    consent: f.get('consent') === 'on',
  });
  if (!parsed.success) return err(parsed.error.issues[0]?.message ?? 'Check the form.', values);
  const r = await svc.submit(parsed.data);
  if (!r.ok) return err(r.message, values);
  revalidatePath('/me/loans');
  redirect('/me/loans?sent=1');
}

export async function withdrawLoanAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getFinanceService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.withdraw(str(f, 'id'));
  if (!r.ok) return err(r.message);
  revalidatePath('/me/loans');
  return { status: 'ok', message: 'Application closed.' };
}

export async function proceedWithoutLoanAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getFinanceService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.proceed(str(f, 'id'));
  if (!r.ok) return err(r.message);
  revalidatePath('/me/loans');
  return {
    status: 'ok',
    message: 'The company can now start your contract. Your loan application stays open.',
  };
}

// ---------------------------------------------------------------- VServe admin
const lines = (v: string) =>
  v
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

export async function saveProductAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getFinanceService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const minLoan = centavos(str(f, 'minLoan')) ?? 0;
  const maxLoan = centavos(str(f, 'maxLoan'));
  if (Number.isNaN(minLoan) || maxLoan === null || Number.isNaN(maxLoan))
    return err('Enter the minimum and maximum loan in pesos.', values);
  const parsed = ProductInputSchema.safeParse({
    lender: str(f, 'lender'),
    productName: str(f, 'productName'),
    productType: str(f, 'productType'),
    annualRatePct: str(f, 'rate') === '' ? NaN : Number(str(f, 'rate')),
    rateType: str(f, 'rateType') || 'fixed',
    fixedYears: str(f, 'fixedYears') ? Number(str(f, 'fixedYears')) : null,
    termYears: str(f, 'terms')
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number),
    minLoanCentavos: minLoan,
    maxLoanCentavos: maxLoan,
    minDownPct: Number(str(f, 'minDown') || 0),
    feesPct: Number(str(f, 'fees') || 0),
    borrowerTypes: f.getAll('borrowerTypes').map(String),
    requiredDocuments: lines(str(f, 'documents')),
    membershipRequired: str(f, 'membership') || null,
    sourceUrl: str(f, 'sourceUrl'),
    checkedOn: str(f, 'checkedOn'),
    active: f.get('active') === 'on',
    referralFeeNote: str(f, 'referralFee') || null,
    adminNote: str(f, 'adminNote') || null,
    lenderContact: str(f, 'lenderContact') || null,
  });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    const field = String(i?.path[0] ?? '');
    const text: Record<string, string> = {
      annualRatePct: 'Enter the yearly rate (0 to 100).',
      termYears: 'Enter the terms in years, for example “3, 5, 10”.',
      minDownPct: 'Down payment is a percent from 0 to 100.',
      feesPct: 'Fees are a percent from 0 to 100.',
      productType: 'Choose the type of loan.',
    };
    return err(text[field] ?? i?.message ?? 'Check the form.', values);
  }
  const id = str(f, 'id');
  const r = await svc.saveProduct(UUID.test(id) ? id : null, parsed.data);
  if (!r.ok) return err(r.message, values);
  revalidatePath('/admin/financing');
  revalidatePath('/financing');
  redirect('/admin/financing?saved=1');
}

export async function markCheckedAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getFinanceService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.markChecked(str(f, 'id'));
  if (!r.ok) return err(r.message);
  revalidatePath('/admin/financing');
  revalidatePath('/financing');
  return { status: 'ok', message: 'Marked as checked today.' };
}

export async function setLoanStatusAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getFinanceService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const status = str(f, 'status') as LoanStatus;
  if (!Object.keys(NEXT_STATUS).includes(status)) return err('Choose a status.', values);
  const id = str(f, 'id');
  const r = await svc.setStatus(id, status, str(f, 'note'));
  if (!r.ok) return err(r.message, values);
  revalidatePath(`/admin/financing/applications/${id}`);
  revalidatePath('/admin/financing');
  return { status: 'ok', message: 'Status saved. The customer gets an email.' };
}
