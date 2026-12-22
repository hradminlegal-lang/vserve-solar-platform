import { Card, Chip, EmptyState, ErrorState, formatCentavos, Input, Select } from '@vserve/ui';
import Link from 'next/link';
import { DemoBanner, DemoChip } from '@/components/demo-banner';
import { CATEGORIES, type Category } from '@/lib/catalog/specs';
import { isDemo } from '@/lib/demo';
import { rankMarket, unitPrice, WHY_THIS_ORDER } from '@/lib/market/rank';
import { getMarketService } from '@/lib/market/service';
import { SORTS, type SortKey } from '@/lib/market/types';

export const metadata = {
  title: 'Shop solar equipment',
  description: 'Compare panels, inverters, batteries and parts from verified sellers.',
};
export const dynamic = 'force-dynamic';

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const unitText = (c: number, u: 'W' | 'kWh') =>
  `₱${(c / 100).toLocaleString('en-PH', { maximumFractionDigits: u === 'W' ? 2 : 0 })}/${u}`;

/** Equipment marketplace: search, filter, sort, pick up to 4 to compare. */
export default async function ShopPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const svc = getMarketService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const category = (one(sp.category) in CATEGORIES ? one(sp.category) : null) as Category | null;
  const q = one(sp.q).slice(0, 80);
  const sort = (one(sp.sort) in SORTS ? one(sp.sort) : 'best') as SortKey;
  const inStock = one(sp.stock) === '1';
  const all = await svc.search({ category, q: q || null });
  const items = rankMarket(inStock ? all.filter((l) => l.stock > 0) : all, sort);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">Shop</h1>
        <Link
          href="/cart"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Cart
        </Link>
      </div>
      {all.some((l) => isDemo(l.seller.slug)) ? <DemoBanner what="Products" /> : null}
      <form method="get" className="flex flex-col gap-3" aria-label="Search the shop">
        <Input name="q" label="Search brand or model" defaultValue={q} autoComplete="off" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            name="category"
            label="Category"
            defaultValue={category ?? ''}
            options={[
              { value: '', label: 'All' },
              ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Select
            name="sort"
            label="Sort by"
            defaultValue={sort}
            options={Object.entries(SORTS).map(([value, label]) => ({ value, label }))}
          />
        </div>
        <label className="flex min-h-12 items-center gap-2">
          <input
            type="checkbox"
            name="stock"
            value="1"
            defaultChecked={inStock}
            className="h-5 w-5"
          />
          In stock only
        </label>
        <button
          type="submit"
          className="min-h-12 rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
        >
          Search
        </button>
      </form>

      <details className="text-sm">
        <summary className="min-h-12 cursor-pointer py-3 font-bold">Why this order?</summary>
        <p>{WHY_THIS_ORDER}</p>
      </details>

      {items.length === 0 ? (
        <EmptyState
          title={all.length === 0 && !q && !category ? 'Nothing for sale yet' : 'No matches'}
          body={
            all.length === 0 && !q && !category
              ? 'Verified sellers will list panels, inverters and batteries here.'
              : 'Try another search or category.'
          }
        />
      ) : (
        <form
          method="get"
          action="/shop/compare"
          className="flex flex-col gap-3"
          aria-label="Results"
        >
          <p className="text-sm text-muted">
            {items.length} {items.length === 1 ? 'item' : 'items'}. Tick up to 4 to compare.
          </p>
          <ul className="flex flex-col gap-3">
            {items.map((l) => {
              const u = unitPrice(l);
              return (
                <li key={l.listingId}>
                  <Card className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/shop/${l.listingId}`}
                        className="text-lg font-bold underline-offset-4 hover:underline"
                      >
                        {l.brand} {l.model}
                      </Link>
                      {l.soldByVserve ? <Chip tone="sun">Sold by VServe</Chip> : null}
                      {isDemo(l.seller.slug) ? <DemoChip /> : null}
                    </div>
                    <p className="text-sm text-muted">
                      {CATEGORIES[l.category]}
                      {typeof l.specs.watts === 'number' ? ` · ${l.specs.watts} W` : ''}
                      {typeof l.specs.usable_kwh === 'number'
                        ? ` · ${l.specs.usable_kwh} kWh usable`
                        : ''}
                      {typeof l.specs.ac_kw === 'number' ? ` · ${l.specs.ac_kw} kW` : ''}
                    </p>
                    <p className="text-xl font-bold" data-testid="listing-price">
                      {formatCentavos(l.priceCentavos)}
                      {u ? (
                        <span className="ml-2 text-sm font-normal text-muted">
                          {unitText(u.centavos, u.unit)}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-sm">
                      {l.stock > 0 ? `${l.stock} in stock` : 'Out of stock'} · ships in{' '}
                      {l.leadTimeDays === 0 ? 'same day' : `${l.leadTimeDays} days`} from{' '}
                      {l.shipsFrom}
                      {l.warrantyYears !== null ? ` · ${l.warrantyYears}-year warranty` : ''}
                    </p>
                    <p className="text-sm text-muted">
                      Sold by {l.seller.name}
                      {l.seller.rating !== null
                        ? ` · ${l.seller.rating.toFixed(1)}★ (${l.seller.reviews})`
                        : ' · no reviews yet'}
                    </p>
                    <label className="flex min-h-12 w-fit items-center gap-2 text-sm">
                      <input type="checkbox" name="ids" value={l.listingId} className="h-5 w-5" />
                      Compare
                      <span className="sr-only">
                        {' '}
                        {l.brand} {l.model} from {l.seller.name}
                      </span>
                    </label>
                  </Card>
                </li>
              );
            })}
          </ul>
          <button
            type="submit"
            className="sticky bottom-3 min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
          >
            Compare selected
          </button>
        </form>
      )}
    </div>
  );
}
