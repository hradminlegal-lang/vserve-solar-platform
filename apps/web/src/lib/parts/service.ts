import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeStudio } from '../studio/service';
import { createSupabaseServerClient } from '../supabase/server';
import { lineTotal } from './compare';
import type {
  AwardChoice,
  DirectoryEntry,
  Hold,
  InboxItem,
  InviteDetail,
  InviteRow,
  Metrics,
  PoDetail,
  PoLine,
  PoSummary,
  QuoteInput,
  QuoteLine,
  RfqDetail,
  RfqDraft,
  RfqLine,
  RfqSummary,
  SupplierProfile,
  SupplierQuote,
} from './types';

export type PR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface PartsService {
  supplierProfile(companyId: string): Promise<SupplierProfile | null>;
  saveSupplierProfile(companyId: string, p: SupplierProfile): Promise<PR>;
  list(companyId: string): Promise<RfqSummary[]>;
  get(rfqId: string): Promise<RfqDetail | null>;
  save(rfqId: string | null, companyId: string, d: RfqDraft): Promise<PR<string>>;
  directory(rfqId: string): Promise<DirectoryEntry[]>;
  send(rfqId: string, suppliers: string[], deadlineIso: string): Promise<PR>;
  cancel(rfqId: string): Promise<PR>;
  requestHold(quoteId: string): Promise<PR<number>>;
  award(rfqId: string, choices: AwardChoice[]): Promise<PR<number>>;
  inbox(companyId: string): Promise<InboxItem[]>;
  invite(inviteId: string): Promise<InviteDetail | null>;
  submitQuote(inviteId: string, q: QuoteInput): Promise<PR>;
  decline(inviteId: string, reason: string): Promise<PR>;
  respondHold(quoteId: string, confirm: boolean): Promise<PR>;
  orders(companyId: string, side: 'buyer' | 'supplier'): Promise<PoSummary[]>;
  po(poId: string): Promise<PoDetail | null>;
  dispatch(poId: string, tracking: string): Promise<PR>;
  uploadPodPhoto(poId: string, file: File): Promise<PR<string>>;
  confirmDelivery(
    poId: string,
    receivedBy: string,
    photoPath: string,
    serials: Record<string, string[]>,
  ): Promise<PR>;
  markPaid(poId: string, note: string): Promise<PR>;
}

const MESSAGES: Record<string, string> = {
  'only the owner, an admin or an engineer can request parts prices':
    'Only the owner, an admin or an engineer can request parts prices.',
  'only the owner, an admin or sales can quote':
    'Only the owner, an admin or sales can answer requests.',
  'only the owner or an admin can record payments':
    'Only the owner or an admin can record payments.',
  'request not found': 'That request was not found.',
  'request already sent': 'This request was already sent and can no longer change.',
  'request already awarded': 'This request is already ordered or cancelled.',
  'add 1 to 200 lines': 'Add 1 to 200 lines.',
  'needed-by date is in the past': 'The needed-by date is in the past.',
  'design not found': 'That design version was not found.',
  'lead not found': 'That lead was not found.',
  'choose 2 to 8 suppliers': 'Choose 2 to 8 suppliers.',
  'deadline must be 2 hours to 14 days from now': 'Set the deadline 2 hours to 14 days from now.',
  'not a supplier': 'Choose suppliers from the list.',
  'this request is closed': 'This request is closed.',
  'a stock hold is active on this quote':
    'A stock hold is active, so the prices cannot change now.',
  'dates must be today or later': 'Dates must be today or later.',
  'lines do not match the request': 'The lines do not match the request. Reload the page.',
  'price at least one line, or decline': 'Price at least one line, or decline the request.',
  'give a reason': 'Give a reason (at least 5 characters).',
  'quote not found': 'That quote was not found.',
  'this quote has expired': 'That quote has expired.',
  'nothing to hold': 'There is no quoted stock to hold.',
  'no hold to answer': 'There is no hold to answer.',
  'choose a supplier for at least one line': 'Choose a supplier for at least one line.',
  'one supplier per line': 'Choose one supplier per line.',
  'choice does not match the request': 'A choice does not match the request. Reload the page.',
  'that supplier did not price this line': 'That supplier did not price this line.',
  'confirm each alternative before awarding':
    'Tick “I accept this alternative” for each alternative you choose.',
  'alternative changes a signed design':
    'An alternative you chose changes the electrical specs of the signed design. Save a new design version with it and have the engineer sign it, then award.',
  'order not found': 'That order was not found.',
  'order already dispatched': 'This order was already dispatched.',
  'order already delivered': 'This order was already delivered.',
  'write who received the delivery': 'Write who received the delivery.',
  'this order is already paid': 'This order is already paid.',
  'add a photo of the delivery': 'Add a photo of the delivery.',
  'write the payment reference': 'Write the payment reference.',
};
const friendly = (m: string | undefined) => {
  if (m && MESSAGES[m]) return MESSAGES[m]!;
  const serial = m?.match(/^enter (\d+) serial numbers for (.+)$/);
  if (serial) return `Enter ${serial[1]} serial numbers for ${serial[2]}, one per unit.`;
  return 'Something went wrong. Try again.';
};
const ok = <T>(value: T): PR<T> => ({ ok: true, value });
const fail = (m: string): PR<never> => ({ ok: false, message: friendly(m) });
type Row = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const EMPTY_METRICS: Metrics = {
  invites: 0,
  quotes: 0,
  responseHours: null,
  awards: 0,
  awardPct: null,
  delivered: 0,
  onTimePct: null,
};

const readLine = (r: Row): RfqLine => ({
  id: r.id as string,
  position: r.position as number,
  item: r.item as string,
  brand: (r.brand as string | null) ?? null,
  category: r.category as string,
  unit: r.unit as string,
  qty: Number(r.qty),
  alternativesPolicy: r.alternatives_policy as RfqLine['alternativesPolicy'],
  allowedModels: (r.allowed_models as string | null) ?? null,
  needsSerials: Boolean(r.needs_serials),
  sourceKey: (r.source_key as string | null) ?? null,
});
const readQuoteLine = (r: Row): QuoteLine => ({
  id: r.id as string,
  rfqLineId: r.rfq_line_id as string,
  unitPriceCentavos: num(r.unit_price_centavos),
  qtyAvailable: Number(r.qty_available),
  leadTimeDays: num(r.lead_time_days),
  alternative: (r.alternative as string | null) ?? null,
  alternativeChangesSpecs: Boolean(r.alternative_changes_specs),
  authorised: Boolean(r.authorised_channel),
  warrantyTerms: (r.warranty_terms as string | null) ?? null,
});
const readQuote = (r: Row, lines: Row[]): SupplierQuote => ({
  id: r.id as string,
  inviteId: r.invite_id as string,
  supplierId: r.supplier_company_id as string,
  validUntil: r.valid_until as string,
  deliveryFeeCentavos: Number(r.delivery_fee_centavos),
  deliveryDate: r.delivery_date as string,
  notes: (r.notes as string | null) ?? null,
  submittedAt: r.submitted_at as string,
  lines: lines.filter((l) => l.quote_id === r.id).map(readQuoteLine),
});
const readHold = (r: Row): Hold => ({
  quoteId: r.quote_id as string,
  quoteLineId: r.quote_line_id as string,
  status: r.status as Hold['status'],
  expiresAt: r.expires_at as string,
});
const readMetrics = (r: Row | undefined): Metrics =>
  r
    ? {
        invites: Number(r.invites),
        quotes: Number(r.quotes),
        responseHours: num(r.response_hours),
        awards: Number(r.awards),
        awardPct: num(r.award_pct),
        delivered: Number(r.delivered),
        onTimePct: num(r.on_time_pct),
      }
    : EMPTY_METRICS;
const draftJson = (companyId: string, d: RfqDraft) => ({
  company_id: companyId,
  title: d.title,
  lead_id: d.leadId,
  design_id: d.designId,
  design_version: d.designVersion,
  delivery_address: d.deliveryAddress,
  delivery_region: d.deliveryRegion,
  needed_by: d.neededBy,
  notes: d.notes,
  lines: d.lines.map((l) => ({
    item: l.item,
    brand: l.brand,
    category: l.category,
    unit: l.unit,
    qty: l.qty,
    alternatives_policy: l.alternativesPolicy,
    allowed_models: l.allowedModels,
    needs_serials: l.needsSerials,
    source_key: l.sourceKey,
  })),
});
const PO_COLS =
  'id, number, status, rfq_id, buyer_company_id, supplier_company_id, total_centavos, delivery_date, payment_status';

class SupabaseParts implements PartsService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private names = new Map<string, string>();
  private async name(id: string) {
    if (!this.names.has(id)) {
      const { data } = await (await this.db()).rpc('company_display_name', { p_company: id });
      this.names.set(id, (data as string | null) ?? 'Company');
    }
    return this.names.get(id)!;
  }
  private async poSummary(r: Row): Promise<PoSummary> {
    return {
      id: r.id as string,
      number: r.number as string,
      status: r.status as PoSummary['status'],
      rfqId: r.rfq_id as string,
      buyerName: await this.name(r.buyer_company_id as string),
      supplierName: await this.name(r.supplier_company_id as string),
      totalCentavos: Number(r.total_centavos),
      deliveryDate: r.delivery_date as string,
      paymentStatus: r.payment_status as PoSummary['paymentStatus'],
    };
  }
  private async metrics(id: string): Promise<Metrics> {
    const { data } = await (await this.db()).rpc('supplier_metrics', { p_supplier: id });
    return readMetrics((data as Row[] | null)?.[0]);
  }
  private async rpc(fn: string, args: Row): Promise<PR<unknown>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : ok(data);
  }

  async supplierProfile(companyId: string): Promise<SupplierProfile | null> {
    const { data } = await (await this.db())
      .from('supplier_profiles')
      .select('*')
      .eq('company_id', companyId)
      .maybeSingle();
    return data
      ? {
          active: data.active,
          kind: data.kind,
          regions: data.regions,
          brands: data.brands,
          contactName: data.contact_name,
          contactEmail: data.contact_email,
          contactPhone: data.contact_phone,
        }
      : null;
  }
  async saveSupplierProfile(companyId: string, p: SupplierProfile): Promise<PR> {
    const { error } = await (await this.db()).from('supplier_profiles').upsert({
      company_id: companyId,
      active: p.active,
      kind: p.kind,
      regions: p.regions,
      brands: p.brands,
      contact_name: p.contactName,
      contact_email: p.contactEmail,
      contact_phone: p.contactPhone,
    });
    return error
      ? { ok: false, message: 'Only the owner or an admin can change this.' }
      : ok(undefined);
  }
  async list(companyId: string): Promise<RfqSummary[]> {
    const { data } = await (await this.db())
      .from('supplier_rfqs')
      .select('id, title, status, needed_by, deadline, created_at, supplier_rfq_invites(status)')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    return (data ?? []).map((r) => {
      const inv = (r.supplier_rfq_invites as { status: string }[]) ?? [];
      return {
        id: r.id,
        title: r.title,
        status: r.status,
        neededBy: r.needed_by,
        deadline: r.deadline,
        createdAt: r.created_at,
        invites: inv.length,
        quotes: inv.filter((i) => i.status === 'quoted').length,
      };
    });
  }
  async get(rfqId: string): Promise<RfqDetail | null> {
    const db = await this.db();
    const { data: r } = await db.from('supplier_rfqs').select('*').eq('id', rfqId).maybeSingle();
    if (!r) return null;
    const [lines, invites, quotes, qlines, holds, pos] = await Promise.all([
      db.from('supplier_rfq_lines').select('*').eq('rfq_id', rfqId).order('position'),
      db.from('supplier_rfq_invites').select('*').eq('rfq_id', rfqId).order('invited_at'),
      db.from('supplier_quotes').select('*').eq('rfq_id', rfqId),
      db
        .from('supplier_quote_lines')
        .select('*, supplier_quotes!inner(rfq_id)')
        .eq('supplier_quotes.rfq_id', rfqId),
      db.from('stock_holds').select('*').eq('rfq_id', rfqId),
      db.from('purchase_orders').select(PO_COLS).eq('rfq_id', rfqId).order('number'),
    ]);
    const inviteRows: InviteRow[] = await Promise.all(
      (invites.data ?? []).map(async (i) => ({
        id: i.id,
        supplierId: i.supplier_company_id,
        supplierName: await this.name(i.supplier_company_id),
        status: i.status,
        declineReason: i.decline_reason,
        respondedAt: i.responded_at,
      })),
    );
    const metrics: Record<string, Metrics> = {};
    for (const i of inviteRows) metrics[i.supplierId] = await this.metrics(i.supplierId);
    return {
      id: r.id,
      companyId: r.company_id,
      title: r.title,
      status: r.status,
      leadId: r.lead_id,
      designId: r.design_id,
      designVersion: r.design_version,
      deliveryAddress: r.delivery_address,
      deliveryRegion: r.delivery_region,
      neededBy: r.needed_by,
      deadline: r.deadline,
      notes: r.notes,
      createdAt: r.created_at,
      lines: (lines.data ?? []).map(readLine),
      invites: inviteRows,
      quotes: (quotes.data ?? []).map((q) => readQuote(q, qlines.data ?? [])),
      holds: (holds.data ?? []).map(readHold),
      pos: await Promise.all((pos.data ?? []).map((p) => this.poSummary(p))),
      metrics,
    };
  }
  async save(rfqId: string | null, companyId: string, d: RfqDraft): Promise<PR<string>> {
    const r = await this.rpc('save_rfq', { p_rfq: rfqId, p: draftJson(companyId, d) });
    return r.ok ? ok(r.value as string) : r;
  }
  async directory(rfqId: string): Promise<DirectoryEntry[]> {
    const { data } = await (await this.db()).rpc('supplier_directory', { p_rfq: rfqId });
    return Promise.all(
      ((data as Row[] | null) ?? []).map(async (r) => ({
        companyId: r.company_id as string,
        name: r.name as string,
        kind: r.kind as DirectoryEntry['kind'],
        verificationLevel: r.verification_level as string,
        coversRegion: Boolean(r.covers_region),
        brandMatches: Number(r.brand_matches),
        suggested: Boolean(r.suggested),
        regions: (r.regions as string[]) ?? [],
        brands: (r.brands as string[]) ?? [],
        metrics: await this.metrics(r.company_id as string),
      })),
    );
  }
  async send(rfqId: string, suppliers: string[], deadlineIso: string): Promise<PR> {
    const r = await this.rpc('send_rfq', {
      p_rfq: rfqId,
      p_suppliers: suppliers,
      p_deadline: deadlineIso,
    });
    return r.ok ? ok(undefined) : r;
  }
  async cancel(rfqId: string): Promise<PR> {
    const r = await this.rpc('cancel_rfq', { p_rfq: rfqId });
    return r.ok ? ok(undefined) : r;
  }
  async requestHold(quoteId: string): Promise<PR<number>> {
    const r = await this.rpc('request_stock_hold', { p_quote: quoteId });
    return r.ok ? ok(Number(r.value)) : r;
  }
  async award(rfqId: string, choices: AwardChoice[]): Promise<PR<number>> {
    const r = await this.rpc('award_rfq', {
      p_rfq: rfqId,
      p_choices: choices.map((c) => ({
        rfq_line_id: c.rfqLineId,
        quote_line_id: c.quoteLineId,
        confirm_alternative: c.confirmAlternative,
      })),
    });
    return r.ok ? ok(Number(r.value)) : r;
  }
  async inbox(companyId: string): Promise<InboxItem[]> {
    const { data } = await (await this.db())
      .from('supplier_rfq_invites')
      .select(
        'id, status, invited_at, buyer_company_id, supplier_rfqs(id, title, status, deadline, needed_by, delivery_region)',
      )
      .eq('supplier_company_id', companyId)
      .order('invited_at', { ascending: false });
    return Promise.all(
      (data ?? []).map(async (i) => {
        const r = i.supplier_rfqs as unknown as Row;
        return {
          inviteId: i.id,
          rfqId: r.id as string,
          buyerName: await this.name(i.buyer_company_id),
          title: r.title as string,
          rfqStatus: r.status as InboxItem['rfqStatus'],
          status: i.status,
          deadline: (r.deadline as string | null) ?? null,
          neededBy: r.needed_by as string,
          region: r.delivery_region as string,
          invitedAt: i.invited_at,
        };
      }),
    );
  }
  async invite(inviteId: string): Promise<InviteDetail | null> {
    const db = await this.db();
    const { data: i } = await db
      .from('supplier_rfq_invites')
      .select('*')
      .eq('id', inviteId)
      .maybeSingle();
    if (!i) return null;
    const [rfq, lines, quote, holds, po] = await Promise.all([
      db.from('supplier_rfqs').select('*').eq('id', i.rfq_id).single(),
      db.from('supplier_rfq_lines').select('*').eq('rfq_id', i.rfq_id).order('position'),
      db.from('supplier_quotes').select('*').eq('invite_id', inviteId).maybeSingle(),
      db
        .from('stock_holds')
        .select('*')
        .eq('rfq_id', i.rfq_id)
        .eq('supplier_company_id', i.supplier_company_id),
      db
        .from('purchase_orders')
        .select('id')
        .eq('rfq_id', i.rfq_id)
        .eq('supplier_company_id', i.supplier_company_id)
        .maybeSingle(),
    ]);
    if (!rfq.data) return null;
    let q: SupplierQuote | null = null;
    if (quote.data) {
      const { data: ql } = await db
        .from('supplier_quote_lines')
        .select('*')
        .eq('quote_id', quote.data.id);
      q = readQuote(quote.data, ql ?? []);
    }
    const r = rfq.data;
    return {
      inviteId: i.id,
      status: i.status,
      declineReason: i.decline_reason,
      rfq: {
        id: r.id,
        title: r.title,
        status: r.status,
        buyerName: await this.name(r.company_id),
        deliveryAddress: r.delivery_address,
        deliveryRegion: r.delivery_region,
        neededBy: r.needed_by,
        deadline: r.deadline,
        notes: r.notes,
      },
      lines: (lines.data ?? []).map(readLine),
      quote: q,
      holds: (holds.data ?? []).map(readHold),
      poId: po.data?.id ?? null,
    };
  }
  async submitQuote(inviteId: string, q: QuoteInput): Promise<PR> {
    const r = await this.rpc('submit_supplier_quote', {
      p_invite: inviteId,
      p: {
        valid_until: q.validUntil,
        delivery_fee_centavos: q.deliveryFeeCentavos,
        delivery_date: q.deliveryDate,
        notes: q.notes,
        lines: q.lines.map((l) => ({
          rfq_line_id: l.rfqLineId,
          unit_price_centavos: l.unitPriceCentavos,
          qty_available: l.qtyAvailable,
          lead_time_days: l.leadTimeDays,
          alternative: l.alternative,
          alternative_changes_specs: l.alternativeChangesSpecs,
          authorised_channel: l.authorised,
          warranty_terms: l.warrantyTerms,
        })),
      },
    });
    return r.ok ? ok(undefined) : r;
  }
  async decline(inviteId: string, reason: string): Promise<PR> {
    const r = await this.rpc('decline_rfq_invite', { p_invite: inviteId, p_reason: reason });
    return r.ok ? ok(undefined) : r;
  }
  async respondHold(quoteId: string, confirm: boolean): Promise<PR> {
    const r = await this.rpc('respond_stock_hold', { p_quote: quoteId, p_confirm: confirm });
    return r.ok ? ok(undefined) : r;
  }
  async orders(companyId: string, side: 'buyer' | 'supplier'): Promise<PoSummary[]> {
    const { data } = await (
      await this.db()
    )
      .from('purchase_orders')
      .select(PO_COLS)
      .eq(side === 'buyer' ? 'buyer_company_id' : 'supplier_company_id', companyId)
      .order('created_at', { ascending: false });
    return Promise.all((data ?? []).map((p) => this.poSummary(p)));
  }
  async po(poId: string): Promise<PoDetail | null> {
    const db = await this.db();
    const { data: p } = await db.from('purchase_orders').select('*').eq('id', poId).maybeSingle();
    if (!p) return null;
    const [lines, serials, rfq, quote, buyerMember] = await Promise.all([
      db.from('purchase_order_lines').select('*').eq('po_id', poId),
      db.from('serials').select('po_line_id, serial').eq('po_id', poId).order('serial'),
      db.from('supplier_rfqs').select('title').eq('id', p.rfq_id).single(),
      db.from('supplier_quotes').select('notes').eq('id', p.quote_id).maybeSingle(),
      db.rpc('is_member', { target: p.buyer_company_id }),
    ]);
    let photo: string | null = null;
    if (p.pod_photo_path) {
      const { data } = await db.storage.from('parts-files').createSignedUrl(p.pod_photo_path, 600);
      photo = data?.signedUrl ?? null;
    }
    return {
      ...(await this.poSummary(p)),
      role: buyerMember.data === true ? 'buyer' : 'supplier',
      rfqTitle: rfq.data?.title ?? '',
      itemsCentavos: Number(p.items_centavos),
      deliveryFeeCentavos: Number(p.delivery_fee_centavos),
      deliveryAddress: p.delivery_address,
      paymentNote: p.payment_note,
      tracking: p.tracking,
      dispatchedAt: p.dispatched_at,
      deliveredAt: p.delivered_at,
      receivedBy: p.received_by,
      podPhotoUrl: photo,
      createdAt: p.created_at,
      supplierNotes: quote.data?.notes ?? null,
      lines: (lines.data ?? []).map(
        (l): PoLine => ({
          id: l.id,
          item: l.item,
          unit: l.unit,
          qty: Number(l.qty),
          unitPriceCentavos: Number(l.unit_price_centavos),
          lineTotalCentavos: Number(l.line_total_centavos),
          alternative: l.alternative,
          needsSerials: l.needs_serials,
          serials: (serials.data ?? []).filter((s) => s.po_line_id === l.id).map((s) => s.serial),
        }),
      ),
    };
  }
  async dispatch(poId: string, tracking: string): Promise<PR> {
    const r = await this.rpc('dispatch_po', { p_po: poId, p_tracking: tracking });
    return r.ok ? ok(undefined) : r;
  }
  async uploadPodPhoto(poId: string, file: File): Promise<PR<string>> {
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024)
      return { ok: false, message: 'Use a photo under 10 MB.' };
    const path = `po/${poId}/${randomUUID()}.${file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'}`;
    const { error } = await (await this.db()).storage
      .from('parts-files')
      .upload(path, file, { contentType: file.type });
    return error ? { ok: false, message: 'Could not upload the photo. Try again.' } : ok(path);
  }
  async confirmDelivery(
    poId: string,
    receivedBy: string,
    photoPath: string,
    serials: Record<string, string[]>,
  ): Promise<PR> {
    const r = await this.rpc('confirm_po_delivery', {
      p_po: poId,
      p_received_by: receivedBy,
      p_photo_path: photoPath,
      p_serials: serials,
    });
    return r.ok ? ok(undefined) : r;
  }
  async markPaid(poId: string, note: string): Promise<PR> {
    const r = await this.rpc('mark_po_paid', { p_po: poId, p_note: note });
    return r.ok ? ok(undefined) : r;
  }
}

// ================================================================ local test stand-in
// Mirrors the database functions closely enough for the browser tests (AUTH_DRIVER=fake).
interface FRfq {
  id: string;
  companyId: string;
  leadId: string | null;
  designId: string | null;
  designVersion: number | null;
  title: string;
  deliveryAddress: string;
  deliveryRegion: string;
  neededBy: string;
  deadline: string | null;
  status: RfqDetail['status'];
  notes: string | null;
  createdAt: string;
  lines: RfqLine[];
}
interface FInvite {
  id: string;
  rfqId: string;
  buyerId: string;
  supplierId: string;
  status: InviteRow['status'];
  declineReason: string | null;
  invitedAt: string;
  respondedAt: string | null;
}
interface FHold extends Hold {
  id: string;
  rfqId: string;
}
interface FPo
  extends Omit<
    PoDetail,
    'role' | 'rfqTitle' | 'buyerName' | 'supplierName' | 'podPhotoUrl' | 'supplierNotes'
  > {
  buyerId: string;
  supplierId: string;
  quoteId: string;
  leadId: string | null;
  podPhotoPath: string | null;
}
interface PStore {
  profiles: Map<string, SupplierProfile>;
  rfqs: Map<string, FRfq>;
  invites: Map<string, FInvite>;
  quotes: Map<string, SupplierQuote & { rfqId: string; buyerId: string }>;
  holds: FHold[];
  pos: Map<string, FPo>;
  notifications: { companyId: string; kind: string; subject: string }[];
}
const g = globalThis as unknown as { __vsFakeParts?: PStore };
export const fakeParts: PStore = (g.__vsFakeParts ??= {
  profiles: new Map(),
  rfqs: new Map(),
  invites: new Map(),
  quotes: new Map(),
  holds: [],
  pos: new Map(),
  notifications: [],
});
const today = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const cname = (id: string) => {
  const c = fakeCompanies.companies.get(id);
  return c ? (c.tradeName ?? c.legalName) : 'Company';
};

class FakeParts implements PartsService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async buyer(companyId: string) {
    return ['owner', 'admin', 'engineer'].includes((await this.role(companyId)) ?? '');
  }
  private async seller(companyId: string) {
    return ['owner', 'admin', 'sales'].includes((await this.role(companyId)) ?? '');
  }
  private notify(companyId: string, kind: string, subject: string) {
    fakeParts.notifications.push({ companyId, kind, subject });
  }
  private lapse() {
    const now = new Date().toISOString();
    for (const h of fakeParts.holds)
      if ((h.status === 'requested' || h.status === 'confirmed') && h.expiresAt < now)
        h.status = 'lapsed';
  }
  private metrics(id: string): Metrics {
    const inv = [...fakeParts.invites.values()].filter((i) => i.supplierId === id);
    const quoted = inv.filter((i) => i.status === 'quoted');
    const pos = [...fakeParts.pos.values()].filter((p) => p.supplierId === id);
    const responded = inv.filter((i) => i.respondedAt);
    const delivered = pos.filter((p) => p.status === 'delivered');
    return {
      invites: inv.length,
      quotes: quoted.length,
      responseHours: responded.length
        ? Math.round(
            (responded.reduce(
              (a, i) => a + (Date.parse(i.respondedAt!) - Date.parse(i.invitedAt)),
              0,
            ) /
              responded.length /
              3_600_000) *
              10,
          ) / 10
        : null,
      awards: new Set(pos.map((p) => p.rfqId)).size,
      awardPct: quoted.length
        ? Math.round(
            (100 * quoted.filter((i) => pos.some((p) => p.rfqId === i.rfqId)).length) /
              quoted.length,
          )
        : null,
      delivered: delivered.length,
      onTimePct: delivered.length
        ? Math.round(
            (100 *
              delivered.filter((p) => (p.deliveredAt ?? '').slice(0, 10) <= p.deliveryDate)
                .length) /
              delivered.length,
          )
        : null,
    };
  }
  private summary(p: FPo): PoSummary {
    return {
      id: p.id,
      number: p.number,
      status: p.status,
      rfqId: p.rfqId,
      buyerName: cname(p.buyerId),
      supplierName: cname(p.supplierId),
      totalCentavos: p.totalCentavos,
      deliveryDate: p.deliveryDate,
      paymentStatus: p.paymentStatus,
    };
  }

  async supplierProfile(companyId: string) {
    return fakeParts.profiles.get(companyId) ?? null;
  }
  async saveSupplierProfile(companyId: string, p: SupplierProfile): Promise<PR> {
    const r = await this.role(companyId);
    if (r !== 'owner' && r !== 'admin')
      return { ok: false, message: 'Only the owner or an admin can change this.' };
    fakeParts.profiles.set(companyId, p);
    return ok(undefined);
  }
  async list(companyId: string): Promise<RfqSummary[]> {
    if (!(await this.role(companyId))) return [];
    return [...fakeParts.rfqs.values()]
      .filter((r) => r.companyId === companyId)
      .reverse()
      .map((r) => {
        const inv = [...fakeParts.invites.values()].filter((i) => i.rfqId === r.id);
        return {
          id: r.id,
          title: r.title,
          status: r.status,
          neededBy: r.neededBy,
          deadline: r.deadline,
          createdAt: r.createdAt,
          invites: inv.length,
          quotes: inv.filter((i) => i.status === 'quoted').length,
        };
      });
  }
  async get(rfqId: string): Promise<RfqDetail | null> {
    this.lapse();
    const r = fakeParts.rfqs.get(rfqId);
    if (!r || !(await this.role(r.companyId))) return null;
    const invites = [...fakeParts.invites.values()].filter((i) => i.rfqId === rfqId);
    return {
      ...r,
      lines: r.lines,
      invites: invites.map((i) => ({
        id: i.id,
        supplierId: i.supplierId,
        supplierName: cname(i.supplierId),
        status: i.status,
        declineReason: i.declineReason,
        respondedAt: i.respondedAt,
      })),
      quotes: [...fakeParts.quotes.values()].filter((q) => q.rfqId === rfqId),
      holds: fakeParts.holds.filter((h) => h.rfqId === rfqId),
      pos: [...fakeParts.pos.values()].filter((p) => p.rfqId === rfqId).map((p) => this.summary(p)),
      metrics: Object.fromEntries(invites.map((i) => [i.supplierId, this.metrics(i.supplierId)])),
    };
  }
  async save(rfqId: string | null, companyId: string, d: RfqDraft): Promise<PR<string>> {
    const existing = rfqId ? fakeParts.rfqs.get(rfqId) : null;
    if (rfqId && (!existing || !(await this.role(existing.companyId))))
      return fail('request not found');
    if (existing && existing.status !== 'draft') return fail('request already sent');
    const company = existing?.companyId ?? companyId;
    if (!(await this.buyer(company)))
      return fail('only the owner, an admin or an engineer can request parts prices');
    if (d.neededBy < today()) return fail('needed-by date is in the past');
    let leadId = d.leadId;
    if (d.designId) {
      const des = fakeStudio.designs.get(d.designId);
      if (
        !des ||
        des.companyId !== company ||
        !des.versions.some((v) => v.version === d.designVersion)
      )
        return fail('design not found');
      leadId = des.leadId;
    }
    const id = existing?.id ?? randomUUID();
    fakeParts.rfqs.set(id, {
      id,
      companyId: company,
      leadId,
      designId: d.designId,
      designVersion: d.designId ? d.designVersion : null,
      title: d.title,
      deliveryAddress: d.deliveryAddress,
      deliveryRegion: d.deliveryRegion,
      neededBy: d.neededBy,
      deadline: null,
      status: 'draft',
      notes: d.notes.trim() || null,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      lines: d.lines.map((l, i) => ({ ...l, id: randomUUID(), position: i + 1 })),
    });
    return ok(id);
  }
  async directory(rfqId: string): Promise<DirectoryEntry[]> {
    const r = fakeParts.rfqs.get(rfqId);
    if (!r || !(await this.role(r.companyId))) return [];
    const brands = new Set(r.lines.map((l) => l.brand?.toLowerCase()).filter(Boolean));
    return [...fakeParts.profiles.entries()]
      .filter(([id, p]) => p.active && id !== r.companyId)
      .map(([id, p]) => {
        const level = fakeCompanies.companies.get(id)?.verificationLevel ?? 'unverified';
        const covers = p.regions.includes(r.deliveryRegion as never);
        const matches = p.brands.filter((b) => brands.has(b.toLowerCase())).length;
        return {
          companyId: id,
          name: cname(id),
          kind: p.kind,
          verificationLevel: level,
          coversRegion: covers,
          brandMatches: matches,
          suggested: covers && level !== 'unverified' && (brands.size === 0 || matches > 0),
          regions: p.regions,
          brands: p.brands,
          metrics: this.metrics(id),
        };
      })
      .sort(
        (a, b) =>
          Number(b.suggested) - Number(a.suggested) ||
          b.brandMatches - a.brandMatches ||
          a.name.localeCompare(b.name),
      );
  }
  async send(rfqId: string, suppliers: string[], deadlineIso: string): Promise<PR> {
    const r = fakeParts.rfqs.get(rfqId);
    if (!r || !(await this.role(r.companyId))) return fail('request not found');
    if (!(await this.buyer(r.companyId)))
      return fail('only the owner, an admin or an engineer can request parts prices');
    if (r.status !== 'draft') return fail('request already sent');
    const set = [...new Set(suppliers)];
    if (set.length < 2 || set.length > 8) return fail('choose 2 to 8 suppliers');
    const ms = Date.parse(deadlineIso) - Date.now();
    if (!(ms >= 2 * 3_600_000 - 60_000 && ms <= 14 * 86_400_000))
      return fail('deadline must be 2 hours to 14 days from now');
    if (set.some((s) => s === r.companyId || !fakeParts.profiles.get(s)?.active))
      return fail('not a supplier');
    r.status = 'open';
    r.deadline = new Date(deadlineIso).toISOString();
    for (const s of set) {
      const id = randomUUID();
      fakeParts.invites.set(id, {
        id,
        rfqId,
        buyerId: r.companyId,
        supplierId: s,
        status: 'invited',
        declineReason: null,
        invitedAt: new Date().toISOString(),
        respondedAt: null,
      });
      this.notify(s, 'rfq_new', `New parts price request from ${cname(r.companyId)}`);
    }
    return ok(undefined);
  }
  async cancel(rfqId: string): Promise<PR> {
    const r = fakeParts.rfqs.get(rfqId);
    if (!r || !(await this.role(r.companyId))) return fail('request not found');
    if (!(await this.buyer(r.companyId)))
      return fail('only the owner, an admin or an engineer can request parts prices');
    if (r.status !== 'draft' && r.status !== 'open') return fail('request already awarded');
    r.status = 'cancelled';
    for (const h of fakeParts.holds)
      if (h.rfqId === rfqId && ['requested', 'confirmed'].includes(h.status)) h.status = 'released';
    return ok(undefined);
  }
  async requestHold(quoteId: string): Promise<PR<number>> {
    const q = fakeParts.quotes.get(quoteId);
    if (!q || !(await this.role(q.buyerId))) return fail('quote not found');
    if (!(await this.buyer(q.buyerId)))
      return fail('only the owner, an admin or an engineer can request parts prices');
    if (fakeParts.rfqs.get(q.rfqId)?.status !== 'open') return fail('request already awarded');
    if (q.validUntil < today()) return fail('this quote has expired');
    this.lapse();
    const lines = q.lines.filter(
      (l) =>
        l.unitPriceCentavos !== null &&
        l.qtyAvailable > 0 &&
        !fakeParts.holds.some(
          (h) => h.quoteLineId === l.id && ['requested', 'confirmed'].includes(h.status),
        ),
    );
    if (lines.length === 0) return fail('nothing to hold');
    for (const l of lines)
      fakeParts.holds.push({
        id: randomUUID(),
        rfqId: q.rfqId,
        quoteId,
        quoteLineId: l.id,
        status: 'requested',
        expiresAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
      });
    this.notify(q.supplierId, 'hold_requested', 'Hold requested');
    return ok(lines.length);
  }
  async award(rfqId: string, choices: AwardChoice[]): Promise<PR<number>> {
    const r = fakeParts.rfqs.get(rfqId);
    if (!r || !(await this.role(r.companyId))) return fail('request not found');
    if (!(await this.buyer(r.companyId)))
      return fail('only the owner, an admin or an engineer can request parts prices');
    if (r.status !== 'open') return fail('request already awarded');
    if (choices.length === 0) return fail('choose a supplier for at least one line');
    if (new Set(choices.map((c) => c.rfqLineId)).size !== choices.length)
      return fail('one supplier per line');
    const picks: { line: RfqLine; ql: QuoteLine; quote: SupplierQuote & { rfqId: string } }[] = [];
    for (const c of choices) {
      const line = r.lines.find((l) => l.id === c.rfqLineId);
      const quote = [...fakeParts.quotes.values()].find(
        (q) =>
          q.rfqId === rfqId &&
          q.lines.some((l) => l.id === c.quoteLineId) &&
          fakeParts.invites.get(q.inviteId)?.status === 'quoted',
      );
      const ql = quote?.lines.find((l) => l.id === c.quoteLineId);
      if (!line || !quote || !ql || ql.rfqLineId !== line.id)
        return fail('choice does not match the request');
      if (ql.unitPriceCentavos === null) return fail('that supplier did not price this line');
      if (quote.validUntil < today()) return fail('this quote has expired');
      if (ql.alternative && !c.confirmAlternative)
        return fail('confirm each alternative before awarding');
      if (ql.alternativeChangesSpecs && r.designId) {
        const d = fakeStudio.designs.get(r.designId);
        const signed = d?.versions.find((v) => v.version === r.designVersion)?.signedOff;
        const newer = d?.versions.some((v) => v.version > (r.designVersion ?? 0) && v.signedOff);
        if (signed && !newer) return fail('alternative changes a signed design');
      }
      picks.push({ line, ql, quote });
    }
    const year = today().slice(0, 4);
    const bySupplier = new Map<string, typeof picks>();
    for (const p of picks)
      bySupplier.set(p.quote.supplierId, [...(bySupplier.get(p.quote.supplierId) ?? []), p]);
    for (const [supplierId, list] of bySupplier) {
      const seq =
        [...fakeParts.pos.values()].filter(
          (p) => p.buyerId === r.companyId && p.number.startsWith(`PO-${year}-`),
        ).length + 1;
      const quote = list[0]!.quote;
      const lines: PoLine[] = list.map(({ line, ql }) => ({
        id: randomUUID(),
        item: line.item,
        unit: line.unit,
        qty: line.qty,
        unitPriceCentavos: ql.unitPriceCentavos!,
        lineTotalCentavos: lineTotal(line.qty, ql.unitPriceCentavos!),
        alternative: ql.alternative,
        needsSerials: line.needsSerials,
        serials: [],
      }));
      const items = lines.reduce((a, l) => a + l.lineTotalCentavos, 0);
      const id = randomUUID();
      fakeParts.pos.set(id, {
        id,
        number: `PO-${year}-${String(seq).padStart(4, '0')}`,
        status: 'issued',
        rfqId,
        buyerId: r.companyId,
        supplierId,
        quoteId: quote.id,
        leadId: r.leadId,
        itemsCentavos: items,
        deliveryFeeCentavos: quote.deliveryFeeCentavos,
        totalCentavos: items + quote.deliveryFeeCentavos,
        deliveryAddress: r.deliveryAddress,
        deliveryDate: quote.deliveryDate,
        paymentStatus: 'offline',
        paymentNote: null,
        tracking: null,
        dispatchedAt: null,
        deliveredAt: null,
        receivedBy: null,
        podPhotoPath: null,
        createdAt: new Date().toISOString(),
        lines,
      });
      this.notify(supplierId, 'po_issued', `Purchase order from ${cname(r.companyId)}`);
    }
    r.status = 'awarded';
    for (const h of fakeParts.holds)
      if (h.rfqId === rfqId && ['requested', 'confirmed'].includes(h.status)) h.status = 'released';
    return ok(bySupplier.size);
  }
  async inbox(companyId: string): Promise<InboxItem[]> {
    if (!(await this.role(companyId))) return [];
    return [...fakeParts.invites.values()]
      .filter((i) => i.supplierId === companyId)
      .reverse()
      .map((i) => {
        const r = fakeParts.rfqs.get(i.rfqId)!;
        return {
          inviteId: i.id,
          rfqId: r.id,
          buyerName: cname(r.companyId),
          title: r.title,
          rfqStatus: r.status,
          status: i.status,
          deadline: r.deadline,
          neededBy: r.neededBy,
          region: r.deliveryRegion,
          invitedAt: i.invitedAt,
        };
      });
  }
  async invite(inviteId: string): Promise<InviteDetail | null> {
    this.lapse();
    const i = fakeParts.invites.get(inviteId);
    if (!i || !(await this.role(i.supplierId))) return null;
    const r = fakeParts.rfqs.get(i.rfqId)!;
    const quote = [...fakeParts.quotes.values()].find((q) => q.inviteId === inviteId) ?? null;
    return {
      inviteId,
      status: i.status,
      declineReason: i.declineReason,
      rfq: {
        id: r.id,
        title: r.title,
        status: r.status,
        buyerName: cname(r.companyId),
        deliveryAddress: r.deliveryAddress,
        deliveryRegion: r.deliveryRegion,
        neededBy: r.neededBy,
        deadline: r.deadline,
        notes: r.notes,
      },
      lines: r.lines,
      quote,
      holds: quote ? fakeParts.holds.filter((h) => h.quoteId === quote.id) : [],
      poId:
        [...fakeParts.pos.values()].find((p) => p.rfqId === r.id && p.supplierId === i.supplierId)
          ?.id ?? null,
    };
  }
  async submitQuote(inviteId: string, q: QuoteInput): Promise<PR> {
    const i = fakeParts.invites.get(inviteId);
    if (!i || !(await this.role(i.supplierId))) return fail('request not found');
    if (!(await this.seller(i.supplierId)))
      return fail('only the owner, an admin or sales can quote');
    const r = fakeParts.rfqs.get(i.rfqId)!;
    if (
      r.status !== 'open' ||
      !['invited', 'quoted'].includes(i.status) ||
      (r.deadline ?? '') < new Date().toISOString()
    )
      return fail('this request is closed');
    const existing = [...fakeParts.quotes.values()].find((x) => x.inviteId === inviteId);
    this.lapse();
    if (
      existing &&
      fakeParts.holds.some(
        (h) => h.quoteId === existing.id && ['requested', 'confirmed'].includes(h.status),
      )
    )
      return fail('a stock hold is active on this quote');
    if (q.validUntil < today() || q.deliveryDate < today())
      return fail('dates must be today or later');
    const ids = new Set(r.lines.map((l) => l.id));
    if (
      q.lines.some((l) => !ids.has(l.rfqLineId)) ||
      new Set(q.lines.map((l) => l.rfqLineId)).size !== q.lines.length
    )
      return fail('lines do not match the request');
    if (!q.lines.some((l) => l.unitPriceCentavos !== null))
      return fail('price at least one line, or decline');
    const id = existing?.id ?? randomUUID();
    fakeParts.quotes.set(id, {
      id,
      inviteId,
      rfqId: r.id,
      buyerId: r.companyId,
      supplierId: i.supplierId,
      validUntil: q.validUntil,
      deliveryFeeCentavos: q.deliveryFeeCentavos,
      deliveryDate: q.deliveryDate,
      notes: q.notes.trim() || null,
      submittedAt: new Date().toISOString(),
      lines: q.lines.map((l) => ({
        id: randomUUID(),
        rfqLineId: l.rfqLineId,
        unitPriceCentavos: l.unitPriceCentavos,
        qtyAvailable: l.qtyAvailable,
        leadTimeDays: l.leadTimeDays,
        alternative: l.alternative?.trim() || null,
        alternativeChangesSpecs: Boolean(l.alternative?.trim()) && l.alternativeChangesSpecs,
        authorised: l.authorised,
        warrantyTerms: l.warrantyTerms?.trim() || null,
      })),
    });
    i.status = 'quoted';
    i.respondedAt ??= new Date().toISOString();
    this.notify(r.companyId, 'rfq_quote', `Quote received for ${r.title}`);
    return ok(undefined);
  }
  async decline(inviteId: string, reason: string): Promise<PR> {
    const i = fakeParts.invites.get(inviteId);
    if (!i || !(await this.role(i.supplierId))) return fail('request not found');
    if (!(await this.seller(i.supplierId)))
      return fail('only the owner, an admin or sales can quote');
    if (fakeParts.rfqs.get(i.rfqId)?.status !== 'open' || !['invited', 'quoted'].includes(i.status))
      return fail('this request is closed');
    if (reason.trim().length < 5) return fail('give a reason');
    i.status = 'declined';
    i.declineReason = reason.trim();
    i.respondedAt = new Date().toISOString();
    return ok(undefined);
  }
  async respondHold(quoteId: string, confirm: boolean): Promise<PR> {
    const q = fakeParts.quotes.get(quoteId);
    if (!q || !(await this.role(q.supplierId))) return fail('quote not found');
    if (!(await this.seller(q.supplierId)))
      return fail('only the owner, an admin or sales can quote');
    this.lapse();
    const holds = fakeParts.holds.filter((h) => h.quoteId === quoteId && h.status === 'requested');
    if (holds.length === 0) return fail('no hold to answer');
    for (const h of holds) h.status = confirm ? 'confirmed' : 'declined';
    this.notify(q.buyerId, 'hold_answered', confirm ? 'Stock held' : 'Hold declined');
    return ok(undefined);
  }
  async orders(companyId: string, side: 'buyer' | 'supplier'): Promise<PoSummary[]> {
    if (!(await this.role(companyId))) return [];
    return [...fakeParts.pos.values()]
      .filter((p) => (side === 'buyer' ? p.buyerId : p.supplierId) === companyId)
      .reverse()
      .map((p) => this.summary(p));
  }
  async po(poId: string): Promise<PoDetail | null> {
    const p = fakeParts.pos.get(poId);
    if (!p) return null;
    const role = (await this.role(p.buyerId))
      ? 'buyer'
      : (await this.role(p.supplierId))
        ? 'supplier'
        : null;
    if (!role) return null;
    const { buyerId: _b, supplierId: _s, quoteId, leadId: _l, podPhotoPath, ...rest } = p;
    void _b;
    void _s;
    void _l;
    return {
      ...rest,
      ...this.summary(p),
      role,
      rfqTitle: fakeParts.rfqs.get(p.rfqId)?.title ?? '',
      podPhotoUrl: podPhotoPath ? null : null,
      supplierNotes: fakeParts.quotes.get(quoteId)?.notes ?? null,
    };
  }
  async dispatch(poId: string, tracking: string): Promise<PR> {
    const p = fakeParts.pos.get(poId);
    if (!p || !(await this.role(p.supplierId))) return fail('order not found');
    if (!(await this.seller(p.supplierId)))
      return fail('only the owner, an admin or sales can quote');
    if (p.status !== 'issued') return fail('order already dispatched');
    p.status = 'dispatched';
    p.dispatchedAt = new Date().toISOString();
    p.tracking = tracking.trim() || null;
    this.notify(p.buyerId, 'po_dispatched', `${p.number} is on its way`);
    return ok(undefined);
  }
  async uploadPodPhoto(poId: string, file: File): Promise<PR<string>> {
    const p = fakeParts.pos.get(poId);
    if (!p || !(await this.buyer(p.buyerId)) || !['issued', 'dispatched'].includes(p.status))
      return { ok: false, message: 'Could not upload the photo. Try again.' };
    if (!file.type.startsWith('image/')) return { ok: false, message: 'Use a photo under 10 MB.' };
    return ok(`po/${poId}/${randomUUID()}.jpg`);
  }
  async confirmDelivery(
    poId: string,
    receivedBy: string,
    photoPath: string,
    serials: Record<string, string[]>,
  ): Promise<PR> {
    const p = fakeParts.pos.get(poId);
    if (!p || !(await this.role(p.buyerId))) return fail('order not found');
    if (!(await this.buyer(p.buyerId)))
      return fail('only the owner, an admin or an engineer can request parts prices');
    if (!['issued', 'dispatched'].includes(p.status)) return fail('order already delivered');
    if (receivedBy.trim().length < 2) return fail('write who received the delivery');
    if (!photoPath.startsWith(`po/${poId}/`)) return fail('add a photo of the delivery');
    const lists = new Map<string, string[]>();
    for (const l of p.lines.filter((x) => x.needsSerials)) {
      const list = [...new Set((serials[l.id] ?? []).map((s) => s.trim()).filter(Boolean))];
      if (list.length !== l.qty) return fail(`enter ${l.qty} serial numbers for ${l.item}`);
      lists.set(l.id, list.sort());
    }
    for (const l of p.lines) l.serials = lists.get(l.id) ?? [];
    p.status = 'delivered';
    p.deliveredAt = new Date().toISOString();
    p.receivedBy = receivedBy.trim();
    p.podPhotoPath = photoPath;
    const r = fakeParts.rfqs.get(p.rfqId)!;
    if (
      [...fakeParts.pos.values()]
        .filter((x) => x.rfqId === r.id)
        .every((x) => ['delivered', 'cancelled'].includes(x.status))
    )
      r.status = 'closed';
    this.notify(p.supplierId, 'po_delivered', `${p.number} delivered`);
    return ok(undefined);
  }
  async markPaid(poId: string, note: string): Promise<PR> {
    const p = fakeParts.pos.get(poId);
    if (!p || !(await this.role(p.buyerId))) return fail('order not found');
    const r = await this.role(p.buyerId);
    if (r !== 'owner' && r !== 'admin')
      return fail('only the owner or an admin can record payments');
    if (note.trim().length < 3) return fail('write the payment reference');
    if (p.paymentStatus !== 'offline') return fail('this order is already paid');
    p.paymentStatus = 'paid';
    p.paymentNote = note.trim();
    return ok(undefined);
  }
}

export function getPartsService(): PartsService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeParts() : d === 'supabase' ? new SupabaseParts() : null;
}
