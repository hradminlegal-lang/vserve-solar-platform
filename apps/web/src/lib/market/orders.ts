/**
 * Cart, checkout and the shared payment rail (charges) for shop orders, parts purchase orders and
 * project milestones. Prices, stock and totals are worked out in the database (checkout_cart).
 */
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLinks } from '../onboarding/fake-service';
import { fakeParts } from '../parts/service';
import { fakeQuotes } from '../quotes/service';
import { fakeRequests } from '../requests/service';
import { createSupabaseServerClient } from '../supabase/server';
import { fakeShop, getMarketService } from './service';
import type { MarketListing, Tier } from './types';

export type OR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface CartLine {
  listingId: string;
  qty: number;
  listing: MarketListing | null;
}
export interface OrderItem {
  brand: string;
  model: string;
  category: string;
  qty: number;
  unitPriceCentavos: number;
  lineCentavos: number;
}
export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'shipped'
  | 'delivered'
  | 'released'
  | 'expired'
  | 'cancelled'
  | 'refunded'
  | 'disputed';
export const ORDER_STATUS: Record<OrderStatus, string> = {
  pending_payment: 'Waiting for payment',
  paid: 'Paid, to ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  released: 'Completed',
  expired: 'Not paid in time',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  disputed: 'In dispute',
};
export interface Order {
  id: string;
  number: string;
  chargeId: string;
  status: OrderStatus;
  fulfilment: 'delivery' | 'pickup';
  deliveryAddress: string | null;
  contactPhone: string;
  buyerNote: string | null;
  itemsCentavos: number;
  deliveryFeeCentavos: number;
  totalCentavos: number;
  sellerId: string;
  sellerName: string;
  sellerSlug: string;
  buyerId: string;
  buyerName: string | null;
  buyerCompany: string | null;
  createdAt: string;
  paidAt: string | null;
  items: OrderItem[];
}
export interface Charge {
  id: string;
  kind: 'order' | 'po' | 'milestone';
  amountCentavos: number;
  description: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  expiresAt: string;
  refundDueCentavos: number;
}
export interface MilestoneRow {
  pos: number;
  label: string;
  pct: number;
  amountCentavos: number;
  milestoneId: string | null;
  status:
    | 'not_requested'
    | 'requested'
    | 'paid'
    | 'confirmed'
    | 'released'
    | 'cancelled'
    | 'disputed'
    | 'refunded';
  paidAt: string | null;
}
export interface Project {
  contractId: string;
  companyName: string;
  optionName: string;
  acceptedAt: string;
}
export interface CheckoutInput {
  fulfilment: 'delivery' | 'pickup';
  address: string | null;
  phone: string;
  note: string | null;
  companyId: string | null;
}

export interface OrderService {
  cart(): Promise<CartLine[]>;
  cartSet(listingId: string, qty: number): Promise<OR>;
  checkout(i: CheckoutInput): Promise<OR<string>>;
  charge(id: string): Promise<Charge | null>;
  orders(f: { chargeId?: string; sellerId?: string; orderId?: string }): Promise<Order[]>;
  startPayment(chargeId: string, returnPath: string): Promise<OR<{ url: string }>>;
  /** Test mode only: stands in for the verified PayMongo webhook. */
  devPay?(chargeId: string): Promise<OR>;
  payPurchaseOrder(poId: string): Promise<OR<string>>;
  projectPayments(contractId: string): Promise<MilestoneRow[]>;
  requestMilestone(contractId: string, pos: number): Promise<OR>;
  payMilestone(milestoneId: string): Promise<OR<string>>;
  myProjects(): Promise<Project[]>;
  contractForLead(leadId: string): Promise<string | null>;
}

const MESSAGES: Record<string, string> = {
  'sign in first': 'Sign in first.',
  'agree to the privacy notice first': 'Agree to the privacy notice in your account first.',
  'this item is not for sale': 'This item is no longer for sale.',
  'quantity too large': 'That quantity is too large.',
  'choose delivery or pickup': 'Choose delivery or pickup.',
  'enter the delivery address': 'Enter the delivery address.',
  'demo items cannot be ordered': 'Demo items cannot be ordered. Remove them from your cart.',
  'enter a mobile number': 'Enter a mobile number like 0917 123 4567.',
  'company not found': 'Company not found.',
  'your cart is empty': 'Your cart is empty.',
  'an item in your cart is no longer for sale':
    'An item in your cart is no longer for sale. Remove it and try again.',
  'not enough stock for an item in your cart':
    'A seller does not have enough stock for an item in your cart. Lower the quantity.',
  'a seller in your cart does not offer pickup': 'A seller in your cart does not offer pickup.',
  'you cannot buy from your own company': 'You cannot buy from your own company.',
  'not payable': 'This can no longer be paid.',
  'purchase order not found': 'Purchase order not found.',
  'only the owner or an admin can pay purchase orders':
    'Only the owner or an admin can pay purchase orders.',
  'contract not found': 'Contract not found.',
  'only the owner, an admin or sales can ask for payment':
    'Only the owner, an admin or sales can ask for payment.',
  'the customer has no VServe account linked to this project; send them the onboarding link first':
    'The customer has no VServe account linked to this project. Send them the onboarding link first.',
  'milestone not found': 'Milestone not found.',
  'payment for this milestone was already requested':
    'Payment for this milestone was already requested.',
};
const friendly = (m?: string) => (m && MESSAGES[m]) ?? 'Something went wrong. Try again.';
const ok = <T>(value: T): OR<T> => ({ ok: true, value });
const fail = (m?: string): OR<never> => ({ ok: false, message: friendly(m) });
type Row = Record<string, unknown>;

const readOrder = (r: Row): Order => ({
  id: r.id as string,
  number: r.number as string,
  chargeId: r.charge_id as string,
  status: r.status as OrderStatus,
  fulfilment: r.fulfilment as Order['fulfilment'],
  deliveryAddress: (r.delivery_address as string | null) ?? null,
  contactPhone: r.contact_phone as string,
  buyerNote: (r.buyer_note as string | null) ?? null,
  itemsCentavos: Number(r.items_centavos),
  deliveryFeeCentavos: Number(r.delivery_fee_centavos),
  totalCentavos: Number(r.total_centavos),
  sellerId: r.seller_id as string,
  sellerName: r.seller_name as string,
  sellerSlug: r.seller_slug as string,
  buyerId: r.buyer_id as string,
  buyerName: (r.buyer_name as string | null) ?? null,
  buyerCompany: (r.buyer_company as string | null) ?? null,
  createdAt: r.created_at as string,
  paidAt: (r.paid_at as string | null) ?? null,
  items: ((r.items as Row[]) ?? []).map((i) => ({
    brand: i.brand as string,
    model: i.model as string,
    category: i.category as string,
    qty: Number(i.qty),
    unitPriceCentavos: Number(i.unit_price_centavos),
    lineCentavos: Number(i.line_centavos),
  })),
});

class SupabaseOrders implements OrderService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async rpc<T>(fn: string, args: Row): Promise<OR<T>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : ok(data as T);
  }
  async cart() {
    const { data } = await (await this.db())
      .from('cart_items')
      .select('listing_id, qty')
      .order('added_at');
    const lines = (data as Row[] | null) ?? [];
    const market = getMarketService()!;
    return Promise.all(
      lines.map(async (l) => ({
        listingId: l.listing_id as string,
        qty: Number(l.qty),
        listing: (await market.search({ listingId: l.listing_id as string }))[0] ?? null,
      })),
    );
  }
  async cartSet(listingId: string, qty: number) {
    const r = await this.rpc<null>('cart_set', { p_listing: listingId, p_qty: qty });
    return r.ok ? ok(undefined) : r;
  }
  async checkout(i: CheckoutInput) {
    return this.rpc<string>('checkout_cart', {
      p_fulfilment: i.fulfilment,
      p_address: i.address,
      p_phone: i.phone,
      p_note: i.note,
      p_company: i.companyId,
    });
  }
  async charge(id: string): Promise<Charge | null> {
    const { data } = await (await this.db()).from('charges').select('*').eq('id', id).maybeSingle();
    if (!data) return null;
    return {
      id: data.id,
      kind: data.kind,
      amountCentavos: Number(data.amount_centavos),
      description: data.description,
      status: data.status,
      expiresAt: data.expires_at,
      refundDueCentavos: Number(data.refund_due_centavos),
    };
  }
  async orders(f: { chargeId?: string; sellerId?: string; orderId?: string }) {
    const { data } = await (
      await this.db()
    ).rpc('order_list', {
      p_charge: f.chargeId ?? null,
      p_seller: f.sellerId ?? null,
      p_order: f.orderId ?? null,
    });
    return ((data as Row[] | null) ?? []).map(readOrder);
  }
  async startPayment(chargeId: string, returnPath: string) {
    const { data, error } = await (
      await this.db()
    ).functions.invoke('create-checkout', {
      body: { chargeId, returnPath },
    });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return {
        ok: false as const,
        message:
          status === 503
            ? 'Online payment is not switched on yet. Try again later.'
            : status === 409
              ? 'This can no longer be paid. Start again from your cart.'
              : 'Could not open the payment page. Try again.',
      };
    }
    return ok({ url: (data as { url: string }).url });
  }
  async payPurchaseOrder(poId: string) {
    return this.rpc<string>('pay_purchase_order', { p_po: poId });
  }
  async projectPayments(contractId: string): Promise<MilestoneRow[]> {
    const { data } = await (await this.db()).rpc('project_payments', { p_contract: contractId });
    return ((data as Row[] | null) ?? []).map((r) => ({
      pos: Number(r.pos),
      label: r.label as string,
      pct: Number(r.pct),
      amountCentavos: Number(r.amount_centavos),
      milestoneId: (r.milestone_id as string | null) ?? null,
      status: r.status as MilestoneRow['status'],
      paidAt: (r.paid_at as string | null) ?? null,
    }));
  }
  async requestMilestone(contractId: string, pos: number) {
    const r = await this.rpc<string>('request_milestone_payment', {
      p_contract: contractId,
      p_position: pos,
    });
    return r.ok ? ok(undefined) : r;
  }
  async payMilestone(milestoneId: string) {
    return this.rpc<string>('pay_milestone', { p_milestone: milestoneId });
  }
  async contractForLead(leadId: string) {
    const { data } = await (await this.db())
      .from('contracts')
      .select('id')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }
  async myProjects(): Promise<Project[]> {
    const { data } = await (await this.db()).rpc('my_projects');
    return ((data as Row[] | null) ?? []).map((r) => ({
      contractId: r.contract_id as string,
      companyName: r.company_name as string,
      optionName: r.option_name as string,
      acceptedAt: r.accepted_at as string,
    }));
  }
}

// ---------------------------------------------------------------- fake (tests, local dev)
interface FCharge extends Charge {
  payerId: string;
}
interface FOrder extends Omit<Order, 'sellerName' | 'sellerSlug' | 'buyerName' | 'buyerCompany'> {
  buyerCompanyId: string | null;
  lines: { listingId: string; qty: number }[];
}
interface FMilestone {
  id: string;
  contractId: string;
  companyId: string;
  pos: number;
  label: string;
  pct: number;
  amountCentavos: number;
  status: MilestoneRow['status'];
  chargeId: string | null;
  paidAt: string | null;
}
interface OStore {
  cart: Map<string, Map<string, number>>;
  charges: Map<string, FCharge>;
  orders: Map<string, FOrder>;
  milestones: Map<string, FMilestone>;
  seq: number;
}
const g = globalThis as unknown as { __vsFakeOrders?: OStore };
export const fakeOrders: OStore = (g.__vsFakeOrders ??= {
  cart: new Map(),
  charges: new Map(),
  orders: new Map(),
  milestones: new Map(),
  seq: 0,
});
const unitPrice = (price: number, tiers: Tier[], qty: number, business: boolean) =>
  (business ? [...tiers].reverse().find((t) => t.minQty <= qty)?.priceCentavos : undefined) ??
  price;

/** The fake customer of a lead: from their onboarding link, or from their proposal request. */
export function fakeCustomerOf(leadId: string | undefined): string | null {
  return (
    fakeLinks.filter((l) => l.leadId === leadId && l.usedBy).at(-1)?.usedBy ??
    [...fakeRequests.invites.values()]
      .filter((v) => v.leadId === leadId)
      .map((v) => fakeRequests.requests.get(v.requestId)?.ownerId)
      .find(Boolean) ??
    null
  );
}

class FakeOrders implements OrderService {
  private auth = new FakeAccountService();
  private market = getMarketService()!;
  private async uid() {
    return (await this.auth.currentUserId()) ?? null;
  }
  private member(companyId: string, uid: string | null) {
    return fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid);
  }
  async cart() {
    const uid = await this.uid();
    const lines = [...(fakeOrders.cart.get(uid ?? '') ?? new Map()).entries()];
    return Promise.all(
      lines.map(async ([listingId, qty]) => ({
        listingId,
        qty,
        listing: (await this.market.search({ listingId }))[0] ?? null,
      })),
    );
  }
  async cartSet(listingId: string, qty: number) {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    const cart = fakeOrders.cart.get(uid) ?? new Map<string, number>();
    if (qty <= 0) cart.delete(listingId);
    else {
      if (qty > 10000) return fail('quantity too large');
      if (!(await this.market.search({ listingId })).length)
        return fail('this item is not for sale');
      cart.set(listingId, qty);
    }
    fakeOrders.cart.set(uid, cart);
    return ok(undefined);
  }
  async checkout(i: CheckoutInput) {
    const acc = await this.auth.getAccount();
    if (!acc) return fail('sign in first');
    if (!acc.privacyConsentAt) return fail('agree to the privacy notice first');
    if (i.fulfilment === 'delivery' && (i.address ?? '').trim().length < 10)
      return fail('enter the delivery address');
    if (!/^\+639\d{9}$/.test(i.phone)) return fail('enter a mobile number');
    if (i.companyId && !this.member(i.companyId, acc.id)) return fail('company not found');
    const cart = [...(fakeOrders.cart.get(acc.id) ?? new Map()).entries()];
    if (!cart.length) return fail('your cart is empty');
    const lines: { l: MarketListing; qty: number }[] = [];
    for (const [listingId, qty] of cart) {
      const l = (await this.market.search({ listingId }))[0];
      if (!l) return fail('an item in your cart is no longer for sale');
      if (qty > l.stock) return fail('not enough stock for an item in your cart');
      if (i.fulfilment === 'pickup' && !l.pickupOk)
        return fail('a seller in your cart does not offer pickup');
      if (i.companyId && this.member(l.seller.id, acc.id))
        return fail('you cannot buy from your own company');
      lines.push({ l, qty });
    }
    const chargeId = randomUUID();
    const now = new Date();
    let total = 0;
    const sellers = [...new Set(lines.map((x) => x.l.seller.id))];
    for (const s of sellers) {
      const mine = lines.filter((x) => x.l.seller.id === s);
      const items = mine.map(({ l, qty }) => {
        const u = unitPrice(l.priceCentavos, l.tiers, qty, Boolean(i.companyId));
        return {
          brand: l.brand,
          model: l.model,
          category: l.category,
          qty,
          unitPriceCentavos: u,
          lineCentavos: u * qty,
        };
      });
      const itemsCentavos = items.reduce((a, x) => a + x.lineCentavos, 0);
      const fee =
        i.fulfilment === 'pickup' ? 0 : Math.max(...mine.map((x) => x.l.deliveryFeeCentavos));
      const id = randomUUID();
      fakeOrders.orders.set(id, {
        id,
        number: `VS-${String(++fakeOrders.seq).padStart(6, '0')}`,
        chargeId,
        status: 'pending_payment',
        fulfilment: i.fulfilment,
        deliveryAddress: i.fulfilment === 'delivery' ? (i.address ?? '').trim() : null,
        contactPhone: i.phone,
        buyerNote: i.note,
        itemsCentavos,
        deliveryFeeCentavos: fee,
        totalCentavos: itemsCentavos + fee,
        sellerId: s,
        createdAt: now.toISOString(),
        paidAt: null,
        items,
        buyerId: acc.id,
        buyerCompanyId: i.companyId,
        lines: mine.map((x) => ({ listingId: x.l.listingId, qty: x.qty })),
      });
      for (const x of mine) {
        const fl = fakeShop.listings.get(x.l.listingId);
        if (fl) fl.stock -= x.qty;
      }
      total += itemsCentavos + fee;
    }
    fakeOrders.charges.set(chargeId, {
      id: chargeId,
      kind: 'order',
      amountCentavos: total,
      description:
        sellers.length === 1 ? 'Equipment order' : `Equipment order from ${sellers.length} sellers`,
      status: 'pending',
      expiresAt: new Date(now.getTime() + 60 * 60_000).toISOString(),
      refundDueCentavos: 0,
      payerId: acc.id,
    });
    fakeOrders.cart.delete(acc.id);
    return ok(chargeId);
  }
  async charge(id: string) {
    const c = fakeOrders.charges.get(id);
    const uid = await this.uid();
    if (!c || c.payerId !== uid) return null;
    if (c.status === 'pending' && c.expiresAt < new Date().toISOString()) c.status = 'expired';
    return {
      id: c.id,
      kind: c.kind,
      amountCentavos: c.amountCentavos,
      description: c.description,
      status: c.status,
      expiresAt: c.expiresAt,
      refundDueCentavos: c.refundDueCentavos,
    };
  }
  async orders(f: { chargeId?: string; sellerId?: string; orderId?: string }) {
    const uid = await this.uid();
    const admin = (await this.auth.getAccount())?.isAdmin ?? false;
    return [...fakeOrders.orders.values()]
      .filter(
        (o) =>
          (o.buyerId === uid || this.member(o.sellerId, uid) || admin) &&
          (!f.chargeId || o.chargeId === f.chargeId) &&
          (!f.sellerId || o.sellerId === f.sellerId) &&
          (!f.orderId || o.id === f.orderId) &&
          (f.chargeId || f.orderId || o.status !== 'expired' || o.buyerId === uid),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => {
        const seller = fakeCompanies.companies.get(o.sellerId);
        const buyerCo = o.buyerCompanyId ? fakeCompanies.companies.get(o.buyerCompanyId) : null;
        return {
          id: o.id,
          number: o.number,
          chargeId: o.chargeId,
          status: o.status,
          fulfilment: o.fulfilment,
          deliveryAddress: o.deliveryAddress,
          contactPhone: o.contactPhone,
          buyerNote: o.buyerNote,
          itemsCentavos: o.itemsCentavos,
          deliveryFeeCentavos: o.deliveryFeeCentavos,
          totalCentavos: o.totalCentavos,
          sellerId: o.sellerId,
          createdAt: o.createdAt,
          paidAt: o.paidAt,
          items: o.items,
          buyerId: o.buyerId,
          sellerName: seller?.tradeName || seller?.legalName || 'Seller',
          sellerSlug: seller?.slug ?? '',
          buyerName: fakeState.accounts.get(o.buyerId)?.fullName ?? null,
          buyerCompany: buyerCo ? buyerCo.tradeName || buyerCo.legalName : null,
        };
      });
  }
  async startPayment() {
    return {
      ok: false as const,
      message: 'Online payment is not switched on in test mode. Use “Pay (test)”.',
    };
  }
  async devPay(chargeId: string) {
    const c = fakeOrders.charges.get(chargeId);
    if (!c || c.payerId !== (await this.uid()) || c.status !== 'pending')
      return fail('not payable');
    c.status = 'paid';
    const now = new Date().toISOString();
    if (c.kind === 'order')
      for (const o of fakeOrders.orders.values())
        if (o.chargeId === chargeId && o.status === 'pending_payment')
          Object.assign(o, { status: 'paid', paidAt: now });
    if (c.kind === 'po')
      for (const po of fakeParts.pos.values())
        if ((po as unknown as { chargeId?: string }).chargeId === chargeId)
          Object.assign(po, { paymentStatus: 'paid', paymentNote: 'Paid online through VServe' });
    if (c.kind === 'milestone')
      for (const m of fakeOrders.milestones.values())
        if (m.chargeId === chargeId) Object.assign(m, { status: 'paid', paidAt: now });
    return ok(undefined);
  }
  private newCharge(kind: Charge['kind'], amount: number, description: string, payerId: string) {
    const id = randomUUID();
    fakeOrders.charges.set(id, {
      id,
      kind,
      amountCentavos: amount,
      description,
      status: 'pending',
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      refundDueCentavos: 0,
      payerId,
    });
    return id;
  }
  async payPurchaseOrder(poId: string) {
    const uid = await this.uid();
    const po = fakeParts.pos.get(poId);
    if (!po || !this.member(po.buyerId, uid)) return fail('purchase order not found');
    const role = this.member(po.buyerId, uid)!.role;
    if (role !== 'owner' && role !== 'admin')
      return fail('only the owner or an admin can pay purchase orders');
    if (po.status === 'cancelled' || po.paymentStatus !== 'offline') return fail('not payable');
    const id = this.newCharge('po', po.totalCentavos, `Purchase order ${po.number}`, uid!);
    (po as unknown as { chargeId?: string }).chargeId = id;
    return ok(id);
  }
  /** The fake contract: an accepted proposal with a contract, and its customer from the request. */
  private contract(contractId: string) {
    const p = [...fakeQuotes.proposals.values()].find((x) => x.contract?.id === contractId);
    if (!p?.accepted) return null;
    const customer = fakeCustomerOf(p.leadId);
    const option = p.snapshot.options.find((o) => o.position === p.accepted!.option);
    return { p, customer, milestones: option?.milestones ?? [] };
  }
  async projectPayments(contractId: string) {
    const k = this.contract(contractId);
    const uid = await this.uid();
    if (!k || !(this.member(k.p.companyId, uid) || k.customer === uid)) return [];
    return k.milestones.map((m, i) => {
      const row = [...fakeOrders.milestones.values()].find(
        (x) => x.contractId === contractId && x.pos === i + 1,
      );
      return {
        pos: i + 1,
        label: m.label,
        pct: m.pct,
        amountCentavos: m.amountCentavos,
        milestoneId: row?.id ?? null,
        status: row?.status ?? 'not_requested',
        paidAt: row?.paidAt ?? null,
      };
    });
  }
  async requestMilestone(contractId: string, pos: number) {
    const k = this.contract(contractId);
    const uid = await this.uid();
    const role = k ? this.member(k.p.companyId, uid)?.role : undefined;
    if (!k || !role) return fail('contract not found');
    if (!['owner', 'admin', 'sales'].includes(role))
      return fail('only the owner, an admin or sales can ask for payment');
    if (!k.customer)
      return fail(
        'the customer has no VServe account linked to this project; send them the onboarding link first',
      );
    const m = k.milestones[pos - 1];
    if (!m) return fail('milestone not found');
    if (
      [...fakeOrders.milestones.values()].some((x) => x.contractId === contractId && x.pos === pos)
    )
      return fail('payment for this milestone was already requested');
    const id = randomUUID();
    fakeOrders.milestones.set(id, {
      id,
      contractId,
      companyId: k.p.companyId,
      pos,
      label: m.label,
      pct: m.pct,
      amountCentavos: m.amountCentavos,
      status: 'requested',
      chargeId: null,
      paidAt: null,
    });
    return ok(undefined);
  }
  async payMilestone(milestoneId: string) {
    const m = fakeOrders.milestones.get(milestoneId);
    const uid = await this.uid();
    if (!m || this.contract(m.contractId)?.customer !== uid) return fail('milestone not found');
    if (m.status !== 'requested') return fail('not payable');
    const company = fakeCompanies.companies.get(m.companyId);
    m.chargeId = this.newCharge(
      'milestone',
      m.amountCentavos,
      `${m.label} payment, ${company?.tradeName || company?.legalName || 'installer'}`,
      uid!,
    );
    return ok(m.chargeId);
  }
  async contractForLead(leadId: string) {
    return (
      [...fakeQuotes.proposals.values()].find((p) => p.leadId === leadId && p.contract)?.contract
        ?.id ?? null
    );
  }
  async myProjects() {
    const uid = await this.uid();
    return [...fakeQuotes.proposals.values()]
      .filter((p) => p.contract && p.accepted && this.contract(p.contract.id)?.customer === uid)
      .map((p) => {
        const c = fakeCompanies.companies.get(p.companyId);
        return {
          contractId: p.contract!.id,
          companyName: c?.tradeName || c?.legalName || 'Installer',
          optionName: p.accepted!.optionName,
          acceptedAt: p.accepted!.at,
        };
      });
  }
}

export function getOrderService(): OrderService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeOrders() : d === 'supabase' ? new SupabaseOrders() : null;
}
