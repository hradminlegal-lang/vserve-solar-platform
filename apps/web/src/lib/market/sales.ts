/**
 * After payment: shipping with serials, delivery, release to the seller, cancelling, disputes and the
 * VServe staff queue, the same way for shop orders, parts purchase orders and project stages.
 * Every rule and amount is worked out in the database (settle_sale and friends).
 */
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeParts } from '../parts/service';
import { fakeQuotes } from '../quotes/service';
import { fakeSettleReferral } from '../referrals/fake';
import { createSupabaseServerClient } from '../supabase/server';
import { fakeCustomerOf, fakeOrders, type OR } from './orders';
import { fakeShop } from './service';

export type SaleKind = 'order' | 'po' | 'milestone';
export interface SaleItem {
  id: string;
  name: string;
  qty: number;
  needsSerials: boolean;
  serials: string[];
}
export interface SaleDispute {
  id: string;
  openedRole: 'buyer' | 'seller';
  reason: string;
  photos: string[];
  status: 'open' | 'resolved';
  dueAt: string;
  resolution: string | null;
  refundCentavos: number | null;
}
export interface SaleStatus {
  state: 'none' | 'held' | 'disputed' | 'released' | 'refunded';
  /** The caller's side; null when they may look but not act. */
  side: 'buyer' | 'seller' | null;
  releaseAt: string | null;
  doneAt: string | null;
  shippedAt: string | null;
  tracking: string | null;
  items: SaleItem[] | null;
  dispute: SaleDispute | null;
  refund: { amountCentavos: number; done: boolean } | null;
  /** Only for the seller's side and VServe. */
  payout: {
    grossCentavos: number;
    commissionCentavos: number;
    referralCentavos: number;
    amountCentavos: number;
    status: 'pending' | 'paid';
    reference: string | null;
  } | null;
}
export interface SalesQueue {
  disputes: {
    id: string;
    label: string;
    sellerName: string;
    openedRole: 'buyer' | 'seller';
    reason: string;
    photos: string[];
    dueAt: string;
    totalCentavos: number;
    upheld12m: number;
  }[];
  payouts: {
    id: string;
    label: string;
    sellerName: string;
    grossCentavos: number;
    commissionCentavos: number;
    referralCentavos: number;
    amountCentavos: number;
    createdAt: string;
  }[];
  refunds: {
    id: string;
    label: string;
    paymentId: string;
    amountCentavos: number;
    reason: string;
    status: 'pending' | 'processing' | 'failed';
    providerRefundId: string | null;
    error: string | null;
    createdAt: string;
  }[];
  odoo: {
    id: string;
    label: string;
    kind: 'order' | 'cancel';
    status: 'pending' | 'failed';
    attempts: number;
    error: string | null;
  }[];
}

export interface SaleService {
  status(kind: SaleKind, id: string): Promise<SaleStatus | null>;
  /** VServe's commission on shop and parts orders, % of the item total. */
  commissionPct(): Promise<number | null>;
  ship(orderId: string, tracking: string, serials: Record<string, string[]>): Promise<OR>;
  /** The seller says it was delivered, or the installer says the stage is done. */
  markDone(kind: SaleKind, id: string): Promise<OR>;
  confirm(kind: 'order' | 'milestone', id: string): Promise<OR>;
  cancel(orderId: string, reason: string): Promise<OR>;
  uploadPhoto(kind: SaleKind, id: string, file: File): Promise<OR<string>>;
  dispute(kind: SaleKind, id: string, reason: string, photos: string[]): Promise<OR>;
  photoUrls(paths: string[]): Promise<string[]>;
  queue(): Promise<SalesQueue | null>;
  resolve(disputeId: string, refundCentavos: number, note: string): Promise<OR>;
  payoutPaid(payoutId: string, reference: string): Promise<OR>;
  refundDone(refundId: string, reference: string): Promise<OR>;
  refundRetry(refundId: string): Promise<OR>;
  odooRetry(jobId: string): Promise<OR>;
  odooSku(listingId: string): Promise<string | null>;
  setOdooSku(listingId: string, sku: string): Promise<OR>;
}

const MESSAGES: Record<string, string> = {
  'sale not found': 'This order was not found.',
  'order not found': 'This order was not found.',
  'milestone not found': 'This stage was not found.',
  'listing not found': 'That listing was not found.',
  'only the owner, an admin or sales can ship orders':
    'Only the owner, an admin or sales can ship orders.',
  'this order cannot be shipped now': 'This order cannot be shipped now.',
  'ship the order first': 'Ship the order first.',
  'this order cannot be confirmed now': 'This order cannot be confirmed now.',
  'only paid orders that have not shipped can be cancelled':
    'This order has already shipped, so it cannot be cancelled. Report a problem instead.',
  'write a reason': 'Write a reason.',
  'delivery cannot be recorded now': 'Delivery cannot be recorded now.',
  'this stage cannot be marked done now': 'This stage cannot be marked done now.',
  'this stage cannot be confirmed now': 'This stage cannot be confirmed now.',
  'a problem is already reported': 'A problem is already reported. VServe is looking at it.',
  'the payment is no longer held, so contact VServe':
    'VServe no longer holds this payment. Contact VServe for help.',
  'describe the problem in 10 to 2,000 characters':
    'Describe the problem in 10 to 2,000 characters.',
  'add up to 5 photos': 'Add up to 5 photos.',
  'photo not found': 'Could not attach the photos. Try again.',
  'the refund must be between 0 and the amount paid':
    'The refund must be between ₱0 and the amount paid.',
  'nothing is held for this sale': 'No payment is held for this sale.',
  'this dispute is already decided': 'This dispute is already decided.',
  'write what was decided and why (10 to 2,000 characters)':
    'Write what was decided and why (10 to 2,000 characters).',
  'write the transfer reference': 'Write the transfer reference.',
  'write the refund reference': 'Write the refund reference.',
  'this payout is already sent': 'This payout is already marked as sent.',
  'this refund is already done': 'This refund is already done.',
  'only failed refunds can be tried again': 'Only failed refunds can be tried again.',
  'this order is already in Odoo': 'This order is already in Odoo.',
  'only the owner or an admin can manage listings':
    'Only the owner or an admin can manage listings.',
  "only VServe's own listings sync with Odoo": 'Only VServe’s own listings sync with Odoo.',
  'admins only': 'Only VServe staff can do this.',
};
const friendly = (m?: string) => {
  if (m && MESSAGES[m]) return MESSAGES[m];
  if (m && /^enter \d+ serial numbers for /.test(m)) return `E${m.slice(1)}, one per unit.`;
  return 'Something went wrong. Try again.';
};
const done: OR = { ok: true, value: undefined };
const fail = (m?: string): OR<never> => ({ ok: false, message: friendly(m) });
const BAD_PHOTO: OR<never> = { ok: false, message: 'Use JPG, PNG or WebP photos under 10 MB.' };
const okPhoto = (f: File) =>
  ['image/jpeg', 'image/png', 'image/webp'].includes(f.type) && f.size <= 10 * 1024 * 1024;

class SupabaseSales implements SaleService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async run(fn: string, args: Record<string, unknown>): Promise<OR> {
    const { error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : done;
  }
  async status(kind: SaleKind, id: string) {
    const { data } = await (await this.db()).rpc('sale_status', { p_kind: kind, p_id: id });
    return (data as SaleStatus | null) ?? null;
  }
  async commissionPct() {
    const { data } = await (await this.db())
      .from('settings')
      .select('value')
      .eq('key', 'marketplace.commission_pct')
      .maybeSingle();
    return typeof data?.value === 'number' ? data.value : null;
  }
  ship(orderId: string, tracking: string, serials: Record<string, string[]>) {
    return this.run('ship_order', { p_order: orderId, p_tracking: tracking, p_serials: serials });
  }
  markDone(kind: SaleKind, id: string) {
    if (kind === 'order') return this.run('mark_order_delivered', { p_order: id });
    if (kind === 'po') return this.run('mark_po_delivered', { p_po: id });
    return this.run('mark_milestone_done', { p_milestone: id });
  }
  confirm(kind: 'order' | 'milestone', id: string) {
    return kind === 'order'
      ? this.run('confirm_order_received', { p_order: id })
      : this.run('confirm_milestone', { p_milestone: id });
  }
  cancel(orderId: string, reason: string) {
    return this.run('cancel_order', { p_order: orderId, p_reason: reason });
  }
  async uploadPhoto(kind: SaleKind, id: string, file: File): Promise<OR<string>> {
    if (!okPhoto(file)) return BAD_PHOTO;
    const path = `${kind}/${id}/${randomUUID()}.${file.type.split('/')[1]}`;
    const { error } = await (await this.db()).storage
      .from('dispute-photos')
      .upload(path, file, { contentType: file.type });
    return error
      ? { ok: false, message: 'Could not upload the photos. Try again.' }
      : { ok: true, value: path };
  }
  dispute(kind: SaleKind, id: string, reason: string, photos: string[]) {
    return this.run('open_sale_dispute', {
      p_kind: kind,
      p_id: id,
      p_reason: reason,
      p_photos: photos,
    });
  }
  async photoUrls(paths: string[]): Promise<string[]> {
    if (!paths.length) return [];
    const { data } = await (await this.db()).storage
      .from('dispute-photos')
      .createSignedUrls(paths, 600);
    return (data ?? []).flatMap((d) => (d.signedUrl ? [d.signedUrl] : []));
  }
  async queue() {
    const { data } = await (await this.db()).rpc('admin_sales_queue');
    return (data as SalesQueue | null) ?? null;
  }
  resolve(disputeId: string, refundCentavos: number, note: string) {
    return this.run('resolve_sale_dispute', {
      p_dispute: disputeId,
      p_refund: refundCentavos,
      p_note: note,
    });
  }
  payoutPaid(payoutId: string, reference: string) {
    return this.run('admin_mark_payout_paid', { p_payout: payoutId, p_reference: reference });
  }
  refundDone(refundId: string, reference: string) {
    return this.run('admin_mark_refund_done', { p_refund: refundId, p_reference: reference });
  }
  refundRetry(refundId: string) {
    return this.run('admin_retry_refund', { p_refund: refundId });
  }
  odooRetry(jobId: string) {
    return this.run('admin_retry_odoo', { p_job: jobId });
  }
  async odooSku(listingId: string) {
    const { data } = await (await this.db())
      .from('listings')
      .select('odoo_sku')
      .eq('id', listingId)
      .maybeSingle();
    return (data?.odoo_sku as string | null | undefined) ?? null;
  }
  setOdooSku(listingId: string, sku: string) {
    return this.run('set_listing_odoo_sku', { p_listing: listingId, p_sku: sku });
  }
}

// ---------------------------------------------------------------- fake (tests, local dev)
type FPayout = NonNullable<SaleStatus['payout']> & { id: string; createdAt: string };
interface FRefund {
  id: string;
  amountCentavos: number;
  reason: string;
  done: boolean;
  createdAt: string;
}
interface FSale {
  /** Set once the money is disputed, released or refunded; until then the order itself decides. */
  state: 'disputed' | 'released' | 'refunded' | null;
  releaseAt: string | null;
  doneAt: string | null;
  shippedAt: string | null;
  tracking: string | null;
  serials: Record<string, string[]>;
  dispute: SaleDispute | null;
  refund: FRefund | null;
  payout: FPayout | null;
}
interface SStore {
  sales: Map<string, FSale>;
  skus: Map<string, string>;
}
const g = globalThis as unknown as { __vsFakeSales?: SStore };
const fakeSales: SStore = (g.__vsFakeSales ??= { sales: new Map(), skus: new Map() });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const companyName = (id: string) => {
  const c = fakeCompanies.companies.get(id);
  return c?.tradeName || c?.legalName || 'Company';
};

interface Info {
  sellerId: string;
  buyerId: string | null;
  buyerCompanyId: string | null;
  items: number;
  total: number;
  label: string;
  state: SaleStatus['state'];
  commission: boolean;
}

class FakeSales implements SaleService {
  async commissionPct() {
    return 5;
  }
  private auth = new FakeAccountService();
  private async uid() {
    return (await this.auth.currentUserId()) ?? null;
  }
  private async admin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  private role(companyId: string | null, uid: string | null) {
    return fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)
      ?.role;
  }
  private sale(kind: SaleKind, id: string): FSale {
    const key = `${kind}:${id}`;
    const s = fakeSales.sales.get(key) ?? {
      state: null,
      releaseAt: null,
      doneAt: null,
      shippedAt: null,
      tracking: null,
      serials: {},
      dispute: null,
      refund: null,
      payout: null,
    };
    fakeSales.sales.set(key, s);
    return s;
  }
  private info(kind: SaleKind, id: string): Info | null {
    const s = this.sale(kind, id);
    if (kind === 'order') {
      const o = fakeOrders.orders.get(id);
      if (!o) return null;
      return {
        sellerId: o.sellerId,
        buyerId: o.buyerId,
        buyerCompanyId: null,
        items: o.itemsCentavos,
        total: o.totalCentavos,
        label: `Order ${o.number}`,
        state: ['paid', 'shipped', 'delivered'].includes(o.status) ? 'held' : (s.state ?? 'none'),
        commission: true,
      };
    }
    if (kind === 'po') {
      const p = fakeParts.pos.get(id);
      if (!p) return null;
      const online = p.paymentStatus === 'paid' && p.paymentNote === 'Paid online through VServe';
      const i: Info = {
        sellerId: p.supplierId,
        buyerId: null,
        buyerCompanyId: p.buyerId,
        items: p.itemsCentavos,
        total: p.totalCentavos,
        label: `Purchase order ${p.number}`,
        state: s.state ?? (online ? 'held' : 'none'),
        commission: true,
      };
      // The buyer confirmed delivery on the purchase order itself.
      if (i.state === 'held' && p.status === 'delivered') {
        this.settle(kind, id, i, 0, '');
        i.state = 'released';
      }
      return i;
    }
    const m = fakeOrders.milestones.get(id);
    if (!m) return null;
    const p = [...fakeQuotes.proposals.values()].find((x) => x.contract?.id === m.contractId);
    const customer = fakeCustomerOf(p?.leadId);
    return {
      sellerId: m.companyId,
      buyerId: customer ?? null,
      buyerCompanyId: null,
      items: m.amountCentavos,
      total: m.amountCentavos,
      label: `${m.label} payment`,
      state: m.status === 'paid' ? 'held' : (s.state ?? 'none'),
      commission: false,
    };
  }
  private setState(kind: SaleKind, id: string, state: 'disputed' | 'released' | 'refunded') {
    const s = this.sale(kind, id);
    s.state = state;
    s.releaseAt = null;
    if (kind === 'order') fakeOrders.orders.get(id)!.status = state;
    if (kind === 'milestone') fakeOrders.milestones.get(id)!.status = state;
  }
  private settle(kind: SaleKind, id: string, i: Info, refund: number, reason: string) {
    const s = this.sale(kind, id);
    const now = new Date().toISOString();
    const keep = i.total - refund;
    if (refund > 0)
      s.refund = {
        id: randomUUID(),
        amountCentavos: refund,
        reason,
        done: false,
        createdAt: now,
      };
    if (keep > 0 && fakeShop.vserveCompanyId !== i.sellerId) {
      const m = kind === 'milestone' ? fakeOrders.milestones.get(id) : undefined;
      const referral = m ? fakeSettleReferral(m.contractId, id, refund, keep) : 0;
      const commission = i.commission ? Math.round(Math.max(i.items - refund, 0) * 0.05) : 0;
      s.payout = {
        id: randomUUID(),
        grossCentavos: keep,
        commissionCentavos: commission,
        referralCentavos: referral,
        amountCentavos: keep - commission - referral,
        status: 'pending',
        reference: null,
        createdAt: now,
      };
    }
    this.setState(kind, id, keep === 0 ? 'refunded' : 'released');
  }
  private async side(i: Info): Promise<SaleStatus['side']> {
    const uid = await this.uid();
    if (!uid) return null;
    if (i.buyerId === uid) return 'buyer';
    if (['owner', 'admin', 'engineer'].includes(this.role(i.buyerCompanyId, uid) ?? ''))
      return 'buyer';
    return ['owner', 'admin', 'sales'].includes(this.role(i.sellerId, uid) ?? '') ? 'seller' : null;
  }
  async status(kind: SaleKind, id: string): Promise<SaleStatus | null> {
    const i = this.info(kind, id);
    if (!i) return null;
    const uid = await this.uid();
    const side = await this.side(i);
    const member = Boolean(this.role(i.sellerId, uid)) || (await this.admin());
    if (!side && !member && !this.role(i.buyerCompanyId, uid)) return null;
    const s = this.sale(kind, id);
    const o = kind === 'order' ? fakeOrders.orders.get(id)! : null;
    return {
      state: i.state,
      side,
      releaseAt: s.releaseAt,
      doneAt: s.doneAt,
      shippedAt: s.shippedAt,
      tracking: s.tracking,
      items:
        o?.items.map((x, n) => ({
          id: String(n),
          name: `${x.brand} ${x.model}`,
          qty: x.qty,
          needsSerials: ['panel', 'inverter', 'battery'].includes(x.category),
          serials: s.serials[String(n)] ?? [],
        })) ?? null,
      dispute: s.dispute,
      refund: s.refund && { amountCentavos: s.refund.amountCentavos, done: s.refund.done },
      payout: member ? s.payout : null,
    };
  }
  async ship(orderId: string, tracking: string, serials: Record<string, string[]>) {
    const st = await this.status('order', orderId);
    const o = fakeOrders.orders.get(orderId);
    if (!o || st?.side !== 'seller') return fail('order not found');
    if (o.status !== 'paid') return fail('this order cannot be shipped now');
    const s = this.sale('order', orderId);
    const lists: Record<string, string[]> = {};
    for (const i of st.items!.filter((x) => x.needsSerials)) {
      const list = [...new Set((serials[i.id] ?? []).map((x) => x.trim()).filter(Boolean))];
      if (list.length !== i.qty) return fail(`enter ${i.qty} serial numbers for ${i.name}`);
      lists[i.id] = list.sort();
    }
    Object.assign(s, {
      serials: lists,
      tracking: tracking.trim() || null,
      shippedAt: new Date().toISOString(),
    });
    o.status = 'shipped';
    return done;
  }
  async markDone(kind: SaleKind, id: string) {
    const st = await this.status(kind, id);
    if (st?.side !== 'seller')
      return fail(kind === 'milestone' ? 'milestone not found' : 'order not found');
    if (kind === 'order') {
      const o = fakeOrders.orders.get(id)!;
      if (o.status !== 'shipped') return fail('ship the order first');
      o.status = 'delivered';
    } else if (st.state !== 'held' || st.doneAt) {
      return fail(
        kind === 'po' ? 'delivery cannot be recorded now' : 'this stage cannot be marked done now',
      );
    } else if (kind === 'po' && fakeParts.pos.get(id)!.status !== 'dispatched') {
      return fail('delivery cannot be recorded now');
    }
    const s = this.sale(kind, id);
    s.doneAt = new Date().toISOString();
    s.releaseAt = inDays(7);
    return done;
  }
  async confirm(kind: 'order' | 'milestone', id: string) {
    const st = await this.status(kind, id);
    if (st?.side !== 'buyer')
      return fail(kind === 'order' ? 'order not found' : 'milestone not found');
    if (kind === 'order' && !['shipped', 'delivered'].includes(fakeOrders.orders.get(id)!.status))
      return fail('this order cannot be confirmed now');
    if (st.state !== 'held') return fail('this stage cannot be confirmed now');
    const s = this.sale(kind, id);
    s.doneAt ??= new Date().toISOString();
    this.settle(kind, id, this.info(kind, id)!, 0, '');
    return done;
  }
  async cancel(orderId: string, reason: string) {
    const st = await this.status('order', orderId);
    const o = fakeOrders.orders.get(orderId);
    if (!o || !st?.side) return fail('order not found');
    if (o.status !== 'paid') return fail('only paid orders that have not shipped can be cancelled');
    if (reason.trim().length < 3) return fail('write a reason');
    const i = this.info('order', orderId)!;
    this.settle('order', orderId, i, i.total, `Cancelled by the ${st.side}: ${reason.trim()}`);
    o.status = 'cancelled';
    for (const l of o.lines) {
      const x = fakeShop.listings.get(l.listingId);
      if (x) x.stock += l.qty;
    }
    return done;
  }
  async uploadPhoto(kind: SaleKind, id: string, file: File): Promise<OR<string>> {
    return okPhoto(file) ? { ok: true, value: `${kind}/${id}/${randomUUID()}.jpg` } : BAD_PHOTO;
  }
  async dispute(kind: SaleKind, id: string, reason: string, photos: string[]) {
    const st = await this.status(kind, id);
    if (!st?.side) return fail('sale not found');
    if (st.state === 'disputed') return fail('a problem is already reported');
    if (st.state !== 'held') return fail('the payment is no longer held, so contact VServe');
    const text = reason.trim();
    if (text.length < 10 || text.length > 2000)
      return fail('describe the problem in 10 to 2,000 characters');
    this.sale(kind, id).dispute = {
      id: randomUUID(),
      openedRole: st.side,
      reason: text,
      photos,
      status: 'open',
      dueAt: inDays(7),
      resolution: null,
      refundCentavos: null,
    };
    this.setState(kind, id, 'disputed');
    return done;
  }
  async photoUrls() {
    return [];
  }
  private all() {
    return [...fakeSales.sales.entries()].flatMap(([key, s]) => {
      const [kind, id] = key.split(':') as [SaleKind, string];
      const i = this.info(kind, id);
      return i ? [{ kind, id, s, i }] : [];
    });
  }
  async queue(): Promise<SalesQueue | null> {
    if (!(await this.admin())) return null;
    const all = this.all();
    return {
      disputes: all
        .filter((x) => x.s.dispute?.status === 'open')
        .map(({ s, i }) => ({
          ...s.dispute!,
          label: i.label,
          sellerName: companyName(i.sellerId),
          totalCentavos: i.total,
          upheld12m: all.filter(
            (y) =>
              y.i.sellerId === i.sellerId &&
              y.s.dispute?.openedRole === 'buyer' &&
              (y.s.dispute.refundCentavos ?? 0) > 0,
          ).length,
        })),
      payouts: all
        .filter((x) => x.s.payout?.status === 'pending')
        .map(({ s, i }) => ({
          ...s.payout!,
          label: i.label,
          sellerName: companyName(i.sellerId),
        })),
      refunds: all
        .filter((x) => x.s.refund && !x.s.refund.done)
        .map(({ s, i }) => ({
          id: s.refund!.id,
          label: i.label,
          paymentId: 'pay_test',
          amountCentavos: s.refund!.amountCentavos,
          reason: s.refund!.reason,
          status: 'pending' as const,
          providerRefundId: null,
          error: null,
          createdAt: s.refund!.createdAt,
        })),
      odoo: [],
    };
  }
  async resolve(disputeId: string, refundCentavos: number, note: string) {
    if (!(await this.admin())) return fail('admins only');
    const x = this.all().find((y) => y.s.dispute?.id === disputeId);
    if (!x) return fail('sale not found');
    if (x.s.dispute!.status !== 'open') return fail('this dispute is already decided');
    if (note.trim().length < 10)
      return fail('write what was decided and why (10 to 2,000 characters)');
    if (refundCentavos < 0 || refundCentavos > x.i.total)
      return fail('the refund must be between 0 and the amount paid');
    this.settle(x.kind, x.id, x.i, refundCentavos, 'Dispute decided by VServe');
    Object.assign(x.s.dispute!, {
      status: 'resolved',
      resolution: note.trim(),
      refundCentavos,
    });
    return done;
  }
  async payoutPaid(payoutId: string, reference: string) {
    if (!(await this.admin())) return fail('admins only');
    if (reference.trim().length < 3) return fail('write the transfer reference');
    const p = this.all().find((x) => x.s.payout?.id === payoutId)?.s.payout;
    if (!p || p.status === 'paid') return fail('this payout is already sent');
    Object.assign(p, { status: 'paid', reference: reference.trim() });
    return done;
  }
  async refundDone(refundId: string, reference: string) {
    if (!(await this.admin())) return fail('admins only');
    if (reference.trim().length < 3) return fail('write the refund reference');
    const r = this.all().find((x) => x.s.refund?.id === refundId)?.s.refund;
    if (!r || r.done) return fail('this refund is already done');
    r.done = true;
    return done;
  }
  async refundRetry() {
    return fail('only failed refunds can be tried again');
  }
  async odooRetry() {
    return fail('this order is already in Odoo');
  }
  async odooSku(listingId: string) {
    return fakeSales.skus.get(listingId) ?? null;
  }
  async setOdooSku(listingId: string, sku: string) {
    const l = fakeShop.listings.get(listingId);
    const role = this.role(l?.companyId ?? null, await this.uid());
    if (!l || !role) return fail('listing not found');
    if (role !== 'owner' && role !== 'admin')
      return fail('only the owner or an admin can manage listings');
    if (fakeShop.vserveCompanyId !== l.companyId)
      return fail("only VServe's own listings sync with Odoo");
    if (sku.trim()) fakeSales.skus.set(listingId, sku.trim());
    else fakeSales.skus.delete(listingId);
    return done;
  }
}

export function getSaleService(): SaleService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeSales() : d === 'supabase' ? new SupabaseSales() : null;
}
