import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import type { Category } from '../catalog/specs';
import { fakeCompanies } from '../companies/fake-service';
import { fakeStudio } from '../studio/service';
import { createSupabaseServerClient } from '../supabase/server';
import type { CatalogProduct, ListingInput, MarketListing, MyListing, Tier } from './types';

export type MR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface MarketService {
  /** Active listings of sellers allowed to sell, optionally by category, search text or one id. */
  search(f: {
    category?: Category | null;
    q?: string | null;
    listingId?: string | null;
  }): Promise<MarketListing[]>;
  // seller workspace
  sellerOk(companyId: string): Promise<boolean>;
  myListings(companyId: string): Promise<MyListing[]>;
  products(companyId: string): Promise<CatalogProduct[]>;
  saveListing(companyId: string, id: string | null, i: ListingInput): Promise<MR<string>>;
  addProduct(
    companyId: string,
    p: {
      category: Category;
      brand: string;
      model: string;
      specs: Record<string, unknown>;
      datasheetUrl: string | null;
    },
  ): Promise<MR<string>>;
  // VServe admin
  vserveCompanyId(): Promise<string | null>;
  setVserveCompany(slug: string): Promise<MR<string | null>>;
}

const MESSAGES: Record<string, string> = {
  'only the owner or an admin can manage listings':
    'Only the owner or an admin can manage listings.',
  'only Verified companies can sell in the marketplace':
    'Only Verified companies can sell in the marketplace.',
  'product not found': 'That product was not found.',
  'listing not found': 'That listing was not found.',
  'enter a price': 'Enter the price.',
  'quantity prices must start at 2 or more, go up in quantity and down in price, and stay below the unit price':
    'Quantity prices must start at 2 or more, go up in quantity and down in price, and stay below the unit price.',
  'admins only': 'VServe admins only.',
  'company not found': 'No company has that web address.',
};
const friendly = (m: string | undefined, code?: string) =>
  code === '23505'
    ? 'You already list that product. Edit the listing instead.'
    : ((m && MESSAGES[m]) ?? 'Something went wrong. Try again.');
type Row = Record<string, unknown>;
const tiersOut = (t: unknown): Tier[] =>
  (Array.isArray(t) ? t : []).map((x: Row) => ({
    minQty: Number(x.min_qty),
    priceCentavos: Number(x.price_centavos),
  }));
const tiersIn = (t: Tier[]) =>
  t.map((x) => ({ min_qty: x.minQty, price_centavos: x.priceCentavos }));
const listingJson = (i: ListingInput) => ({
  product_id: i.productId,
  price_centavos: i.priceCentavos,
  b2b_tiers: tiersIn(i.tiers),
  stock: i.stock,
  lead_time_days: i.leadTimeDays,
  warranty_years: i.warrantyYears,
  ships_from: i.shipsFrom,
  returns_policy: i.returnsPolicy,
  active: i.active,
  delivery_fee_centavos: i.deliveryFeeCentavos,
  pickup_ok: i.pickupOk,
});

class SupabaseMarket implements MarketService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async search(f: { category?: Category | null; q?: string | null; listingId?: string | null }) {
    const { data } = await (
      await this.db()
    ).rpc('market_search', {
      p_category: f.category ?? null,
      p_q: f.q?.slice(0, 80) ?? null,
      p_listing: f.listingId ?? null,
    });
    return ((data as Row[] | null) ?? []).map(
      (r): MarketListing => ({
        listingId: r.listing_id as string,
        productId: r.product_id as string,
        category: r.category as Category,
        brand: r.brand as string,
        model: r.model as string,
        specs: (r.specs as Record<string, unknown>) ?? {},
        datasheetUrl: (r.datasheet_url as string | null) ?? null,
        certifications: (r.certifications as string[]) ?? [],
        priceCentavos: Number(r.price_centavos),
        tiers: tiersOut(r.b2b_tiers),
        stock: Number(r.stock),
        leadTimeDays: Number(r.lead_time_days),
        warrantyYears: r.warranty_years === null ? null : Number(r.warranty_years),
        shipsFrom: r.ships_from as string,
        returnsPolicy: r.returns_policy as string,
        seller: {
          id: r.seller_id as string,
          name: r.seller_name as string,
          slug: r.seller_slug as string,
          level: r.seller_level as string,
          rating: r.seller_rating === null ? null : Number(r.seller_rating),
          reviews: Number(r.seller_reviews ?? 0),
        },
        soldByVserve: Boolean(r.sold_by_vserve),
        updatedAt: r.updated_at as string,
        deliveryFeeCentavos: Number(r.delivery_fee_centavos ?? 0),
        pickupOk: Boolean(r.pickup_ok),
      }),
    );
  }
  async sellerOk(companyId: string) {
    const { data } = await (await this.db()).rpc('market_seller_ok', { p_company: companyId });
    return data === true;
  }
  async myListings(companyId: string): Promise<MyListing[]> {
    const { data } = await (await this.db())
      .from('listings')
      .select('*, products(category, brand, model)')
      .eq('company_id', companyId)
      .order('updated_at', { ascending: false });
    return ((data as Row[] | null) ?? []).map((r) => {
      const p = r.products as Row;
      return {
        id: r.id as string,
        productId: r.product_id as string,
        category: p.category as Category,
        brand: p.brand as string,
        model: p.model as string,
        priceCentavos: Number(r.price_centavos),
        tiers: tiersOut(r.b2b_tiers),
        stock: Number(r.stock),
        leadTimeDays: Number(r.lead_time_days),
        warrantyYears: r.warranty_years === null ? null : Number(r.warranty_years),
        shipsFrom: r.ships_from as string,
        returnsPolicy: r.returns_policy as string,
        active: Boolean(r.active),
        updatedAt: r.updated_at as string,
        deliveryFeeCentavos: Number(r.delivery_fee_centavos ?? 0),
        pickupOk: Boolean(r.pickup_ok),
      };
    });
  }
  async products(companyId: string): Promise<CatalogProduct[]> {
    const { data } = await (await this.db())
      .from('products')
      .select('id, company_id, category, brand, model, specs, datasheet_url')
      .or(`company_id.is.null,company_id.eq.${companyId}`)
      .order('brand')
      .order('model')
      .limit(1000);
    return ((data as Row[] | null) ?? []).map((r) => ({
      id: r.id as string,
      companyId: (r.company_id as string | null) ?? null,
      category: r.category as Category,
      brand: r.brand as string,
      model: r.model as string,
      specs: (r.specs as Record<string, unknown>) ?? {},
      datasheetUrl: (r.datasheet_url as string | null) ?? null,
    }));
  }
  async saveListing(companyId: string, id: string | null, i: ListingInput) {
    const { data, error } = await (
      await this.db()
    ).rpc('save_listing', {
      p_company: companyId,
      p_id: id,
      p: listingJson(i),
    });
    return error
      ? { ok: false as const, message: friendly(error.message, error.code) }
      : { ok: true as const, value: data as string };
  }
  async addProduct(
    companyId: string,
    p: {
      category: Category;
      brand: string;
      model: string;
      specs: Record<string, unknown>;
      datasheetUrl: string | null;
    },
  ) {
    const { data, error } = await (
      await this.db()
    )
      .from('products')
      .insert({
        company_id: companyId,
        category: p.category,
        brand: p.brand,
        model: p.model,
        specs: p.specs,
        datasheet_url: p.datasheetUrl,
      })
      .select('id')
      .single();
    if (error)
      return {
        ok: false as const,
        message:
          error.code === '23505'
            ? 'That model is already in your list.'
            : 'Only the owner, an admin or an engineer can add products.',
      };
    return { ok: true as const, value: data.id as string };
  }
  async vserveCompanyId() {
    const { data } = await (await this.db())
      .from('settings')
      .select('value')
      .eq('key', 'marketplace.vserve_company_id')
      .maybeSingle();
    return typeof data?.value === 'string' ? data.value : null;
  }
  async setVserveCompany(slug: string) {
    const { data, error } = await (
      await this.db()
    ).rpc('admin_set_vserve_company', { p_slug: slug });
    return error
      ? { ok: false as const, message: friendly(error.message) }
      : { ok: true as const, value: (data as string | null) ?? null };
  }
}

// ---------------------------------------------------------------- fake (tests, local dev)
interface FakeListing extends Omit<MyListing, 'category' | 'brand' | 'model'> {
  companyId: string;
}
interface MStore {
  listings: Map<string, FakeListing>;
  products: Map<string, CatalogProduct>;
  vserveCompanyId: string | null;
}
const g = globalThis as unknown as { __vsFakeShop?: MStore };
export const fakeShop: MStore = (g.__vsFakeShop ??= {
  listings: new Map(),
  products: new Map(),
  vserveCompanyId: null,
});
const RANK: Record<string, number> = { unverified: 0, basic: 1, verified: 2, pro: 3 };

/** Every catalogue product in the fake: studio panels and equipment, plus shop-only items. */
export function fakeCatalog(): CatalogProduct[] {
  return [
    ...[...fakeStudio.products.values()].map((p) => ({
      id: p.id,
      companyId: p.companyId,
      category: 'panel' as const,
      brand: p.brand,
      model: p.model,
      specs: p.specs as unknown as Record<string, unknown>,
      datasheetUrl: p.datasheetUrl ?? null,
    })),
    ...[...fakeStudio.equipment.values()].map((e) => ({
      id: e.item.id,
      companyId: e.item.companyId,
      category: e.category,
      brand: e.item.brand,
      model: e.item.model,
      specs: e.item.specs as unknown as Record<string, unknown>,
      datasheetUrl: e.item.datasheetUrl ?? null,
    })),
    ...fakeShop.products.values(),
  ];
}

class FakeMarket implements MarketService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)
      ?.role;
  }
  async sellerOk(companyId: string) {
    return (
      (RANK[fakeCompanies.companies.get(companyId)?.verificationLevel ?? 'unverified'] ?? 0) >= 2
    );
  }
  async search(f: { category?: Category | null; q?: string | null; listingId?: string | null }) {
    const products = new Map(fakeCatalog().map((p) => [p.id, p]));
    const q = (f.q ?? '').replace(/[%_]/g, '').trim().toLowerCase();
    const out: MarketListing[] = [];
    for (const l of fakeShop.listings.values()) {
      const p = products.get(l.productId);
      const c = fakeCompanies.companies.get(l.companyId);
      if (!p || !c || !l.active || !(await this.sellerOk(l.companyId))) continue;
      if (f.listingId && l.id !== f.listingId) continue;
      if (f.category && p.category !== f.category) continue;
      if (q && !`${p.brand} ${p.model}`.toLowerCase().includes(q)) continue;
      out.push({
        listingId: l.id,
        productId: p.id,
        category: p.category,
        brand: p.brand,
        model: p.model,
        specs: p.specs,
        datasheetUrl: p.datasheetUrl,
        certifications: [],
        priceCentavos: l.priceCentavos,
        tiers: l.tiers,
        stock: l.stock,
        leadTimeDays: l.leadTimeDays,
        warrantyYears: l.warrantyYears,
        shipsFrom: l.shipsFrom,
        returnsPolicy: l.returnsPolicy,
        seller: {
          id: c.id,
          name: c.tradeName || c.legalName,
          slug: c.slug,
          level: c.verificationLevel,
          rating: null,
          reviews: 0,
        },
        soldByVserve: fakeShop.vserveCompanyId === c.id,
        updatedAt: l.updatedAt,
        deliveryFeeCentavos: l.deliveryFeeCentavos,
        pickupOk: l.pickupOk,
      });
    }
    return out;
  }
  async myListings(companyId: string) {
    if (!(await this.role(companyId))) return [];
    const products = new Map(fakeCatalog().map((p) => [p.id, p]));
    return [...fakeShop.listings.values()]
      .filter((l) => l.companyId === companyId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((l) => {
        const p = products.get(l.productId)!;
        return {
          id: l.id,
          productId: l.productId,
          priceCentavos: l.priceCentavos,
          tiers: l.tiers,
          stock: l.stock,
          leadTimeDays: l.leadTimeDays,
          warrantyYears: l.warrantyYears,
          shipsFrom: l.shipsFrom,
          returnsPolicy: l.returnsPolicy,
          active: l.active,
          updatedAt: l.updatedAt,
          deliveryFeeCentavos: l.deliveryFeeCentavos,
          pickupOk: l.pickupOk,
          category: p.category,
          brand: p.brand,
          model: p.model,
        };
      });
  }
  async products(companyId: string) {
    return fakeCatalog()
      .filter((p) => p.companyId === null || p.companyId === companyId)
      .sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`));
  }
  async saveListing(companyId: string, id: string | null, i: ListingInput) {
    const role = await this.role(companyId);
    if (role !== 'owner' && role !== 'admin')
      return {
        ok: false as const,
        message: MESSAGES['only the owner or an admin can manage listings']!,
      };
    if (!(await this.sellerOk(companyId)))
      return {
        ok: false as const,
        message: MESSAGES['only Verified companies can sell in the marketplace']!,
      };
    const p = fakeCatalog().find((x) => x.id === i.productId);
    if (!p || (p.companyId !== null && p.companyId !== companyId))
      return { ok: false as const, message: MESSAGES['product not found']! };
    const now = new Date().toISOString();
    if (id) {
      const l = fakeShop.listings.get(id);
      if (!l || l.companyId !== companyId || l.productId !== i.productId)
        return { ok: false as const, message: MESSAGES['listing not found']! };
      Object.assign(l, { ...i, updatedAt: now });
      return { ok: true as const, value: id };
    }
    if (
      [...fakeShop.listings.values()].some(
        (l) => l.companyId === companyId && l.productId === i.productId,
      )
    )
      return { ok: false as const, message: friendly(undefined, '23505') };
    const nid = randomUUID();
    fakeShop.listings.set(nid, { id: nid, companyId, ...i, updatedAt: now });
    return { ok: true as const, value: nid };
  }
  async addProduct(
    companyId: string,
    p: {
      category: Category;
      brand: string;
      model: string;
      specs: Record<string, unknown>;
      datasheetUrl: string | null;
    },
  ) {
    const role = await this.role(companyId);
    if (!role || !['owner', 'admin', 'engineer'].includes(role))
      return {
        ok: false as const,
        message: 'Only the owner, an admin or an engineer can add products.',
      };
    if (
      fakeCatalog().some(
        (x) =>
          x.companyId === companyId &&
          x.category === p.category &&
          x.brand.toLowerCase() === p.brand.toLowerCase() &&
          x.model.toLowerCase() === p.model.toLowerCase(),
      )
    )
      return { ok: false as const, message: 'That model is already in your list.' };
    const id = randomUUID();
    fakeShop.products.set(id, { id, companyId, ...p });
    return { ok: true as const, value: id };
  }
  async vserveCompanyId() {
    return fakeShop.vserveCompanyId;
  }
  async setVserveCompany(slug: string) {
    if (!(await this.auth.getAccount())?.isAdmin)
      return { ok: false as const, message: MESSAGES['admins only']! };
    if (!slug.trim()) {
      fakeShop.vserveCompanyId = null;
      return { ok: true as const, value: null };
    }
    const c = [...fakeCompanies.companies.values()].find(
      (x) => x.slug === slug.trim().toLowerCase(),
    );
    if (!c) return { ok: false as const, message: MESSAGES['company not found']! };
    fakeShop.vserveCompanyId = c.id;
    return { ok: true as const, value: c.id };
  }
}

export function getMarketService(): MarketService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeMarket() : d === 'supabase' ? new SupabaseMarket() : null;
}
