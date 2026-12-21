import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { fakeDetail } from '../crm/lead-fake';
import { fakeQuotes } from '../quotes/service';
import { fakeRequests } from '../requests/service';
import { createSupabaseServerClient } from '../supabase/server';
import { type FakeLoan, fakeLoans } from './fake-store';
import { isVisible, manilaDate } from './offers';
import {
  type AdminApplication,
  type ApplicationInput,
  type LeadLoan,
  type LenderProduct,
  type LoanApplication,
  type LoanPackage,
  type LoanStatus,
  NEXT_STATUS,
  PENDING,
  type ProductInput,
} from './types';

export type FR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface FinanceService {
  /** Products customers may see: active and checked in the last 60 days. */
  products(): Promise<LenderProduct[]>;
  // customer
  submit(i: ApplicationInput): Promise<FR<string>>;
  myApplications(): Promise<LoanApplication[]>;
  withdraw(id: string): Promise<FR>;
  proceed(id: string): Promise<FR>;
  // company
  leadLoans(leadId: string): Promise<LeadLoan[]>;
  // VServe admin
  allProducts(): Promise<LenderProduct[]>;
  saveProduct(id: string | null, p: ProductInput): Promise<FR<string>>;
  markChecked(id: string): Promise<FR>;
  queue(): Promise<AdminApplication[]>;
  loanPackage(id: string): Promise<LoanPackage | null>;
  setStatus(id: string, status: LoanStatus, note: string): Promise<FR>;
}

const MESSAGES: Record<string, string> = {
  'sign in first': 'Sign in first.',
  'agree to the privacy notice first': 'Agree to the privacy notice in your account first.',
  'tick the consent box to send your application': 'Tick the consent box to send your application.',
  'this loan is not available':
    'This loan is no longer listed. Its terms may be out of date; pick another.',
  'choose one of the offered terms': 'Choose one of the offered terms.',
  'this loan is not open to your type of work': 'This loan is not open to your type of work.',
  'choose an income range': 'Choose your income range.',
  'amounts cannot be negative': 'Amounts cannot be negative.',
  'membership numbers are too long': 'Membership numbers are too long.',
  'proposal not found': 'That proposal was not found.',
  'choose a package': 'Choose a package from the proposal.',
  'enter the system price': 'Enter the system price.',
  'you already have an open application for this loan':
    'You already have an open application for this loan.',
  'application not found': 'That application was not found.',
  'this application is closed': 'This application is already closed.',
  'admins only': 'VServe admins only.',
  'lender and product name are required': 'Enter the lender and the product name.',
  'checked-on date cannot be in the future': 'The checked-on date cannot be in the future.',
  'product not found': 'That product was not found.',
  'add a short note for the customer': 'Add a short note for the customer.',
};
const friendly = (m: string | undefined) => {
  if (m && MESSAGES[m]) return MESSAGES[m]!;
  if (m?.startsWith('not eligible: ')) return `Not eligible: ${m.slice(14)}.`;
  if (m?.startsWith('cannot move from ')) return 'That status change is not allowed.';
  if (m?.includes('lender_products_source_ok'))
    return 'The source must be an https link to the lender’s published terms.';
  return 'Something went wrong. Try again.';
};
const ok = <T>(value: T): FR<T> => ({ ok: true, value });
const fail = (m: string): FR<never> => ({ ok: false, message: friendly(m) });
type Row = Record<string, unknown>;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

const readProduct = (r: Row): LenderProduct => ({
  id: r.id as string,
  lender: r.lender as string,
  productName: r.product_name as string,
  productType: r.product_type as LenderProduct['productType'],
  annualRatePct: Number(r.annual_rate_pct),
  rateType: (r.rate_type as string) === 'variable' ? 'variable' : 'fixed',
  fixedYears: n(r.fixed_years),
  termYears: ((r.term_years_options as number[]) ?? []).map(Number),
  minLoanCentavos: Number(r.min_loan_centavos),
  maxLoanCentavos: Number(r.max_loan_centavos),
  minDownPct: Number(r.min_down_pct),
  feesPct: Number(r.fees_pct),
  borrowerTypes: (r.borrower_types as LenderProduct['borrowerTypes']) ?? [],
  requiredDocuments: (r.required_documents as string[]) ?? [],
  membershipRequired: (r.membership_required as string | null) ?? null,
  sourceUrl: r.source_url as string,
  checkedOn: r.checked_on as string,
  active: Boolean(r.active),
  referralFeeNote: (r.referral_fee_note as string | null) ?? null,
  adminNote: (r.admin_note as string | null) ?? null,
  lenderContact: (r.lender_contact as string | null) ?? null,
});
const productJson = (p: ProductInput) => ({
  lender: p.lender,
  product_name: p.productName,
  product_type: p.productType,
  annual_rate_pct: p.annualRatePct,
  rate_type: p.rateType,
  fixed_years: p.fixedYears,
  term_years_options: p.termYears,
  min_loan_centavos: p.minLoanCentavos,
  max_loan_centavos: p.maxLoanCentavos,
  min_down_pct: p.minDownPct,
  fees_pct: p.feesPct,
  borrower_types: p.borrowerTypes,
  required_documents: p.requiredDocuments,
  membership_required: p.membershipRequired,
  source_url: p.sourceUrl,
  checked_on: p.checkedOn,
  active: p.active,
  referral_fee_note: p.referralFeeNote,
  admin_note: p.adminNote,
  lender_contact: p.lenderContact,
});
const byLender = (a: LenderProduct, b: LenderProduct) =>
  a.lender.localeCompare(b.lender) || a.productName.localeCompare(b.productName);

class SupabaseFinance implements FinanceService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async rpc(fn: string, args: Row): Promise<FR<unknown>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : ok(data);
  }

  async products() {
    // Row-level security returns only active products checked in the last 60 days to customers;
    // the same rule is applied here so admins browsing as customers see the same list.
    const { data } = await (await this.db()).from('lender_products').select('*').limit(200);
    const today = manilaDate(new Date());
    return (data ?? [])
      .map(readProduct)
      .filter((p) => isVisible(p, today))
      .sort(byLender);
  }
  async allProducts() {
    const { data } = await (await this.db()).from('lender_products').select('*').limit(500);
    return (data ?? []).map(readProduct).sort(byLender);
  }
  async saveProduct(id: string | null, p: ProductInput) {
    const r = await this.rpc('admin_save_lender_product', { p_id: id, p: productJson(p) });
    return r.ok ? ok(r.value as string) : r;
  }
  async markChecked(id: string) {
    const r = await this.rpc('admin_mark_product_checked', { p_id: id });
    return r.ok ? ok(undefined) : r;
  }
  async submit(i: ApplicationInput) {
    const r = await this.rpc('submit_loan_application', {
      p_product: i.productId,
      p_price_centavos: i.priceCentavos,
      p_term_years: i.termYears,
      p_proposal: i.proposalId,
      p_option: i.option,
      p_employment: i.employmentType,
      p_income_range: i.incomeRange,
      p_income_centavos: i.incomeCentavos,
      p_debts_centavos: i.debtsCentavos,
      p_membership: i.membership,
      p_documents: i.documents,
      p_consent: i.consent,
    });
    return r.ok ? ok(r.value as string) : r;
  }
  async myApplications(): Promise<LoanApplication[]> {
    const { data } = await (await this.db()).rpc('my_loan_applications');
    return ((data as Row[] | null) ?? []).map((r) => {
      const p = r.product as Row;
      return {
        id: r.id as string,
        lender: p.lender as string,
        productName: p.product_name as string,
        annualRatePct: Number(p.annual_rate_pct),
        checkedOn: p.checked_on as string,
        sourceUrl: p.source_url as string,
        proposalId: (r.proposal_id as string | null) ?? null,
        priceCentavos: Number(r.price_centavos),
        downCentavos: Number(r.down_centavos),
        loanCentavos: Number(r.loan_centavos),
        termYears: Number(r.term_years),
        monthlyPaymentCentavos: Number(r.monthly_payment_centavos),
        employmentType: r.employment_type as LoanApplication['employmentType'],
        documentsReady: (r.documents_ready as string[]) ?? [],
        incomeRange: (r.income_range as LoanApplication['incomeRange']) ?? null,
        incomeCentavos: n(r.income_centavos),
        debtsCentavos: n(r.debts_centavos),
        membership: (r.membership as string | null) ?? null,
        status: r.status as LoanStatus,
        statusNote: (r.status_note as string | null) ?? null,
        statusChangedAt: r.status_changed_at as string,
        proceedWithoutLoan: Boolean(r.proceed_without_loan),
        purged: Boolean(r.purged),
        createdAt: r.created_at as string,
      };
    });
  }
  async withdraw(id: string) {
    const r = await this.rpc('withdraw_loan_application', { p_id: id });
    return r.ok ? ok(undefined) : r;
  }
  async proceed(id: string) {
    const r = await this.rpc('proceed_without_loan', { p_id: id });
    return r.ok ? ok(undefined) : r;
  }
  async leadLoans(leadId: string): Promise<LeadLoan[]> {
    const { data } = await (await this.db()).rpc('lead_financing', { p_lead: leadId });
    return ((data as Row[] | null) ?? []).map((r) => ({
      id: r.id as string,
      lender: r.lender as string,
      productName: r.product_name as string,
      status: r.status as LoanStatus,
      statusChangedAt: r.status_changed_at as string,
      proceedWithoutLoan: Boolean(r.proceed_without_loan),
    }));
  }
  async queue(): Promise<AdminApplication[]> {
    const { data } = await (await this.db())
      .from('loan_applications')
      .select(
        'id, product, lead_id, loan_centavos, term_years, status, status_changed_at, created_at, profiles(full_name)',
      )
      .order('created_at', { ascending: false })
      .limit(300);
    return ((data as Row[] | null) ?? []).map((r) => {
      const p = r.product as Row;
      return {
        id: r.id as string,
        customer: ((r.profiles as Row | null)?.full_name as string | null) ?? 'Customer',
        lender: p.lender as string,
        productName: p.product_name as string,
        loanCentavos: Number(r.loan_centavos),
        termYears: Number(r.term_years),
        status: r.status as LoanStatus,
        statusChangedAt: r.status_changed_at as string,
        createdAt: r.created_at as string,
        hasLead: Boolean(r.lead_id),
      };
    });
  }
  async loanPackage(id: string): Promise<LoanPackage | null> {
    const { data, error } = await (await this.db()).rpc('admin_loan_package', { p_id: id });
    if (error || !data) return null;
    const r = data as Row;
    const p = r.product as Row;
    const c = r.contact as Row;
    const pr = r.property as Row;
    return {
      id: r.id as string,
      status: r.status as LoanStatus,
      statusNote: (r.status_note as string | null) ?? null,
      createdAt: r.created_at as string,
      consentAt: r.consent_at as string,
      purged: Boolean(r.purged),
      contact: {
        name: (c.name as string | null) ?? null,
        phone: (c.phone as string | null) ?? null,
        email: (c.email as string | null) ?? null,
      },
      property: {
        address: (pr.address as string | null) ?? null,
        barangay: (pr.barangay as string | null) ?? null,
        city: (pr.city as string | null) ?? null,
        province: (pr.province as string | null) ?? null,
        propertyType: (pr.property_type as string | null) ?? null,
      },
      lender: p.lender as string,
      productName: p.product_name as string,
      annualRatePct: Number(p.annual_rate_pct),
      checkedOn: p.checked_on as string,
      sourceUrl: p.source_url as string,
      requiredDocuments: (p.required_documents as string[]) ?? [],
      lenderContact: (r.lender_contact as string | null) ?? null,
      priceCentavos: Number(r.price_centavos),
      downCentavos: Number(r.down_centavos),
      loanCentavos: Number(r.loan_centavos),
      termYears: Number(r.term_years),
      monthlyPaymentCentavos: Number(r.monthly_payment_centavos),
      employmentType: r.employment_type as LoanPackage['employmentType'],
      documentsReady: (r.documents_ready as string[]) ?? [],
      incomeRange: (r.income_range as LoanPackage['incomeRange']) ?? null,
      incomeCentavos: n(r.income_centavos),
      debtsCentavos: n(r.debts_centavos),
      membership: (r.membership as string | null) ?? null,
      company: (r.company as string | null) ?? null,
    };
  }
  async setStatus(id: string, status: LoanStatus, note: string) {
    const r = await this.rpc('admin_set_loan_status', { p_id: id, p_status: status, p_note: note });
    return r.ok ? ok(undefined) : r;
  }
}

// ---------------------------------------------------------------- fake (tests, local dev)
const pay = (loan: number, rate: number, years: number) => {
  const r = rate / 1200;
  const m = years * 12;
  return r === 0 ? Math.ceil(loan / m) : Math.round((loan * r) / (1 - Math.pow(1 + r, -m)));
};

class FakeFinance implements FinanceService {
  private auth = new FakeAccountService();
  private async admin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  private note(leadId: string | null, body: string) {
    if (!leadId) return;
    const ev = fakeDetail.events.get(leadId) ?? [];
    ev.unshift({
      id: randomUUID(),
      kind: 'note',
      body,
      data: {},
      actorId: null,
      createdAt: new Date().toISOString(),
    });
    fakeDetail.events.set(leadId, ev);
  }
  async products() {
    const today = manilaDate(new Date());
    return [...fakeLoans.products.values()].filter((p) => isVisible(p, today)).sort(byLender);
  }
  async allProducts() {
    return (await this.admin()) ? [...fakeLoans.products.values()].sort(byLender) : [];
  }
  async saveProduct(id: string | null, p: ProductInput) {
    if (!(await this.admin())) return fail('admins only');
    if (p.checkedOn > manilaDate(new Date()))
      return fail('checked-on date cannot be in the future');
    if (id && !fakeLoans.products.has(id)) return fail('product not found');
    const pid = id ?? randomUUID();
    fakeLoans.products.set(pid, { id: pid, ...p });
    return ok(pid);
  }
  async markChecked(id: string) {
    if (!(await this.admin())) return fail('admins only');
    const p = fakeLoans.products.get(id);
    if (!p) return fail('product not found');
    p.checkedOn = manilaDate(new Date());
    return ok(undefined);
  }
  async submit(i: ApplicationInput) {
    const acc = await this.auth.getAccount();
    if (!acc) return fail('sign in first');
    if (!acc.privacyConsentAt) return fail('agree to the privacy notice first');
    const lp = fakeLoans.products.get(i.productId);
    if (!lp || !isVisible(lp, manilaDate(new Date()))) return fail('this loan is not available');
    if (!lp.termYears.includes(i.termYears)) return fail('choose one of the offered terms');
    if (lp.borrowerTypes.length && !lp.borrowerTypes.includes(i.employmentType))
      return fail('this loan is not open to your type of work');
    let price = i.priceCentavos;
    let leadId: string | null = null;
    if (i.proposalId) {
      const pr = fakeQuotes.proposals.get(i.proposalId);
      const mine =
        pr &&
        [...fakeRequests.invites.values()].some(
          (v) =>
            v.leadId === pr.leadId && fakeRequests.requests.get(v.requestId)?.ownerId === acc.id,
        );
      if (!pr || !mine || pr.status === 'withdrawn') return fail('proposal not found');
      const o = pr.snapshot.options.find((x) => x.position === i.option);
      if (!o) return fail('choose a package');
      price = o.totalCentavos;
      leadId = pr.leadId;
    }
    const down = Math.ceil((price * lp.minDownPct) / 100);
    const loan = price - down;
    const pesos = (c: number) => `₱${Math.floor(c / 100).toLocaleString('en-PH')}`;
    if (loan < lp.minLoanCentavos)
      return fail(`not eligible: minimum loan ${pesos(lp.minLoanCentavos)}`);
    if (loan > lp.maxLoanCentavos)
      return fail(`not eligible: maximum loan ${pesos(lp.maxLoanCentavos)}`);
    if (
      [...fakeLoans.apps.values()].some(
        (a) => a.ownerId === acc.id && a.productId === lp.id && PENDING.includes(a.status),
      )
    )
      return fail('you already have an open application for this loan');
    const id = randomUUID();
    const now = new Date().toISOString();
    const a: FakeLoan = {
      id,
      ownerId: acc.id,
      productId: lp.id,
      leadId,
      lender: lp.lender,
      productName: lp.productName,
      annualRatePct: lp.annualRatePct,
      checkedOn: lp.checkedOn,
      sourceUrl: lp.sourceUrl,
      requiredDocuments: lp.requiredDocuments,
      proposalId: i.proposalId,
      priceCentavos: price,
      downCentavos: down,
      loanCentavos: loan,
      termYears: i.termYears,
      monthlyPaymentCentavos: pay(loan, lp.annualRatePct, i.termYears),
      employmentType: i.employmentType,
      documentsReady: i.documents.filter((d) => lp.requiredDocuments.includes(d)),
      incomeRange: i.incomeRange,
      incomeCentavos: i.incomeCentavos,
      debtsCentavos: i.debtsCentavos,
      membership: i.membership || null,
      status: 'submitted',
      statusNote: null,
      statusChangedAt: now,
      proceedWithoutLoan: false,
      purged: false,
      createdAt: now,
      consentAt: now,
      closedAt: null,
    };
    fakeLoans.apps.set(id, a);
    this.note(leadId, `Customer applied for a loan: ${lp.lender} ${lp.productName}.`);
    return ok(id);
  }
  async myApplications() {
    const uid = await this.auth.currentUserId();
    return [...fakeLoans.apps.values()]
      .filter((a) => a.ownerId === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private async mine(id: string) {
    const uid = await this.auth.currentUserId();
    const a = fakeLoans.apps.get(id);
    return a && a.ownerId === uid ? a : null;
  }
  async withdraw(id: string) {
    const a = await this.mine(id);
    if (!a) return fail('application not found');
    if (!PENDING.includes(a.status)) return fail('this application is closed');
    Object.assign(a, {
      status: 'withdrawn',
      statusNote: 'Withdrawn by the customer',
      statusChangedAt: new Date().toISOString(),
      closedAt: new Date().toISOString(),
    });
    this.note(a.leadId, 'Customer withdrew their loan application.');
    return ok(undefined);
  }
  async proceed(id: string) {
    const a = await this.mine(id);
    if (!a) return fail('application not found');
    if (!PENDING.includes(a.status)) return fail('this application is closed');
    a.proceedWithoutLoan = true;
    this.note(a.leadId, 'Customer chose to go ahead without waiting for the loan decision.');
    return ok(undefined);
  }
  async leadLoans(leadId: string) {
    const uid = await this.auth.currentUserId();
    const lead = fakeLeads.get(leadId);
    if (
      !lead ||
      !fakeCompanies.members.some((m) => m.companyId === lead.companyId && m.profileId === uid)
    )
      return [];
    return [...fakeLoans.apps.values()]
      .filter((a) => a.leadId === leadId)
      .map((a) => ({
        id: a.id,
        lender: a.lender,
        productName: a.productName,
        status: a.status,
        statusChangedAt: a.statusChangedAt,
        proceedWithoutLoan: a.proceedWithoutLoan,
      }));
  }
  async queue() {
    if (!(await this.admin())) return [];
    return [...fakeLoans.apps.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({
        id: a.id,
        customer: fakeState.accounts.get(a.ownerId)?.fullName ?? 'Customer',
        lender: a.lender,
        productName: a.productName,
        loanCentavos: a.loanCentavos,
        termYears: a.termYears,
        status: a.status,
        statusChangedAt: a.statusChangedAt,
        createdAt: a.createdAt,
        hasLead: Boolean(a.leadId),
      }));
  }
  async loanPackage(id: string): Promise<LoanPackage | null> {
    if (!(await this.admin())) return null;
    const a = fakeLoans.apps.get(id);
    if (!a) return null;
    const acc = fakeState.accounts.get(a.ownerId);
    const prof = [...fakeRequests.profiles.values()].find((p) => p.ownerId === a.ownerId);
    const lead = a.leadId ? fakeLeads.get(a.leadId) : null;
    return {
      ...a,
      purged: a.purged,
      contact: {
        name: acc?.fullName ?? null,
        phone: acc?.phone ?? null,
        email: acc?.email ?? null,
      },
      property: {
        address: prof?.address ?? null,
        barangay: prof?.barangay ?? null,
        city: prof?.city ?? null,
        province: prof?.province ?? null,
        propertyType: prof?.propertyType ?? null,
      },
      requiredDocuments: a.requiredDocuments,
      lenderContact: fakeLoans.products.get(a.productId)?.lenderContact ?? null,
      company: lead ? (fakeCompanies.companies.get(lead.companyId)?.legalName ?? null) : null,
    };
  }
  async setStatus(id: string, status: LoanStatus, note: string) {
    if (!(await this.admin())) return fail('admins only');
    const a = fakeLoans.apps.get(id);
    if (!a) return fail('application not found');
    if (!NEXT_STATUS[a.status].includes(status))
      return fail(`cannot move from ${a.status} to ${status}`);
    if ((status === 'declined' || status === 'withdrawn') && note.trim().length < 3)
      return fail('add a short note for the customer');
    Object.assign(a, {
      status,
      statusNote: note.trim() || null,
      statusChangedAt: new Date().toISOString(),
      closedAt: PENDING.includes(status) ? null : new Date().toISOString(),
    });
    this.note(a.leadId, `Loan application ${status}.`);
    return ok(undefined);
  }
}

export function getFinanceService(): FinanceService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeFinance() : d === 'supabase' ? new SupabaseFinance() : null;
}
