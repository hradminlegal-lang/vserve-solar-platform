import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { fakeDetail } from '../crm/lead-fake';
import { STAGES, type Stage } from '../crm/stages';
import { fakeStudio } from '../studio/service';
import { createSupabaseServerClient } from '../supabase/server';
import type { ProposalSnapshot } from './snapshot';
import {
  type Assumptions,
  AssumptionsSchema,
  emptyFields,
  type Milestone,
  type PriceItem,
  type ProposalSummary,
  type Quote,
  type QuoteFields,
  QuoteFieldsSchema,
  type QuoteOption,
  type QuoteSettings,
  type QuoteSummary,
  type SignedVersion,
} from './types';

export type QR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface QuoteDraft {
  validUntil: string;
  marginPct: number;
  milestones: Milestone[];
  fields: QuoteFields;
  assumptions: Assumptions;
  notes: string;
  options: Omit<QuoteOption, 'id'>[];
}

export interface QuoteService {
  settings(companyId: string): Promise<QuoteSettings>;
  saveSettings(companyId: string, s: QuoteSettings): Promise<QR>;
  prices(companyId: string): Promise<Map<string, PriceItem>>;
  savePrices(companyId: string, items: PriceItem[]): Promise<QR>;
  signedVersions(leadId: string): Promise<SignedVersion[]>;
  forLead(leadId: string): Promise<QuoteSummary[]>;
  forCompany(companyId: string): Promise<(QuoteSummary & { leadName: string })[]>;
  get(quoteId: string): Promise<Quote | null>;
  create(companyId: string, leadId: string, vat: boolean, draft: QuoteDraft): Promise<QR<string>>;
  save(quoteId: string, draft: QuoteDraft): Promise<QR>;
  send(quoteId: string, snapshot: ProposalSnapshot, pin: string | null): Promise<QR<string>>;
  revise(quoteId: string): Promise<QR<string>>;
  attachSignedContract(contractId: string, fileId: string): Promise<QR>;
}

const ROLE = 'Only the owner, an admin or sales can make quotes.';
const msg = (m: string | undefined): string =>
  m?.startsWith('only owner')
    ? ROLE
    : m === 'quote already sent'
      ? 'This version was already sent. Make a new version to change it.'
      : m === 'valid until must be within 30 days'
        ? 'Set “valid until” between today and 30 days from now.'
        : m === 'a draft version already exists'
          ? 'A draft version already exists.'
          : m === 'add an option first'
            ? 'Add at least one option.'
            : m?.startsWith('PIN must')
              ? 'The PIN must be 4 to 6 digits.'
              : 'Could not save the quote.';

const n = (v: unknown) => Number(v ?? 0);

function readOption(r: Record<string, unknown>): QuoteOption {
  return {
    id: r.id as string,
    position: r.position as number,
    name: r.name as string,
    designId: (r.design_id as string | null) ?? null,
    designVersion: (r.design_version as number | null) ?? null,
    systemType: r.system_type as QuoteOption['systemType'],
    lines: (r.lines as QuoteOption['lines']) ?? [],
    discountCentavos: n(r.discount_centavos),
    discountReason: (r.discount_reason as string | null) ?? null,
    kwp: n(r.kwp),
    costCentavos: n(r.cost_centavos),
    priceExVatCentavos: n(r.price_ex_vat_centavos),
    vatCentavos: n(r.vat_centavos),
    totalCentavos: n(r.total_centavos),
    batteryCentavos: n(r.battery_centavos),
    perKwpCentavos: n(r.per_kwp_centavos),
    flag: r.flag as QuoteOption['flag'],
    missingCosts: n(r.missing_costs),
  };
}
const optionRow = (quoteId: string, companyId: string, o: Omit<QuoteOption, 'id'>) => ({
  quote_id: quoteId,
  company_id: companyId,
  position: o.position,
  name: o.name,
  design_id: o.designId,
  design_version: o.designVersion,
  system_type: o.systemType,
  lines: o.lines,
  discount_centavos: o.discountCentavos,
  discount_reason: o.discountReason,
  kwp: o.kwp,
  cost_centavos: o.costCentavos,
  price_ex_vat_centavos: o.priceExVatCentavos,
  vat_centavos: o.vatCentavos,
  total_centavos: o.totalCentavos,
  battery_centavos: o.batteryCentavos,
  per_kwp_centavos: o.perKwpCentavos,
  flag: o.flag,
  missing_costs: o.missingCosts,
});
const DEFAULT_MILESTONES: Milestone[] = [
  { label: 'On contract', pct: 30 },
  { label: 'On delivery', pct: 60 },
  { label: 'On commissioning', pct: 10 },
];

class SupabaseQuoteService implements QuoteService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async settings(companyId: string): Promise<QuoteSettings> {
    const { data } = await (await this.db())
      .from('quote_settings')
      .select('*')
      .eq('company_id', companyId)
      .maybeSingle();
    return {
      milestones: (data?.milestones as Milestone[]) ?? DEFAULT_MILESTONES,
      validityDays: data?.validity_days ?? 30,
      fieldDefaults: (data?.field_defaults as Partial<QuoteFields>) ?? {},
      contractTerms: data?.contract_terms ?? null,
    };
  }
  async saveSettings(companyId: string, s: QuoteSettings): Promise<QR> {
    const { error } = await (await this.db()).from('quote_settings').upsert({
      company_id: companyId,
      milestones: s.milestones,
      validity_days: s.validityDays,
      field_defaults: s.fieldDefaults,
      contract_terms: s.contractTerms,
    });
    return error
      ? { ok: false, message: 'Only the owner or an admin can change quote settings.' }
      : { ok: true, value: undefined };
  }
  private async listId(companyId: string): Promise<string | null> {
    const db = await this.db();
    const { data } = await db
      .from('price_lists')
      .select('id')
      .eq('company_id', companyId)
      .maybeSingle();
    if (data) return data.id as string;
    const ins = await db
      .from('price_lists')
      .insert({ company_id: companyId })
      .select('id')
      .single();
    return ins.data ? (ins.data.id as string) : null;
  }
  async prices(companyId: string): Promise<Map<string, PriceItem>> {
    const { data } = await (await this.db())
      .from('price_list_items')
      .select('match_key, item, unit, unit_cost_centavos')
      .eq('company_id', companyId);
    return new Map(
      (data ?? []).map((r) => [
        r.match_key as string,
        {
          matchKey: r.match_key,
          item: r.item,
          unit: r.unit,
          unitCostCentavos: n(r.unit_cost_centavos),
        },
      ]),
    );
  }
  async savePrices(companyId: string, items: PriceItem[]): Promise<QR> {
    if (!items.length) return { ok: true, value: undefined };
    const list = await this.listId(companyId);
    if (!list) return { ok: false, message: ROLE };
    const { error } = await (await this.db()).from('price_list_items').upsert(
      items.map((i) => ({
        company_id: companyId,
        price_list_id: list,
        match_key: i.matchKey,
        item: i.item,
        unit: i.unit,
        unit_cost_centavos: i.unitCostCentavos,
      })),
      { onConflict: 'price_list_id,match_key' },
    );
    return error ? { ok: false, message: ROLE } : { ok: true, value: undefined };
  }
  async signedVersions(leadId: string): Promise<SignedVersion[]> {
    const db = await this.db();
    const { data: designs } = await db.from('designs').select('id, name').eq('lead_id', leadId);
    if (!designs?.length) return [];
    const { data } = await db
      .from('design_versions')
      .select('design_id, version, kwp, signed_off_at')
      .in(
        'design_id',
        designs.map((d) => d.id),
      )
      .not('signed_off_at', 'is', null)
      .order('signed_off_at', { ascending: false });
    const names = new Map(designs.map((d) => [d.id as string, d.name as string]));
    return (data ?? []).map((v) => ({
      designId: v.design_id,
      designName: names.get(v.design_id) ?? 'Design',
      version: v.version,
      kwp: n(v.kwp),
      signedAt: v.signed_off_at,
    }));
  }
  private async summaries(filter: { lead_id?: string; company_id?: string }) {
    let q = (await this.db())
      .from('quotes')
      .select(
        'id, lead_id, version, status, valid_until, created_at, quote_options(total_centavos)',
      )
      .order('created_at', { ascending: false })
      .limit(200);
    if (filter.lead_id) q = q.eq('lead_id', filter.lead_id);
    if (filter.company_id) q = q.eq('company_id', filter.company_id);
    const { data } = await q;
    return (data ?? []).map((r) => {
      const opts = (r.quote_options as { total_centavos: number }[]) ?? [];
      return {
        id: r.id as string,
        leadId: r.lead_id as string,
        version: r.version as number,
        status: r.status as Quote['status'],
        validUntil: r.valid_until as string,
        totalCentavos: opts.length ? Math.min(...opts.map((o) => n(o.total_centavos))) : 0,
        options: opts.length,
        createdAt: r.created_at as string,
      };
    });
  }
  forLead(leadId: string) {
    return this.summaries({ lead_id: leadId });
  }
  async forCompany(companyId: string) {
    const list = await this.summaries({ company_id: companyId });
    const ids = [...new Set(list.map((q) => q.leadId))];
    const { data } = ids.length
      ? await (await this.db()).from('leads').select('id, full_name').in('id', ids)
      : { data: [] };
    const names = new Map((data ?? []).map((l) => [l.id as string, l.full_name as string]));
    return list.map((q) => ({ ...q, leadName: names.get(q.leadId) ?? 'Lead' }));
  }
  async get(quoteId: string): Promise<Quote | null> {
    const db = await this.db();
    const { data: q } = await db.from('quotes').select('*').eq('id', quoteId).maybeSingle();
    if (!q) return null;
    const [{ data: opts }, { data: p }] = await Promise.all([
      db.from('quote_options').select('*').eq('quote_id', quoteId).order('position'),
      db
        .from('proposals')
        .select('id, status, expires_at, created_at, pin_hash')
        .eq('quote_id', quoteId)
        .maybeSingle(),
    ]);
    let proposal: ProposalSummary | null = null;
    if (p) {
      const [{ data: ev }, { data: acc }, { data: con }] = await Promise.all([
        db
          .from('proposal_events')
          .select('kind, section, seconds, created_at')
          .eq('proposal_id', p.id)
          .limit(2000),
        db.from('acceptances').select('*').eq('proposal_id', p.id).maybeSingle(),
        db
          .from('contracts')
          .select('id, status, signed_file_id')
          .eq('proposal_id', p.id)
          .maybeSingle(),
      ]);
      proposal = summarise(
        {
          id: p.id,
          status: p.status,
          expiresAt: p.expires_at,
          createdAt: p.created_at,
          hasPin: !!p.pin_hash,
        },
        (ev ?? []).map((e) => ({
          kind: e.kind,
          section: e.section,
          seconds: e.seconds,
          at: e.created_at,
        })),
        acc
          ? {
              option: acc.option_position,
              optionName: acc.option_name,
              name: acc.full_name,
              at: acc.accepted_at,
            }
          : null,
        con ? { id: con.id, status: con.status, signedFileId: con.signed_file_id } : null,
      );
    }
    return {
      id: q.id,
      companyId: q.company_id,
      leadId: q.lead_id,
      groupId: q.group_id,
      version: q.version,
      status: q.status,
      validUntil: q.valid_until,
      marginPct: n(q.margin_pct),
      vat: q.vat,
      milestones: q.milestones,
      fields: QuoteFieldsSchema.parse(q.fields ?? {}),
      assumptions: AssumptionsSchema.parse(q.assumptions ?? {}),
      notes: q.notes ?? '',
      createdAt: q.created_at,
      sentAt: q.sent_at,
      options: (opts ?? []).map(readOption),
      proposal,
    };
  }
  async create(
    companyId: string,
    leadId: string,
    vat: boolean,
    d: QuoteDraft,
  ): Promise<QR<string>> {
    const db = await this.db();
    const id = randomUUID();
    const { error } = await db.from('quotes').insert({
      id,
      company_id: companyId,
      lead_id: leadId,
      valid_until: d.validUntil,
      margin_pct: d.marginPct,
      vat,
      milestones: d.milestones,
      fields: d.fields,
      assumptions: d.assumptions,
      notes: d.notes || null,
    });
    if (error) return { ok: false, message: msg(error.message) };
    const o = await db
      .from('quote_options')
      .insert(d.options.map((x) => optionRow(id, companyId, x)));
    return o.error ? { ok: false, message: msg(o.error.message) } : { ok: true, value: id };
  }
  async save(quoteId: string, d: QuoteDraft): Promise<QR> {
    const db = await this.db();
    const { data: q, error } = await db
      .from('quotes')
      .update({
        valid_until: d.validUntil,
        margin_pct: d.marginPct,
        milestones: d.milestones,
        fields: d.fields,
        assumptions: d.assumptions,
        notes: d.notes || null,
      })
      .eq('id', quoteId)
      .select('company_id')
      .maybeSingle();
    if (error || !q)
      return { ok: false, message: error ? msg(error.message) : msg('quote already sent') };
    const del = await db.from('quote_options').delete().eq('quote_id', quoteId);
    if (del.error) return { ok: false, message: msg(del.error.message) };
    const ins = await db
      .from('quote_options')
      .insert(d.options.map((x) => optionRow(quoteId, q.company_id, x)));
    return ins.error
      ? { ok: false, message: msg(ins.error.message) }
      : { ok: true, value: undefined };
  }
  async send(quoteId: string, snapshot: ProposalSnapshot, pin: string | null): Promise<QR<string>> {
    const { data, error } = await (
      await this.db()
    ).rpc('send_quote', { p_quote: quoteId, p_snapshot: snapshot, p_pin: pin });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as string };
  }
  async revise(quoteId: string): Promise<QR<string>> {
    const { data, error } = await (await this.db()).rpc('revise_quote', { p_quote: quoteId });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as string };
  }
  async attachSignedContract(contractId: string, fileId: string): Promise<QR> {
    const { data, error } = await (await this.db())
      .from('contracts')
      .update({ signed_file_id: fileId, status: 'signed' })
      .eq('id', contractId)
      .select('id');
    return error || !data?.length ? { ok: false, message: ROLE } : { ok: true, value: undefined };
  }
}

function summarise(
  p: Pick<ProposalSummary, 'id' | 'status' | 'expiresAt' | 'createdAt' | 'hasPin'>,
  events: { kind: string; section: string | null; seconds: number | null; at: string }[],
  accepted: ProposalSummary['accepted'],
  contract: ProposalSummary['contract'],
): ProposalSummary {
  const opens = events.filter((e) => e.kind === 'opened');
  return {
    ...p,
    status: p.status === 'sent' && new Date(p.expiresAt) < new Date() ? 'expired' : p.status,
    opens: opens.length,
    lastOpenedAt: opens.length
      ? opens
          .map((e) => e.at)
          .sort()
          .at(-1)!
      : null,
    sections: [
      ...new Set(events.filter((e) => e.kind === 'section' && e.section).map((e) => e.section!)),
    ],
    seconds: events.filter((e) => e.kind === 'time').reduce((a, e) => a + (e.seconds ?? 0), 0),
    accepted,
    contract,
  };
}

// ---------------------------------------------------------------- customer side (public link)
export type PublicProposal =
  | { state: 'not_found' }
  | { state: 'pin_required'; wrong: boolean }
  | {
      state: 'ok';
      status: 'sent' | 'accepted' | 'withdrawn' | 'expired';
      expiresAt: string;
      snapshot: ProposalSnapshot;
      accepted: { option: number; name: string; at: string } | null;
    };

export interface ProposalPublicService {
  get(token: string, pin: string | null): Promise<PublicProposal>;
  track(
    token: string,
    kind: 'opened' | 'section' | 'time',
    section?: string,
    seconds?: number,
  ): Promise<void>;
  accept(
    token: string,
    pin: string | null,
    option: number,
    name: string,
    terms: boolean,
    ip: string | null,
    userAgent: string | null,
  ): Promise<QR>;
}

const ACCEPT_MSG: Record<string, string> = {
  'proposal not found': 'This link does not work.',
  'wrong PIN': 'The PIN is wrong.',
  'already accepted': 'This proposal was already accepted.',
  'this proposal was replaced':
    'The company sent a newer version of this proposal. Use the newest link.',
  'proposal expired': 'This proposal has expired. Ask the company for a new one.',
  'accept the terms': 'Tick the box to accept the terms.',
  'type your full name': 'Type your full name.',
  'choose a package': 'Choose a package.',
};

class SupabaseProposalPublic implements ProposalPublicService {
  async get(token: string, pin: string | null): Promise<PublicProposal> {
    const db = await createSupabaseServerClient();
    const { data } = await db.rpc('get_proposal', { p_token: token, p_pin: pin });
    if (!data) return { state: 'not_found' };
    const d = data as Record<string, unknown>;
    if (d.state === 'ok')
      return {
        state: 'ok',
        status: d.status as 'sent',
        expiresAt: d.expires_at as string,
        snapshot: d.snapshot as ProposalSnapshot,
        accepted: d.accepted as PublicProposal extends { accepted: infer A } ? A : never,
      };
    if (d.state === 'pin_required') return { state: 'pin_required', wrong: !!d.wrong };
    return { state: 'not_found' };
  }
  async track(token: string, kind: string, section?: string, seconds?: number) {
    const db = await createSupabaseServerClient();
    await db.rpc('track_proposal', {
      p_token: token,
      p_kind: kind,
      p_section: section ?? null,
      p_seconds: seconds ?? null,
    });
  }
  async accept(
    token: string,
    pin: string | null,
    option: number,
    name: string,
    terms: boolean,
    ip: string | null,
    userAgent: string | null,
  ): Promise<QR> {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc('accept_proposal', {
      p_token: token,
      p_pin: pin,
      p_option: option,
      p_name: name,
      p_terms: terms,
      p_ip: ip,
      p_user_agent: userAgent,
    });
    return error
      ? { ok: false, message: ACCEPT_MSG[error.message] ?? 'Could not accept. Try again.' }
      : data === null
        ? { ok: false, message: ACCEPT_MSG['wrong PIN']! }
        : { ok: true, value: undefined };
  }
}

// ---------------------------------------------------------------- local test stand-in
interface FakeQuote extends Omit<Quote, 'proposal'> {
  createdBy: string | null;
}
export interface FakeProposal {
  id: string;
  quoteId: string;
  companyId: string;
  leadId: string;
  tokenHash: string;
  pin: string | null;
  snapshot: ProposalSnapshot;
  snapshotHash: string;
  status: 'sent' | 'accepted' | 'withdrawn';
  expiresAt: string;
  createdAt: string;
  createdBy: string | null;
  events: { kind: string; section: string | null; seconds: number | null; at: string }[];
  accepted: {
    option: number;
    optionName: string;
    name: string;
    at: string;
    ip: string | null;
    ua: string | null;
    hash: string;
  } | null;
  contract: {
    id: string;
    status: 'awaiting_signature' | 'signed';
    signedFileId: string | null;
  } | null;
}
interface QStore {
  quotes: Map<string, FakeQuote>;
  proposals: Map<string, FakeProposal>;
  prices: Map<string, Map<string, PriceItem>>;
  settings: Map<string, QuoteSettings>;
}
const g = globalThis as unknown as { __vsFakeQuotes?: QStore };
export const fakeQuotes: QStore = (g.__vsFakeQuotes ??= {
  quotes: new Map(),
  proposals: new Map(),
  prices: new Map(),
  settings: new Map(),
});
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const todayManila = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

function fakeAdvance(leadId: string, stage: Stage, note: string) {
  const l = fakeLeads.get(leadId);
  if (!l) return;
  const rank = (s: Stage) => STAGES.indexOf(s);
  if (l.stage === 'lost' || rank(l.stage) < rank(stage)) {
    const from = l.stage;
    l.stage = stage;
    l.lostReason = null;
    l.stageChangedAt = new Date().toISOString();
    const ev = fakeDetail.events.get(leadId) ?? [];
    ev.unshift({
      id: randomUUID(),
      kind: 'stage_changed',
      body: note,
      data: { from, to: stage },
      actorId: null,
      createdAt: new Date().toISOString(),
    });
    fakeDetail.events.set(leadId, ev);
  }
}
function fakeNote(leadId: string, body: string) {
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

class FakeQuoteService implements QuoteService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async editor(companyId: string) {
    const r = await this.role(companyId);
    return r === 'owner' || r === 'admin' || r === 'sales';
  }
  async settings(companyId: string): Promise<QuoteSettings> {
    return (
      fakeQuotes.settings.get(companyId) ?? {
        milestones: DEFAULT_MILESTONES,
        validityDays: 30,
        fieldDefaults: {},
        contractTerms: null,
      }
    );
  }
  async saveSettings(companyId: string, s: QuoteSettings): Promise<QR> {
    const r = await this.role(companyId);
    if (r !== 'owner' && r !== 'admin')
      return { ok: false, message: 'Only the owner or an admin can change quote settings.' };
    fakeQuotes.settings.set(companyId, s);
    return { ok: true, value: undefined };
  }
  async prices(companyId: string) {
    return (await this.role(companyId))
      ? new Map(fakeQuotes.prices.get(companyId) ?? [])
      : new Map();
  }
  async savePrices(companyId: string, items: PriceItem[]): Promise<QR> {
    if (!(await this.editor(companyId))) return { ok: false, message: ROLE };
    const m = fakeQuotes.prices.get(companyId) ?? new Map<string, PriceItem>();
    for (const i of items) m.set(i.matchKey, i);
    fakeQuotes.prices.set(companyId, m);
    return { ok: true, value: undefined };
  }
  async signedVersions(leadId: string): Promise<SignedVersion[]> {
    return [...fakeStudio.designs.values()]
      .filter((d) => d.leadId === leadId)
      .flatMap((d) =>
        d.versions
          .filter((v) => v.signedOff)
          .map((v) => ({
            designId: d.id,
            designName: d.name,
            version: v.version,
            kwp: v.kwp,
            signedAt: v.signedOff!.at,
          })),
      );
  }
  private summary(q: FakeQuote): QuoteSummary {
    return {
      id: q.id,
      leadId: q.leadId,
      version: q.version,
      status: q.status,
      validUntil: q.validUntil,
      totalCentavos: q.options.length ? Math.min(...q.options.map((o) => o.totalCentavos)) : 0,
      options: q.options.length,
      createdAt: q.createdAt,
    };
  }
  async forLead(leadId: string) {
    const l = fakeLeads.get(leadId);
    if (!l || !(await this.role(l.companyId))) return [];
    return [...fakeQuotes.quotes.values()]
      .filter((q) => q.leadId === leadId)
      .reverse()
      .map((q) => this.summary(q));
  }
  async forCompany(companyId: string) {
    if (!(await this.role(companyId))) return [];
    return [...fakeQuotes.quotes.values()]
      .filter((q) => q.companyId === companyId)
      .reverse()
      .map((q) => ({ ...this.summary(q), leadName: fakeLeads.get(q.leadId)?.fullName ?? 'Lead' }));
  }
  async get(quoteId: string): Promise<Quote | null> {
    const q = fakeQuotes.quotes.get(quoteId);
    if (!q || !(await this.role(q.companyId))) return null;
    const p = [...fakeQuotes.proposals.values()].find((x) => x.quoteId === quoteId);
    const { createdBy: _c, ...rest } = q;
    void _c;
    return {
      ...structuredClone(rest),
      proposal: p
        ? summarise(
            {
              id: p.id,
              status: p.status,
              expiresAt: p.expiresAt,
              createdAt: p.createdAt,
              hasPin: !!p.pin,
            },
            p.events,
            p.accepted
              ? {
                  option: p.accepted.option,
                  optionName: p.accepted.optionName,
                  name: p.accepted.name,
                  at: p.accepted.at,
                }
              : null,
            p.contract,
          )
        : null,
    };
  }
  async create(
    companyId: string,
    leadId: string,
    vat: boolean,
    d: QuoteDraft,
  ): Promise<QR<string>> {
    const l = fakeLeads.get(leadId);
    if (!l || l.companyId !== companyId || !(await this.editor(companyId)))
      return { ok: false, message: ROLE };
    const id = randomUUID();
    fakeQuotes.quotes.set(id, {
      id,
      companyId,
      leadId,
      groupId: randomUUID(),
      version: 1,
      status: 'draft',
      validUntil: d.validUntil,
      marginPct: d.marginPct,
      vat,
      milestones: d.milestones,
      fields: d.fields,
      assumptions: d.assumptions,
      notes: d.notes,
      createdAt: new Date().toISOString(),
      sentAt: null,
      options: d.options.map((o) => ({ ...o, id: randomUUID() })),
      createdBy: await this.auth.currentUserId(),
    });
    return { ok: true, value: id };
  }
  async save(quoteId: string, d: QuoteDraft): Promise<QR> {
    const q = fakeQuotes.quotes.get(quoteId);
    if (!q || !(await this.editor(q.companyId))) return { ok: false, message: ROLE };
    if (q.status !== 'draft') return { ok: false, message: msg('quote already sent') };
    Object.assign(q, {
      validUntil: d.validUntil,
      marginPct: d.marginPct,
      milestones: d.milestones,
      fields: d.fields,
      assumptions: d.assumptions,
      notes: d.notes,
      options: d.options.map((o) => ({ ...o, id: randomUUID() })),
    });
    return { ok: true, value: undefined };
  }
  async send(quoteId: string, snapshot: ProposalSnapshot, pin: string | null): Promise<QR<string>> {
    const q = fakeQuotes.quotes.get(quoteId);
    if (!q || !(await this.editor(q.companyId))) return { ok: false, message: ROLE };
    if (q.status !== 'draft') return { ok: false, message: msg('quote already sent') };
    const today = todayManila();
    const max = new Date(Date.parse(today) + 30 * 86_400_000).toISOString().slice(0, 10);
    if (q.validUntil < today || q.validUntil > max)
      return { ok: false, message: msg('valid until must be within 30 days') };
    if (pin !== null && !/^[0-9]{4,6}$/.test(pin)) return { ok: false, message: msg('PIN must') };
    if (!q.options.length) return { ok: false, message: msg('add an option first') };
    for (const p of fakeQuotes.proposals.values()) {
      const pq = fakeQuotes.quotes.get(p.quoteId);
      if (pq && pq.groupId === q.groupId && p.status === 'sent') p.status = 'withdrawn';
    }
    for (const x of fakeQuotes.quotes.values())
      if (x.groupId === q.groupId && x.status === 'sent') x.status = 'superseded';
    const token = randomBytes(24).toString('hex');
    const id = randomUUID();
    fakeQuotes.proposals.set(id, {
      id,
      quoteId,
      companyId: q.companyId,
      leadId: q.leadId,
      tokenHash: sha(token),
      pin,
      snapshot: structuredClone(snapshot),
      snapshotHash: sha(JSON.stringify(snapshot)),
      status: 'sent',
      expiresAt: new Date(Date.parse(`${q.validUntil}T00:00:00+08:00`) + 86_400_000).toISOString(),
      createdAt: new Date().toISOString(),
      createdBy: await this.auth.currentUserId(),
      events: [],
      accepted: null,
      contract: null,
    });
    q.status = 'sent';
    q.sentAt = new Date().toISOString();
    fakeAdvance(q.leadId, 'proposal_sent', 'Proposal sent');
    fakeNote(q.leadId, `Proposal sent (quote version ${q.version})`);
    return { ok: true, value: token };
  }
  async revise(quoteId: string): Promise<QR<string>> {
    const q = fakeQuotes.quotes.get(quoteId);
    if (!q || !(await this.editor(q.companyId))) return { ok: false, message: ROLE };
    const group = [...fakeQuotes.quotes.values()].filter((x) => x.groupId === q.groupId);
    if (group.some((x) => x.status === 'draft'))
      return { ok: false, message: msg('a draft version already exists') };
    const id = randomUUID();
    fakeQuotes.quotes.set(id, {
      ...structuredClone(q),
      id,
      version: Math.max(...group.map((x) => x.version)) + 1,
      status: 'draft',
      validUntil: q.validUntil < todayManila() ? todayManila() : q.validUntil,
      createdAt: new Date().toISOString(),
      sentAt: null,
      options: q.options.map((o) => ({ ...structuredClone(o), id: randomUUID() })),
    });
    return { ok: true, value: id };
  }
  async attachSignedContract(contractId: string, fileId: string): Promise<QR> {
    for (const p of fakeQuotes.proposals.values())
      if (p.contract?.id === contractId) {
        if (!(await this.editor(p.companyId))) return { ok: false, message: ROLE };
        p.contract = { ...p.contract, status: 'signed', signedFileId: fileId };
        return { ok: true, value: undefined };
      }
    return { ok: false, message: ROLE };
  }
}

class FakeProposalPublic implements ProposalPublicService {
  private find(token: string) {
    const h = sha(token);
    return [...fakeQuotes.proposals.values()].find((p) => p.tokenHash === h) ?? null;
  }
  private pinOk(p: FakeProposal, pin: string | null) {
    if (!p.pin) return true;
    const recent = p.events.filter(
      (e) => e.kind === 'pin_failed' && Date.now() - Date.parse(e.at) < 3_600_000,
    );
    if (recent.length >= 10) return false;
    if (pin === p.pin) return true;
    if (pin !== null)
      p.events.push({
        kind: 'pin_failed',
        section: null,
        seconds: null,
        at: new Date().toISOString(),
      });
    return false;
  }
  async get(token: string, pin: string | null): Promise<PublicProposal> {
    const p = this.find(token);
    if (!p) return { state: 'not_found' };
    if (!this.pinOk(p, pin)) return { state: 'pin_required', wrong: pin !== null };
    return {
      state: 'ok',
      status: p.status === 'sent' && Date.parse(p.expiresAt) < Date.now() ? 'expired' : p.status,
      expiresAt: p.expiresAt,
      snapshot: structuredClone(p.snapshot),
      accepted: p.accepted
        ? { option: p.accepted.option, name: p.accepted.name, at: p.accepted.at }
        : null,
    };
  }
  async track(token: string, kind: string, section?: string, seconds?: number) {
    const p = this.find(token);
    if (!p || !['opened', 'section', 'time'].includes(kind)) return;
    p.events.push({
      kind,
      section: section?.slice(0, 40) ?? null,
      seconds: seconds ?? null,
      at: new Date().toISOString(),
    });
  }
  async accept(
    token: string,
    pin: string | null,
    option: number,
    name: string,
    terms: boolean,
    ip: string | null,
    ua: string | null,
  ): Promise<QR> {
    const p = this.find(token);
    if (!p) return { ok: false, message: ACCEPT_MSG['proposal not found']! };
    if (!this.pinOk(p, pin)) return { ok: false, message: ACCEPT_MSG['wrong PIN']! };
    return fakeAcceptProposal(p, option, name, terms, ip, ua);
  }
}

/** The fake of accept_proposal_core: shared by the link and the signed-in customer (prompt 15). */
export function fakeAcceptProposal(
  p: FakeProposal,
  option: number,
  name: string,
  terms: boolean,
  ip: string | null,
  ua: string | null,
): QR {
  const fail = (k: string) => ({ ok: false as const, message: ACCEPT_MSG[k]! });
  if (p.status === 'accepted') return fail('already accepted');
  if (p.status !== 'sent') return fail('this proposal was replaced');
  if (Date.parse(p.expiresAt) < Date.now()) return fail('proposal expired');
  if (!terms) return fail('accept the terms');
  if (name.trim().length < 3) return fail('type your full name');
  const opt = p.snapshot.options.find((o) => o.position === option);
  if (!opt) return fail('choose a package');
  p.accepted = {
    option,
    optionName: opt.name,
    name: name.trim(),
    at: new Date().toISOString(),
    ip,
    ua,
    hash: p.snapshotHash,
  };
  p.status = 'accepted';
  const q = fakeQuotes.quotes.get(p.quoteId);
  if (q) q.status = 'accepted';
  p.contract = { id: randomUUID(), status: 'awaiting_signature', signedFileId: null };
  fakeAdvance(p.leadId, 'won', 'Proposal accepted');
  fakeNote(p.leadId, `Proposal accepted by ${name.trim()}: ${opt.name}`);
  const tasks = fakeDetail.tasks.get(p.leadId) ?? [];
  tasks.push({
    id: randomUUID(),
    title: 'Proposal accepted: send the contract for signature',
    dueAt: new Date(Date.now() + 86_400_000).toISOString(),
    assignedTo: fakeLeads.get(p.leadId)?.assignedTo ?? p.createdBy,
    doneAt: null,
  });
  fakeDetail.tasks.set(p.leadId, tasks);
  return { ok: true, value: undefined };
}

export function getQuoteService(): QuoteService | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeQuoteService()
    : d === 'supabase'
      ? new SupabaseQuoteService()
      : null;
}
export function getProposalPublic(): ProposalPublicService | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeProposalPublic()
    : d === 'supabase'
      ? new SupabaseProposalPublic()
      : null;
}

export const newDraftFields = (defaults: Partial<QuoteFields>): QuoteFields => ({
  ...emptyFields(),
  ...defaults,
});
