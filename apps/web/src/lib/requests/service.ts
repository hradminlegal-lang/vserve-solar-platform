import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { fakeDetail } from '../crm/lead-fake';
import { STAGES } from '../crm/stages';
import { fakeAcceptProposal, fakeQuotes } from '../quotes/service';
import type { ProposalSnapshot } from '../quotes/snapshot';
import type { StartProfile } from '../start/draft';
import { createSupabaseServerClient } from '../supabase/server';
import type {
  LeadCard,
  MarketplaceSettings,
  OpenCustomer,
  PublicReviews,
  RequestCompany,
  RequestDetail,
  RequestSummary,
  Review,
  ReviewInput,
  SolarProfile,
  SolarProfileInput,
  TakeBlock,
} from './types';
import { placesLeft } from './types';

export type RR<T = void> = { ok: true; value: T } | { ok: false; message: string };
export interface RequestProposal {
  state: 'ok' | 'not_found';
  requestId?: string;
  status?: 'sent' | 'accepted' | 'withdrawn' | 'expired';
  expiresAt?: string;
  snapshot?: ProposalSnapshot;
  accepted?: { option: number; name: string; at: string } | null;
}

export interface RequestService {
  // customer
  solarProfile(): Promise<SolarProfile | null>;
  saveSolarProfile(p: SolarProfileInput): Promise<RR>;
  /** The first answers from the customer sign-up. Fills those fields and leaves the rest alone. */
  saveStart(p: StartProfile): Promise<RR>;
  /** Test stand-in only, until the satellite roof check (prompt 06) exists. */
  devRoofCheck?(): Promise<RR>;
  myRequests(): Promise<RequestSummary[]>;
  /** onBoard: city, use and budget show in the marketplace, and checked companies can take a free place. */
  createRequest(notes: string, onBoard: boolean): Promise<RR<string>>;
  /** Asks one company the customer chose. Returns the request. */
  askCompany(slug: string, notes: string): Promise<RR<string>>;
  /** VServe asks more companies, up to 3 in all. Returns how many were asked. */
  fill(id: string): Promise<RR<number>>;
  setBoard(id: string, on: boolean): Promise<RR>;
  request(id: string): Promise<RequestDetail | null>;
  cancelRequest(id: string): Promise<RR>;
  proposal(proposalId: string): Promise<RequestProposal>;
  acceptProposal(
    proposalId: string,
    option: number,
    name: string,
    terms: boolean,
    ip: string | null,
    ua: string | null,
  ): Promise<RR>;
  submitReview(inviteId: string, r: ReviewInput): Promise<RR>;
  // company
  marketplace(companyId: string): Promise<MarketplaceSettings>;
  saveMarketplace(companyId: string, accepting: boolean, capacity: number | null): Promise<RR>;
  cards(companyId: string): Promise<LeadCard[]>;
  respond(inviteId: string, accept: boolean, reason: string): Promise<RR<string | null>>;
  /** Customers who chose to be shown. With a company: its card and why it can or cannot take them. */
  openCustomers(q: {
    companyId?: string;
    city?: string;
    id?: string;
    page?: number;
  }): Promise<OpenCustomer[]>;
  /** Takes a free place for 1 credit. Returns the lead. */
  take(requestId: string, companyId: string): Promise<RR<string>>;
  companyReviews(companyId: string): Promise<Review[]>;
  reply(reviewId: string, text: string): Promise<RR>;
  // VServe admin
  creditOverview(): Promise<
    { companyId: string; slug: string; name: string; level: string; balance: number }[]
  >;
  grantCredits(companyId: string, delta: number, note: string): Promise<RR<number>>;
  reviewQueue(): Promise<Review[]>;
  moderate(reviewId: string, publish: boolean, note: string): Promise<RR>;
  // public
  publicReviews(slug: string): Promise<PublicReviews>;
}

const MESSAGES: Record<string, string> = {
  'sign in first': 'Sign in first.',
  'agree to the privacy notice first': 'Agree to the privacy notice first.',
  'complete your solar profile first': 'Complete your solar profile first.',
  'you already have an open request': 'You already have an open request.',
  'request not found': 'That request was not found.',
  'this request is closed': 'This request is closed.',
  'only the owner, an admin or sales can answer requests':
    'Only the owner, an admin or sales can answer requests.',
  'this request is no longer open':
    'This request is no longer open: it expired, was taken back, or was already answered.',
  'no lead credits left': 'You have no lead credits left. Ask VServe for more.',
  'admins only': 'VServe admins only.',
  'credits must be between -1000 and 1000': 'Enter a number from -1000 to 1000 (not 0).',
  'write a note': 'Write a short note.',
  'company not found': 'That company was not found.',
  'proposal not found': 'That proposal was not found.',
  'you already chose a proposal': 'You already chose a proposal for this request.',
  'already accepted': 'This proposal was already accepted.',
  'this proposal was replaced': 'The company sent a newer version of this proposal.',
  'proposal expired': 'This proposal has expired. Ask the company for a new one.',
  'accept the terms': 'Tick the box to accept the terms.',
  'type your full name': 'Type your full name.',
  'choose a package': 'Choose a package.',
  'review not found': 'That review was not found.',
  'reviews are not open for this job': 'Reviews open 14 days after your system is commissioned.',
  'choose 1 to 5 stars': 'Choose 1 to 5 stars.',
  'write 20 to 2000 characters': 'Write 20 to 2,000 characters.',
  'give a reason': 'Give a reason (at least 5 characters).',
  'only the owner or an admin can reply': 'Only the owner or an admin can reply.',
  'reply after the review is published': 'You can reply once the review is published.',
  'you already replied': 'You already replied to this review.',
  'write a reply': 'Write a reply.',
  'this is your own company': 'This is your own company.',
  'this is your own request': 'This is your own request.',
  'this is a sample': 'This is a sample. It shows how the marketplace looks.',
  'this company takes no new customers now':
    'This company takes no new customers now. Choose another one.',
  'this company does not work in your city':
    'This company does not work in your city. Choose another one.',
  'you already asked this company': 'You already asked this company.',
  'three companies already have your request':
    'Three companies already have your request. That is the most.',
  'three companies already have this customer': 'Three companies already have this customer.',
  'this city is not in your area':
    'This city is not on your profile. Add it in Settings if you work there.',
  'you already have this customer': 'You already have this customer.',
  'VServe checks your company first': 'VServe checks your company first.',
  'only solar installers can take a customer': 'Only checked solar installers can take a customer.',
};
const friendly = (m: string | undefined) => {
  if (m && MESSAGES[m]) return MESSAGES[m]!;
  if (m?.startsWith('profile incomplete: ')) return `Your profile still needs: ${m.slice(20)}.`;
  return 'Something went wrong. Try again.';
};
const ok = <T>(value: T): RR<T> => ({ ok: true, value });
const fail = (m: string): RR<never> => ({ ok: false, message: friendly(m) });
type Row = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const avg = (a: number[] | null | undefined) =>
  a && a.length ? a.reduce((x, y) => x + Number(y), 0) / a.length : 0;

const readCard = (r: Row): LeadCard => ({
  inviteId: r.invite_id as string,
  status: r.status as LeadCard['status'],
  requestStatus: r.request_status as LeadCard['requestStatus'],
  offeredAt: r.offered_at as string,
  expiresAt: r.expires_at as string,
  leadId: (r.lead_id as string | null) ?? null,
  card: r.card as LeadCard['card'],
  reasons: r.reasons as LeadCard['reasons'],
});
const readReview = (r: Row): Review => ({
  id: r.id as string,
  companyName: ((r.companies as Row | null)?.legal_name as string | undefined) ?? undefined,
  rating: Number(r.rating),
  body: r.body as string,
  reviewer: 'Customer',
  status: r.status as Review['status'],
  flags: (r.flags as string[]) ?? [],
  systemKwp: num(r.system_kwp),
  billBeforeCentavos: num(r.bill_before_centavos),
  billAfterCentavos: num(r.bill_after_centavos),
  reply: (r.reply as string | null) ?? null,
  createdAt: r.created_at as string,
  bought: Boolean(r.order_id),
});

class SupabaseRequests implements RequestService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async rpc(fn: string, args: Row): Promise<RR<unknown>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : ok(data);
  }
  private async uid() {
    const { data } = await (await this.db()).auth.getUser();
    return data.user?.id ?? null;
  }

  async solarProfile(): Promise<SolarProfile | null> {
    const db = await this.db();
    const uid = await this.uid();
    if (!uid) return null;
    const { data: p } = await db
      .from('customer_profiles')
      .select('*, lat:profile_lat, lng:profile_lng')
      .eq('owner_id', uid)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!p) return null;
    const [rc, missing] = await Promise.all([
      db
        .from('roof_checks')
        .select('*')
        .eq('customer_profile_id', p.id)
        .order('fetched_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      db.rpc('profile_missing', { p_profile: p.id }),
    ]);
    const goals = (p.goals ?? {}) as Row;
    return {
      id: p.id,
      address: p.address ?? '',
      barangay: p.barangay ?? '',
      city: p.city ?? '',
      province: p.province ?? '',
      lat: Number(p.lat ?? 0),
      lng: Number(p.lng ?? 0),
      propertyType: p.property_type ?? 'house',
      roofType: p.roof_type ?? 'metal',
      utility: p.utility ?? '',
      monthlyKwh: Math.round(avg(p.monthly_kwh)),
      goal: (goals.goal as SolarProfile['goal']) ?? 'save',
      timelineMonths: num(goals.timeline_months),
      budgetCentavos: Number(p.budget_centavos ?? 0),
      financingInterest: Boolean(p.financing_interest),
      roofCheck: rc.data
        ? {
            source: rc.data.source,
            estKwp: num(rc.data.est_kwp),
            maxPanels: num(rc.data.max_panels),
            estAnnualKwh: num(rc.data.est_annual_kwh),
            imageryQuality: rc.data.imagery_quality,
          }
        : null,
      missing: (missing.data as string[] | null) ?? [],
    };
  }
  /** The caller's latest profile row, for updates that must keep what is already there. */
  private async profileRow(db: SupabaseClient, uid: string) {
    const { data } = await db
      .from('customer_profiles')
      .select('id, goals')
      .eq('owner_id', uid)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return data as { id: string; goals: Row | null } | null;
  }
  private async writeProfile(row: Row, goals: Row): Promise<RR> {
    const db = await this.db();
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    const existing = await this.profileRow(db, uid);
    // `goals` also holds saved calculator results, so merge instead of replacing it.
    const full = { ...row, goals: { ...(existing?.goals ?? {}), ...goals } };
    const { error } = existing
      ? await db.from('customer_profiles').update(full).eq('id', existing.id)
      : await db.from('customer_profiles').insert({ ...full, owner_id: uid });
    return error
      ? { ok: false, message: 'Could not save your profile. Try again.' }
      : ok(undefined);
  }
  async saveSolarProfile(i: SolarProfileInput): Promise<RR> {
    return this.writeProfile(
      {
        address: i.address,
        barangay: i.barangay || null,
        city: i.city,
        province: i.province || null,
        location: `SRID=4326;POINT(${i.lng} ${i.lat})`,
        property_type: i.propertyType,
        roof_type: i.roofType,
        utility: i.utility || null,
        monthly_kwh: [i.monthlyKwh],
        budget_centavos: i.budgetCentavos,
        financing_interest: i.financingInterest,
      },
      { goal: i.goal, timeline_months: i.timelineMonths },
    );
  }
  async saveStart(i: StartProfile): Promise<RR> {
    return this.writeProfile(
      {
        city: i.city,
        property_type: i.propertyType,
        ...(i.roofType ? { roof_type: i.roofType } : {}),
        monthly_kwh: [i.monthlyKwh],
      },
      { goal: i.goal, timeline_months: i.timelineMonths },
    );
  }
  async myRequests(): Promise<RequestSummary[]> {
    const uid = await this.uid();
    if (!uid) return [];
    const { data } = await (await this.db())
      .from('proposal_requests')
      .select('id, status, city, created_at, request_invites(status)')
      .eq('owner_id', uid)
      .order('created_at', { ascending: false });
    return (data ?? []).map((r) => {
      const inv = (r.request_invites as { status: string }[]) ?? [];
      return {
        id: r.id,
        status: r.status,
        city: r.city,
        createdAt: r.created_at,
        invites: inv.length,
        accepted: inv.filter((i) => i.status === 'accepted').length,
      };
    });
  }
  async createRequest(notes: string, onBoard: boolean): Promise<RR<string>> {
    const r = await this.rpc('ask_for_offers', { p_notes: notes, p_board: onBoard });
    return r.ok ? ok(r.value as string) : r;
  }
  async askCompany(slug: string, notes: string): Promise<RR<string>> {
    const { data: c } = await (await this.db())
      .from('companies_public')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!c) return fail('company not found');
    const r = await this.rpc('ask_company', { p_company: c.id, p_notes: notes });
    return r.ok ? ok(r.value as string) : r;
  }
  async fill(id: string): Promise<RR<number>> {
    const r = await this.rpc('fill_request', { p_request: id });
    return r.ok ? ok(Number(r.value)) : r;
  }
  async setBoard(id: string, on: boolean): Promise<RR> {
    const r = await this.rpc('set_request_board', { p_request: id, p_on: on });
    return r.ok ? ok(undefined) : r;
  }
  async openCustomers(q: {
    companyId?: string;
    city?: string;
    id?: string;
    page?: number;
  }): Promise<OpenCustomer[]> {
    const r = await this.rpc('market_customers', {
      p_company: q.companyId ?? null,
      p_id: q.id ?? null,
      p_city: q.city ?? null,
      p_limit: 20,
      p_offset: (q.page ?? 0) * 20,
    });
    return ((r.ok ? (r.value as Row[] | null) : null) ?? []).map((x) => ({
      id: x.id as string,
      city: x.city as string,
      avgMonthlyKwh: num(x.avg_monthly_kwh),
      budgetCentavos: num(x.budget_centavos),
      placesLeft: Number(x.places_left),
      sample: Boolean(x.sample),
      card: (x.card as OpenCustomer['card']) ?? null,
      blocked: (x.blocked as TakeBlock | null) ?? null,
      leadId: (x.lead_id as string | null) ?? null,
    }));
  }
  async take(requestId: string, companyId: string): Promise<RR<string>> {
    const r = await this.rpc('take_open_request', { p_request: requestId, p_company: companyId });
    return r.ok ? ok(r.value as string) : r;
  }
  async request(id: string): Promise<RequestDetail | null> {
    const db = await this.db();
    const { data: r } = await db.from('proposal_requests').select('*').eq('id', id).maybeSingle();
    if (!r) return null;
    const { data: rows } = await db.rpc('request_proposals', { p_request: id });
    const companies: RequestCompany[] = await Promise.all(
      ((rows as Row[] | null) ?? []).map(async (x) => {
        let review: RequestCompany['review'] = null;
        if (x.completed_at) {
          const { data: w } = await db.rpc('review_window', { p_invite: x.invite_id });
          const ww = (w as Row[] | null)?.[0];
          if (ww)
            review = {
              opensAt: ww.opens_at as string,
              closesAt: ww.closes_at as string,
              canReview: Boolean(ww.can_review),
            };
        }
        return {
          inviteId: x.invite_id as string,
          inviteStatus: x.invite_status as RequestCompany['inviteStatus'],
          companyName: x.company_name as string,
          companySlug: x.company_slug as string,
          level: x.level as string,
          ratingAvg: num(x.rating_avg),
          ratingCount: Number(x.rating_count ?? 0),
          proposalId: (x.proposal_id as string | null) ?? null,
          proposalStatus: (x.proposal_status as RequestCompany['proposalStatus']) ?? null,
          snapshot: (x.snapshot as ProposalSnapshot | null) ?? null,
          completedAt: (x.completed_at as string | null) ?? null,
          review,
        };
      }),
    );
    const card = r.card as Row;
    return {
      id: r.id,
      status: r.status,
      city: r.city,
      createdAt: r.created_at,
      notes: r.notes,
      acceptedProposalId: r.accepted_proposal_id,
      avgMonthlyKwh: Number(card.avg_monthly_kwh ?? 0),
      companies,
      onBoard: Boolean(r.on_board),
      handPicked: Boolean(r.hand_picked),
    };
  }
  async cancelRequest(id: string): Promise<RR> {
    const r = await this.rpc('cancel_proposal_request', { p_request: id });
    return r.ok ? ok(undefined) : r;
  }
  async proposal(proposalId: string): Promise<RequestProposal> {
    const { data } = await (
      await this.db()
    ).rpc('get_request_proposal', { p_proposal: proposalId });
    const d = (data ?? { state: 'not_found' }) as Row;
    if (d.state !== 'ok') return { state: 'not_found' };
    return {
      state: 'ok',
      requestId: d.request_id as string,
      status: d.status as RequestProposal['status'],
      expiresAt: d.expires_at as string,
      snapshot: d.snapshot as ProposalSnapshot,
      accepted: (d.accepted as RequestProposal['accepted']) ?? null,
    };
  }
  async acceptProposal(
    proposalId: string,
    option: number,
    name: string,
    terms: boolean,
    ip: string | null,
    ua: string | null,
  ): Promise<RR> {
    const r = await this.rpc('accept_request_proposal', {
      p_proposal: proposalId,
      p_option: option,
      p_name: name,
      p_terms: terms,
      p_ip: ip,
      p_user_agent: ua,
    });
    return r.ok ? ok(undefined) : r;
  }
  async submitReview(inviteId: string, v: ReviewInput): Promise<RR> {
    const r = await this.rpc('submit_review', {
      p_invite: inviteId,
      p_rating: v.rating,
      p_body: v.body,
      p_kwp: v.systemKwp,
      p_bill_before: v.billBeforeCentavos,
      p_bill_after: v.billAfterCentavos,
    });
    return r.ok ? ok(undefined) : r;
  }
  async marketplace(companyId: string): Promise<MarketplaceSettings> {
    const db = await this.db();
    const [m, b, l] = await Promise.all([
      db.from('company_marketplace').select('*').eq('company_id', companyId).maybeSingle(),
      db.from('lead_credit_balances').select('balance').eq('company_id', companyId).maybeSingle(),
      db
        .from('lead_credits')
        .select('delta, reason, note, created_at')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);
    return {
      accepting: m.data?.accepting ?? true,
      monthlyCapacity: m.data?.monthly_capacity ?? null,
      credits: Number(b.data?.balance ?? 0),
      ledger: (l.data ?? []).map((x) => ({
        delta: x.delta,
        reason: x.reason,
        note: x.note,
        at: x.created_at,
      })),
    };
  }
  async saveMarketplace(
    companyId: string,
    accepting: boolean,
    capacity: number | null,
  ): Promise<RR> {
    const { error } = await (await this.db())
      .from('company_marketplace')
      .upsert({ company_id: companyId, accepting, monthly_capacity: capacity });
    return error
      ? { ok: false, message: 'Only the owner or an admin can change this.' }
      : ok(undefined);
  }
  async cards(companyId: string): Promise<LeadCard[]> {
    const { data } = await (await this.db()).rpc('my_request_invites', { p_company: companyId });
    return ((data as Row[] | null) ?? []).map(readCard);
  }
  async respond(inviteId: string, accept: boolean, reason: string): Promise<RR<string | null>> {
    const r = await this.rpc('respond_request_invite', {
      p_invite: inviteId,
      p_accept: accept,
      p_reason: reason,
    });
    return r.ok ? ok((r.value as string | null) ?? null) : r;
  }
  async companyReviews(companyId: string): Promise<Review[]> {
    const { data } = await (await this.db())
      .from('reviews')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    return (data ?? []).map(readReview);
  }
  async reply(reviewId: string, text: string): Promise<RR> {
    const r = await this.rpc('reply_review', { p_review: reviewId, p_text: text });
    return r.ok ? ok(undefined) : r;
  }
  async creditOverview() {
    const { data } = await (await this.db())
      .from('companies')
      .select('id, slug, legal_name, trade_name, verification_level, lead_credit_balances(balance)')
      .in('type', ['installer', 'epc'])
      .order('legal_name');
    return (data ?? []).map((c) => ({
      companyId: c.id,
      slug: c.slug,
      name: c.trade_name ?? c.legal_name,
      level: c.verification_level,
      balance: Number(
        (c.lead_credit_balances as unknown as { balance: number } | null)?.balance ?? 0,
      ),
    }));
  }
  async grantCredits(companyId: string, delta: number, note: string): Promise<RR<number>> {
    const r = await this.rpc('grant_lead_credits', {
      p_company: companyId,
      p_delta: delta,
      p_note: note,
    });
    return r.ok ? ok(Number(r.value)) : r;
  }
  async reviewQueue(): Promise<Review[]> {
    const { data } = await (await this.db())
      .from('reviews')
      .select('*, companies(legal_name)')
      .eq('status', 'pending')
      .order('created_at');
    return (data ?? []).map(readReview);
  }
  async moderate(reviewId: string, publish: boolean, note: string): Promise<RR> {
    const r = await this.rpc('moderate_review', {
      p_review: reviewId,
      p_publish: publish,
      p_note: note,
    });
    return r.ok ? ok(undefined) : r;
  }
  async publicReviews(slug: string): Promise<PublicReviews> {
    const { data } = await (await this.db()).rpc('company_reviews', { p_slug: slug });
    const rows = (data as Row[] | null) ?? [];
    return {
      items: rows.map((r) => ({
        rating: Number(r.rating),
        body: r.body as string,
        reviewer: r.reviewer as string,
        createdAt: r.created_at as string,
        systemKwp: num(r.system_kwp),
        reply: (r.reply as string | null) ?? null,
        bought: Boolean(r.bought),
      })),
      removed: Number(rows[0]?.removed ?? 0),
    };
  }
}

// ================================================================ local test stand-in
interface FProfile extends SolarProfileInput {
  id: string;
  ownerId: string;
  roofCheck: SolarProfile['roofCheck'];
}
interface FRequest {
  id: string;
  ownerId: string;
  profileId: string;
  status: RequestDetail['status'];
  city: string;
  card: LeadCard['card'];
  notes: string | null;
  acceptedProposalId: string | null;
  createdAt: string;
  onBoard: boolean;
  handPicked: boolean;
}
interface FInvite {
  id: string;
  requestId: string;
  companyId: string;
  slot: number;
  replaces: string | null;
  status: LeadCard['status'];
  rank: number;
  reasons: LeadCard['reasons'];
  offeredAt: string;
  expiresAt: string;
  respondedAt: string | null;
  leadId: string | null;
  completedAt: string | null;
}
interface FReview extends Review {
  companyId: string;
  /** One of these two: a finished solar job, or a delivered shop order. */
  inviteId: string | null;
  orderId?: string;
  reviewerId: string;
}
interface RStore {
  profiles: Map<string, FProfile>;
  requests: Map<string, FRequest>;
  invites: Map<string, FInvite>;
  market: Map<string, { accepting: boolean; monthlyCapacity: number | null }>;
  balances: Map<string, number>;
  ledger: {
    companyId: string;
    delta: number;
    reason: string;
    note: string | null;
    at: string;
    inviteId: string | null;
  }[];
  reviews: Map<string, FReview>;
}
const g = globalThis as unknown as { __vsFakeRequests?: RStore };
export const fakeRequests: RStore = (g.__vsFakeRequests ??= {
  profiles: new Map(),
  requests: new Map(),
  invites: new Map(),
  market: new Map(),
  balances: new Map(),
  ledger: [],
  reviews: new Map(),
});
const LEVEL_RANK: Record<string, number> = { pro: 3, verified: 2, basic: 1, unverified: 0 };
const STARTER = 5;
const DAY = 86_400_000;

/** Starter credits, once, for companies at Basic or above (the database does this on level change). */
function ensureStarter(companyId: string) {
  const c = fakeCompanies.companies.get(companyId);
  if (!c || c.verificationLevel === 'unverified') return;
  if (fakeRequests.ledger.some((l) => l.companyId === companyId && l.reason === 'starter')) return;
  fakeRequests.balances.set(companyId, (fakeRequests.balances.get(companyId) ?? 0) + STARTER);
  fakeRequests.ledger.push({
    companyId,
    delta: STARTER,
    reason: 'starter',
    note: 'Welcome credits',
    at: new Date().toISOString(),
    inviteId: null,
  });
}

class FakeRequests implements RequestService {
  private auth = new FakeAccountService();
  private async uid() {
    return this.auth.currentUserId();
  }
  private async role(companyId: string) {
    const uid = await this.uid();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async isAdmin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  private missing(p: FProfile, ownerId: string) {
    const a = fakeState.accounts.get(ownerId);
    return [
      p.address.trim().length < 5 || !p.city ? 'address' : null,
      !p.lat || !p.lng ? 'map pin' : null,
      !p.roofType ? 'roof type' : null,
      !(p.monthlyKwh > 0) ? 'monthly kWh' : null,
      !p.goal ? 'goal' : null,
      p.budgetCentavos === null ? 'budget' : null,
      !p.roofCheck ? 'roof check' : null,
      !a?.fullName || !a.phone ? 'name and mobile number' : null,
    ].filter((x): x is string => Boolean(x));
  }
  /** Mirrors requests_tick and the Commissioned trigger, run lazily on each read. */
  private tick() {
    const now = Date.now();
    for (const i of [...fakeRequests.invites.values()]) {
      if (i.status === 'offered' && Date.parse(i.expiresAt) < now) {
        i.status = 'expired';
        if (!i.replaces && fakeRequests.requests.get(i.requestId)?.status === 'open')
          this.offer(i.requestId, i.slot, i.id);
      }
      if (i.status === 'accepted' && i.leadId && !i.completedAt) {
        const l = fakeLeads.get(i.leadId);
        if (l && l.stage !== 'lost' && STAGES.indexOf(l.stage) >= STAGES.indexOf('commissioned'))
          i.completedAt = new Date().toISOString();
      }
    }
  }
  private ranked(requestId: string) {
    const r = fakeRequests.requests.get(requestId)!;
    const invited = new Set(
      [...fakeRequests.invites.values()]
        .filter((i) => i.requestId === requestId)
        .map((i) => i.companyId),
    );
    return [...fakeCompanies.companies.values()]
      .filter((c) => c.type === 'installer' || c.type === 'epc')
      .filter((c) => c.verificationLevel !== 'unverified')
      .filter((c) => fakeRequests.market.get(c.id)?.accepting ?? true)
      .filter((c) => {
        const cap = fakeRequests.market.get(c.id)?.monthlyCapacity;
        if (!cap) return true;
        const month = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);
        const used = [...fakeRequests.invites.values()].filter(
          (i) =>
            i.companyId === c.id &&
            i.status === 'accepted' &&
            i.respondedAt &&
            new Date(Date.parse(i.respondedAt) + 8 * 3_600_000).toISOString().slice(0, 7) === month,
        ).length;
        return used < cap;
      })
      .filter((c) => c.cities.some((x) => x.trim().toLowerCase() === r.city.trim().toLowerCase()))
      .filter((c) => !invited.has(c.id))
      .filter(
        (c) =>
          !fakeCompanies.members.some((m) => m.companyId === c.id && m.profileId === r.ownerId),
      )
      .sort((a, b) => LEVEL_RANK[b.verificationLevel]! - LEVEL_RANK[a.verificationLevel]!);
  }
  private left(requestId: string) {
    const now = Date.now();
    return placesLeft(
      [...fakeRequests.invites.values()]
        .filter((i) => i.requestId === requestId)
        .map((i) => ({
          inviteStatus:
            i.status === 'offered' && Date.parse(i.expiresAt) < now ? 'expired' : i.status,
        })),
    );
  }
  private offer(requestId: string, slot: number, replaces: string | null, chosen?: string) {
    const r = fakeRequests.requests.get(requestId)!;
    if (!chosen && (r.handPicked || this.left(requestId) === 0)) return null;
    const c = chosen ? fakeCompanies.companies.get(chosen) : this.ranked(requestId)[0];
    if (!c) return null;
    const id = randomUUID();
    const rank =
      [...fakeRequests.invites.values()].filter((i) => i.requestId === requestId).length + 1;
    fakeRequests.invites.set(id, {
      id,
      requestId,
      companyId: c.id,
      slot,
      replaces,
      status: 'offered',
      rank,
      reasons: {
        level: c.verificationLevel,
        ...(chosen ? { chosen: true } : {}),
        rating: 4,
        reviews: 0,
        response_hours: null,
        distance_km: null,
        area: 'city',
      },
      offeredAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + DAY).toISOString(),
      respondedAt: null,
      leadId: null,
      completedAt: null,
    });
    return id;
  }

  async solarProfile(): Promise<SolarProfile | null> {
    const uid = await this.uid();
    const p = [...fakeRequests.profiles.values()].find((x) => x.ownerId === uid);
    if (!p || !uid) return null;
    const { ownerId: _o, ...rest } = p;
    void _o;
    return { ...rest, missing: this.missing(p, uid) };
  }
  async saveSolarProfile(i: SolarProfileInput): Promise<RR> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    const p = [...fakeRequests.profiles.values()].find((x) => x.ownerId === uid);
    const id = p?.id ?? randomUUID();
    fakeRequests.profiles.set(id, { ...i, id, ownerId: uid, roofCheck: p?.roofCheck ?? null });
    return ok(undefined);
  }
  async saveStart(i: StartProfile): Promise<RR> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    const p = [...fakeRequests.profiles.values()].find((x) => x.ownerId === uid);
    const id = p?.id ?? randomUUID();
    const base = { address: '', barangay: '', province: '', lat: 0, lng: 0, utility: '' };
    fakeRequests.profiles.set(id, {
      ...base,
      budgetCentavos: null as unknown as number,
      financingInterest: false,
      roofCheck: null,
      ...p,
      id,
      ownerId: uid,
      ...i,
      roofType: (i.roofType ?? p?.roofType ?? null) as SolarProfileInput['roofType'],
    });
    return ok(undefined);
  }
  async devRoofCheck(): Promise<RR> {
    const uid = await this.uid();
    const p = [...fakeRequests.profiles.values()].find((x) => x.ownerId === uid);
    if (!p) return { ok: false, message: 'Save your profile first.' };
    p.roofCheck = {
      source: 'solar_api',
      estKwp: 10.8,
      maxPanels: 18,
      estAnnualKwh: 14000,
      imageryQuality: 'MEDIUM',
    };
    return ok(undefined);
  }
  async myRequests(): Promise<RequestSummary[]> {
    const uid = await this.uid();
    this.tick();
    return [...fakeRequests.requests.values()]
      .filter((r) => r.ownerId === uid)
      .reverse()
      .map((r) => {
        const inv = [...fakeRequests.invites.values()].filter((i) => i.requestId === r.id);
        return {
          id: r.id,
          status: r.status,
          city: r.city,
          createdAt: r.createdAt,
          invites: inv.length,
          accepted: inv.filter((i) => i.status === 'accepted').length,
        };
      });
  }
  async createRequest(notes: string, onBoard: boolean): Promise<RR<string>> {
    const made = await this.newRequest(notes, onBoard, false);
    if (made.ok) for (let s = 1; s <= 3; s++) if (!this.offer(made.value, s, null)) break;
    return made;
  }
  async askCompany(slug: string, notes: string): Promise<RR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    if (!c || c.type === 'distributor' || c.verificationLevel === 'unverified')
      return fail('company not found');
    if (fakeCompanies.members.some((m) => m.companyId === c.id && m.profileId === uid))
      return fail('this is your own company');
    if (fakeRequests.market.get(c.id)?.accepting === false)
      return fail('this company takes no new customers now');
    let r = [...fakeRequests.requests.values()].find(
      (x) => x.ownerId === uid && x.status === 'open',
    );
    const city =
      r?.city ?? [...fakeRequests.profiles.values()].find((x) => x.ownerId === uid)?.city;
    if (city && !c.cities.some((x) => x.toLowerCase() === city.trim().toLowerCase()))
      return fail('this company does not work in your city');
    if (!r) {
      const made = await this.newRequest(notes, false, true);
      if (!made.ok) return made;
      r = fakeRequests.requests.get(made.value)!;
    } else if (
      [...fakeRequests.invites.values()].some((i) => i.requestId === r!.id && i.companyId === c.id)
    )
      return fail('you already asked this company');
    else if (this.left(r.id) === 0) return fail('three companies already have your request');
    this.offer(r.id, 1, null, c.id);
    return ok(r.id);
  }
  async fill(id: string): Promise<RR<number>> {
    const r = fakeRequests.requests.get(id);
    if (!r || r.ownerId !== (await this.uid())) return fail('request not found');
    if (r.status !== 'open') return fail('this request is closed');
    r.handPicked = false;
    let n = 0;
    while (this.left(id) > 0 && this.offer(id, 1, null)) n++;
    return ok(n);
  }
  async setBoard(id: string, on: boolean): Promise<RR> {
    const r = fakeRequests.requests.get(id);
    if (!r || r.status !== 'open' || r.ownerId !== (await this.uid()))
      return fail('request not found');
    r.onBoard = on;
    return ok(undefined);
  }
  async openCustomers(q: { companyId?: string; city?: string; id?: string; page?: number }) {
    this.tick();
    const uid = await this.uid();
    const c = q.companyId ? fakeCompanies.companies.get(q.companyId) : undefined;
    const role = q.companyId ? await this.role(q.companyId) : null;
    return [...fakeRequests.requests.values()]
      .filter(
        (r) =>
          r.status === 'open' &&
          r.onBoard &&
          (!q.id || r.id === q.id) &&
          r.city.toLowerCase().includes((q.city ?? '').trim().toLowerCase()),
      )
      .reverse()
      .map((r): OpenCustomer => {
        const mine = [...fakeRequests.invites.values()].find(
          (i) => i.requestId === r.id && i.companyId === c?.id,
        );
        const left = this.left(r.id);
        const blocked: TakeBlock | null = !uid
          ? 'sign_in'
          : !c || !role
            ? 'not_company'
            : c.type === 'distributor'
              ? 'not_installer'
              : c.verificationLevel === 'unverified'
                ? 'not_checked'
                : r.ownerId === uid
                  ? 'own'
                  : mine?.status === 'accepted'
                    ? 'have'
                    : !['owner', 'admin', 'sales'].includes(role)
                      ? 'role'
                      : left === 0 && mine?.status !== 'offered'
                        ? 'full'
                        : !c.cities.some((x) => x.toLowerCase() === r.city.toLowerCase())
                          ? 'area'
                          : null;
        return {
          id: r.id,
          city: r.city,
          avgMonthlyKwh: r.card.avg_monthly_kwh,
          budgetCentavos: r.card.budget_centavos,
          placesLeft: left,
          sample: false,
          card:
            blocked === null || ['have', 'role', 'full', 'area'].includes(blocked) ? r.card : null,
          blocked,
          leadId: mine?.leadId ?? null,
        };
      });
  }
  async take(requestId: string, companyId: string): Promise<RR<string>> {
    const [x] = await this.openCustomers({ companyId, id: requestId });
    if (!x) return fail('this request is no longer open');
    if (x.blocked)
      return fail(
        {
          sign_in: 'sign in first',
          not_company: 'only solar installers can take a customer',
          not_installer: 'only solar installers can take a customer',
          not_checked: 'VServe checks your company first',
          sample: 'this is a sample',
          own: 'this is your own request',
          have: 'you already have this customer',
          closed: 'this request is no longer open',
          role: 'only the owner, an admin or sales can answer requests',
          full: 'three companies already have this customer',
          area: 'this city is not in your area',
        }[x.blocked],
      );
    const i = [...fakeRequests.invites.values()].find(
      (v) => v.requestId === requestId && v.companyId === companyId,
    );
    if (i) {
      i.status = 'offered';
      i.expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    }
    const id = i?.id ?? this.offer(requestId, 1, null, companyId)!;
    const res = await this.respond(id, true, '');
    if (!res.ok) {
      if (!i) fakeRequests.invites.delete(id);
      return res;
    }
    return ok(res.value!);
  }
  private async newRequest(
    notes: string,
    onBoard: boolean,
    handPicked: boolean,
  ): Promise<RR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    if (!fakeState.accounts.get(uid)?.privacyConsentAt)
      return fail('agree to the privacy notice first');
    const p = [...fakeRequests.profiles.values()].find((x) => x.ownerId === uid);
    if (!p) return fail('complete your solar profile first');
    const missing = this.missing(p, uid);
    if (missing.length) return fail(`profile incomplete: ${missing.join(', ')}`);
    if (
      [...fakeRequests.requests.values()].some((r) => r.profileId === p.id && r.status === 'open')
    )
      return fail('you already have an open request');
    const id = randomUUID();
    fakeRequests.requests.set(id, {
      id,
      ownerId: uid,
      profileId: p.id,
      status: 'open',
      city: p.city.trim(),
      card: {
        city: p.city.trim(),
        barangay: p.barangay || null,
        province: p.province || null,
        property_type: p.propertyType,
        roof_type: p.roofType,
        utility: p.utility || null,
        avg_monthly_kwh: Math.round(p.monthlyKwh),
        daytime_share_pct: null,
        goal: p.goal,
        timeline_months: p.timelineMonths,
        budget_centavos: p.budgetCentavos,
        financing_interest: p.financingInterest,
        notes: notes.trim() || null,
        roof: p.roofCheck
          ? {
              source: p.roofCheck.source,
              est_kwp: p.roofCheck.estKwp,
              max_panels: p.roofCheck.maxPanels,
              est_annual_kwh: p.roofCheck.estAnnualKwh,
            }
          : null,
      },
      notes: notes.trim() || null,
      acceptedProposalId: null,
      createdAt: new Date().toISOString(),
      onBoard,
      handPicked,
    });
    return ok(id);
  }
  async request(id: string): Promise<RequestDetail | null> {
    this.tick();
    const r = fakeRequests.requests.get(id);
    if (!r || r.ownerId !== (await this.uid())) return null;
    const invites = [...fakeRequests.invites.values()]
      .filter((i) => i.requestId === id)
      .sort((a, b) => a.slot - b.slot || a.offeredAt.localeCompare(b.offeredAt));
    return {
      id: r.id,
      status: r.status,
      city: r.city,
      createdAt: r.createdAt,
      notes: r.notes,
      acceptedProposalId: r.acceptedProposalId,
      avgMonthlyKwh: r.card.avg_monthly_kwh ?? 0,
      onBoard: r.onBoard,
      handPicked: r.handPicked,
      companies: invites.map((i) => {
        const c = fakeCompanies.companies.get(i.companyId)!;
        const p = i.leadId
          ? [...fakeQuotes.proposals.values()]
              .filter(
                (x) => x.leadId === i.leadId && (x.status === 'sent' || x.status === 'accepted'),
              )
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
          : undefined;
        const reviewed = [...fakeRequests.reviews.values()].some((v) => v.inviteId === i.id);
        const opens = i.completedAt
          ? new Date(Date.parse(i.completedAt) + 14 * DAY).toISOString()
          : null;
        const closes = i.completedAt
          ? new Date(Date.parse(i.completedAt) + 180 * DAY).toISOString()
          : null;
        const status =
          i.status === 'offered' && Date.parse(i.expiresAt) < Date.now() ? 'expired' : i.status;
        return {
          inviteId: i.id,
          inviteStatus: status,
          companyName: c.tradeName ?? c.legalName,
          companySlug: c.slug,
          level: c.verificationLevel,
          ratingAvg: null,
          ratingCount: 0,
          proposalId: p?.id ?? null,
          proposalStatus: p
            ? p.status === 'sent' && Date.parse(p.expiresAt) < Date.now()
              ? 'expired'
              : p.status
            : null,
          snapshot: p?.snapshot ?? null,
          completedAt: i.completedAt,
          review:
            opens && closes
              ? {
                  opensAt: opens,
                  closesAt: closes,
                  canReview:
                    !reviewed &&
                    Date.now() >= Date.parse(opens) &&
                    Date.now() <= Date.parse(closes),
                }
              : null,
        };
      }),
    };
  }
  async cancelRequest(id: string): Promise<RR> {
    const r = fakeRequests.requests.get(id);
    if (!r || r.ownerId !== (await this.uid())) return fail('request not found');
    if (r.status !== 'open') return fail('this request is closed');
    r.status = 'cancelled';
    for (const i of fakeRequests.invites.values())
      if (i.requestId === id && i.status === 'offered') i.status = 'withdrawn';
    return ok(undefined);
  }
  private async ownedRequestOf(proposalId: string) {
    const uid = await this.uid();
    const p = fakeQuotes.proposals.get(proposalId);
    if (!p) return null;
    const inv = [...fakeRequests.invites.values()].find((i) => i.leadId === p.leadId);
    const r = inv ? fakeRequests.requests.get(inv.requestId) : undefined;
    return r && r.ownerId === uid ? { p, r } : null;
  }
  async proposal(proposalId: string): Promise<RequestProposal> {
    const o = await this.ownedRequestOf(proposalId);
    if (!o) return { state: 'not_found' };
    const { p, r } = o;
    return {
      state: 'ok',
      requestId: r.id,
      status: p.status === 'sent' && Date.parse(p.expiresAt) < Date.now() ? 'expired' : p.status,
      expiresAt: p.expiresAt,
      snapshot: p.snapshot,
      accepted: p.accepted
        ? { option: p.accepted.option, name: p.accepted.name, at: p.accepted.at }
        : null,
    };
  }
  async acceptProposal(
    proposalId: string,
    option: number,
    name: string,
    terms: boolean,
    ip: string | null,
    ua: string | null,
  ): Promise<RR> {
    const o = await this.ownedRequestOf(proposalId);
    if (!o) return fail('proposal not found');
    if (o.r.status !== 'open') return fail('you already chose a proposal');
    const res = fakeAcceptProposal(o.p, option, name, terms, ip, ua);
    if (!res.ok) return res;
    o.r.status = 'accepted';
    o.r.acceptedProposalId = proposalId;
    for (const i of fakeRequests.invites.values())
      if (i.requestId === o.r.id && i.status === 'offered' && i.companyId !== o.p.companyId)
        i.status = 'withdrawn';
    return ok(undefined);
  }
  async submitReview(inviteId: string, v: ReviewInput): Promise<RR> {
    this.tick();
    const uid = await this.uid();
    const i = fakeRequests.invites.get(inviteId);
    const r = i ? fakeRequests.requests.get(i.requestId) : undefined;
    if (!i || !r || r.ownerId !== uid || i.status !== 'accepted') return fail('review not found');
    const open =
      i.completedAt &&
      Date.now() >= Date.parse(i.completedAt) + 14 * DAY &&
      Date.now() <= Date.parse(i.completedAt) + 180 * DAY &&
      ![...fakeRequests.reviews.values()].some((x) => x.inviteId === inviteId);
    if (!open) return fail('reviews are not open for this job');
    const flags: string[] = [];
    if (
      /(https?:\/\/|www\.|[a-z0-9-]+\.(com|ph|net|org)\b|[^\s@]+@[^\s@]+|(\+?63|0)9\d{2}[\s.-]?\d{3}[\s.-]?\d{4})/i.test(
        v.body,
      )
    )
      flags.push('contact_or_link');
    if (/\b(putang|tangina|gago|tarantado|fuck|shit|bitch)/i.test(v.body)) flags.push('profanity');
    if (
      [...fakeRequests.reviews.values()].some((x) => x.body.toLowerCase() === v.body.toLowerCase())
    )
      flags.push('duplicate_text');
    const id = randomUUID();
    const a = fakeState.accounts.get(uid!);
    fakeRequests.reviews.set(id, {
      id,
      companyId: i.companyId,
      inviteId,
      reviewerId: uid!,
      rating: v.rating,
      body: v.body,
      reviewer: a?.fullName ?? 'Customer',
      status: flags.length ? 'pending' : 'published',
      flags,
      systemKwp: v.systemKwp,
      billBeforeCentavos: v.billBeforeCentavos,
      billAfterCentavos: v.billAfterCentavos,
      reply: null,
      createdAt: new Date().toISOString(),
    });
    return ok(undefined);
  }
  async marketplace(companyId: string): Promise<MarketplaceSettings> {
    ensureStarter(companyId);
    if (!(await this.role(companyId)))
      return { accepting: true, monthlyCapacity: null, credits: 0, ledger: [] };
    const m = fakeRequests.market.get(companyId);
    return {
      accepting: m?.accepting ?? true,
      monthlyCapacity: m?.monthlyCapacity ?? null,
      credits: fakeRequests.balances.get(companyId) ?? 0,
      ledger: fakeRequests.ledger
        .filter((l) => l.companyId === companyId)
        .reverse()
        .slice(0, 20)
        .map((l) => ({ delta: l.delta, reason: l.reason, note: l.note, at: l.at })),
    };
  }
  async saveMarketplace(
    companyId: string,
    accepting: boolean,
    capacity: number | null,
  ): Promise<RR> {
    const r = await this.role(companyId);
    if (r !== 'owner' && r !== 'admin')
      return { ok: false, message: 'Only the owner or an admin can change this.' };
    fakeRequests.market.set(companyId, { accepting, monthlyCapacity: capacity });
    return ok(undefined);
  }
  async cards(companyId: string): Promise<LeadCard[]> {
    this.tick();
    if (!(await this.role(companyId))) return [];
    return [...fakeRequests.invites.values()]
      .filter((i) => i.companyId === companyId)
      .reverse()
      .map((i) => {
        const r = fakeRequests.requests.get(i.requestId)!;
        return {
          inviteId: i.id,
          status:
            i.status === 'offered' && Date.parse(i.expiresAt) < Date.now() ? 'expired' : i.status,
          requestStatus: r.status,
          offeredAt: i.offeredAt,
          expiresAt: i.expiresAt,
          leadId: i.leadId,
          card: { ...r.card, notes: r.notes },
          reasons: i.reasons,
        };
      });
  }
  async respond(inviteId: string, accept: boolean, reason: string): Promise<RR<string | null>> {
    this.tick();
    const i = fakeRequests.invites.get(inviteId);
    if (!i || !(await this.role(i.companyId))) return fail('request not found');
    if (!['owner', 'admin', 'sales'].includes((await this.role(i.companyId))!))
      return fail('only the owner, an admin or sales can answer requests');
    const r = fakeRequests.requests.get(i.requestId)!;
    if (i.status !== 'offered' || Date.parse(i.expiresAt) < Date.now() || r.status !== 'open')
      return fail('this request is no longer open');
    if (!accept) {
      i.status = 'declined';
      i.respondedAt = new Date().toISOString();
      void reason;
      if (!i.replaces) this.offer(r.id, i.slot, i.id);
      return ok(null);
    }
    ensureStarter(i.companyId);
    const bal = fakeRequests.balances.get(i.companyId) ?? 0;
    if (bal < 1) return fail('no lead credits left');
    fakeRequests.balances.set(i.companyId, bal - 1);
    fakeRequests.ledger.push({
      companyId: i.companyId,
      delta: -1,
      reason: 'accept',
      note: null,
      at: new Date().toISOString(),
      inviteId,
    });
    const p = fakeRequests.profiles.get(r.profileId)!;
    const a = fakeState.accounts.get(r.ownerId);
    const leadId = randomUUID();
    const now = new Date().toISOString();
    fakeLeads.set(leadId, {
      id: leadId,
      companyId: i.companyId,
      fullName: a?.fullName ?? 'Customer',
      city: p.city,
      stage: 'new',
      stageChangedAt: now,
      score: null,
      source: 'marketplace',
      assignedTo: null,
      valueCentavos: null,
      monthlyBillCentavos: null,
      nextTaskAt: null,
      lostReason: null,
      createdAt: now,
      campaignId: null,
    });
    fakeDetail.details.set(leadId, {
      phoneE164: a?.phone ?? null,
      email: a?.email ?? null,
      address: p.address,
      barangay: p.barangay || null,
      province: p.province || null,
      lat: p.lat,
      lng: p.lng,
      propertyType: p.propertyType,
      roofType: p.roofType,
      utility: p.utility || null,
      monthlyKwh: p.monthlyKwh,
      goal: p.goal,
      budgetCentavos: p.budgetCentavos,
      financingInterest: p.financingInterest,
      timelineMonths: p.timelineMonths,
      consentAt: now,
    });
    i.status = 'accepted';
    i.respondedAt = now;
    i.leadId = leadId;
    return ok(leadId);
  }
  async companyReviews(companyId: string): Promise<Review[]> {
    if (!(await this.role(companyId))) return [];
    return [...fakeRequests.reviews.values()].filter((v) => v.companyId === companyId).reverse();
  }
  async reply(reviewId: string, text: string): Promise<RR> {
    const v = fakeRequests.reviews.get(reviewId);
    if (!v || !(await this.role(v.companyId))) return fail('review not found');
    const r = await this.role(v.companyId);
    if (r !== 'owner' && r !== 'admin') return fail('only the owner or an admin can reply');
    if (v.status !== 'published') return fail('reply after the review is published');
    if (v.reply) return fail('you already replied');
    if (!text.trim() || text.trim().length > 1000) return fail('write a reply');
    v.reply = text.trim();
    return ok(undefined);
  }
  async creditOverview() {
    if (!(await this.isAdmin())) return [];
    return [...fakeCompanies.companies.values()]
      .filter((c) => c.type !== 'distributor')
      .map((c) => {
        ensureStarter(c.id);
        return {
          companyId: c.id,
          slug: c.slug,
          name: c.tradeName ?? c.legalName,
          level: c.verificationLevel,
          balance: fakeRequests.balances.get(c.id) ?? 0,
        };
      });
  }
  async grantCredits(companyId: string, delta: number, note: string): Promise<RR<number>> {
    if (!(await this.isAdmin())) return fail('admins only');
    if (!delta || Math.abs(delta) > 1000) return fail('credits must be between -1000 and 1000');
    if (note.trim().length < 3) return fail('write a note');
    if (!fakeCompanies.companies.has(companyId)) return fail('company not found');
    ensureStarter(companyId);
    const bal = (fakeRequests.balances.get(companyId) ?? 0) + delta;
    if (bal < 0) return fail('no lead credits left');
    fakeRequests.balances.set(companyId, bal);
    fakeRequests.ledger.push({
      companyId,
      delta,
      reason: delta > 0 ? 'grant' : 'adjust',
      note: note.trim(),
      at: new Date().toISOString(),
      inviteId: null,
    });
    return ok(bal);
  }
  async reviewQueue(): Promise<Review[]> {
    if (!(await this.isAdmin())) return [];
    return [...fakeRequests.reviews.values()]
      .filter((v) => v.status === 'pending')
      .map((v) => ({ ...v, companyName: fakeCompanies.companies.get(v.companyId)?.legalName }));
  }
  async moderate(reviewId: string, publish: boolean, note: string): Promise<RR> {
    if (!(await this.isAdmin())) return fail('admins only');
    if (!publish && note.trim().length < 5) return fail('give a reason');
    const v = fakeRequests.reviews.get(reviewId);
    if (!v) return fail('review not found');
    v.status = publish ? 'published' : 'hidden';
    return ok(undefined);
  }
  async publicReviews(slug: string): Promise<PublicReviews> {
    const c = [...fakeCompanies.companies.values()].find((x) => x.slug === slug);
    if (!c) return { items: [], removed: 0 };
    const all = [...fakeRequests.reviews.values()].filter((v) => v.companyId === c.id);
    return {
      items: all
        .filter((v) => v.status === 'published')
        .reverse()
        .map((v) => {
          const [first, last] = v.reviewer.trim().split(/\s+/);
          return {
            rating: v.rating,
            body: v.body,
            reviewer: `${first ?? 'Customer'}${last ? ` ${last[0]}.` : ''}`,
            createdAt: v.createdAt,
            systemKwp: v.systemKwp,
            reply: v.reply,
            bought: Boolean(v.orderId),
          };
        }),
      removed: all.filter((v) => v.status === 'hidden').length,
    };
  }
}

export function getRequestService(): RequestService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeRequests() : d === 'supabase' ? new SupabaseRequests() : null;
}
