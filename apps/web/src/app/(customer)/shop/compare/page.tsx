import { isDemo } from '@/lib/demo';
import { EmptyState, ErrorState, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { CATEGORIES } from '@/lib/catalog/specs';
import { bayesRating, unitPrice } from '@/lib/market/rank';
import { getMarketService } from '@/lib/market/service';
import type { MarketListing } from '@/lib/market/types';

export const metadata = { title: 'Compare equipment' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/i;

/** Compare up to 4: price, ₱/W, ₱/kWh, efficiency, warranty, lead time, seller rating. */
export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const svc = getMarketService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const raw = sp.ids;
  const ids = [
    ...new Set((Array.isArray(raw) ? raw : raw ? [raw] : []).filter((i) => UUID.test(i))),
  ];
  const tooMany = ids.length > 4;
  const found = (
    await Promise.all(ids.slice(0, 4).map((id) => svc.search({ listingId: id })))
  ).flat();
  if (found.length < 2)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Compare</h1>
        <EmptyState title="Pick 2 to 4 items" body="Tick “Compare” on 2 to 4 items in the shop." />
        <Link
          href="/shop"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Back to the shop
        </Link>
      </div>
    );

  const num = (l: MarketListing, k: string) =>
    typeof l.specs[k] === 'number' ? (l.specs[k] as number) : null;
  const rows: { label: string; cell: (l: MarketListing) => string }[] = [
    { label: 'Category', cell: (l) => CATEGORIES[l.category] },
    { label: 'Price', cell: (l) => formatCentavos(l.priceCentavos) },
    {
      label: '₱ per W',
      cell: (l) => {
        const u = unitPrice(l);
        return u?.unit === 'W' ? `₱${(u.centavos / 100).toFixed(2)}` : '—';
      },
    },
    {
      label: '₱ per usable kWh',
      cell: (l) => {
        const u = unitPrice(l);
        return u?.unit === 'kWh' ? formatCentavos(u.centavos) : '—';
      },
    },
    {
      label: 'Power',
      cell: (l) =>
        num(l, 'watts') ? `${num(l, 'watts')} W` : num(l, 'ac_kw') ? `${num(l, 'ac_kw')} kW` : '—',
    },
    {
      label: 'Efficiency',
      cell: (l) => (num(l, 'efficiency_pct') ? `${num(l, 'efficiency_pct')}%` : '—'),
    },
    {
      label: 'Usable energy',
      cell: (l) => (num(l, 'usable_kwh') ? `${num(l, 'usable_kwh')} kWh` : '—'),
    },
    {
      label: 'Warranty',
      cell: (l) =>
        l.warrantyYears !== null
          ? `${l.warrantyYears} years`
          : num(l, 'product_warranty_years')
            ? `${num(l, 'product_warranty_years')} years`
            : '—',
    },
    {
      label: 'Lead time',
      cell: (l) => (l.leadTimeDays === 0 ? 'Same day' : `${l.leadTimeDays} days`),
    },
    { label: 'Stock', cell: (l) => (l.stock > 0 ? String(l.stock) : 'Out of stock') },
    {
      label: 'Seller rating',
      cell: (l) =>
        l.seller.rating !== null
          ? `${l.seller.rating.toFixed(1)}★ (${l.seller.reviews}), weighted ${bayesRating(l.seller.rating, l.seller.reviews).toFixed(2)}`
          : 'No reviews yet',
    },
    {
      label: 'Seller',
      cell: (l) =>
        `${l.seller.name}${l.soldByVserve ? ' (Sold by VServe)' : ''}${isDemo(l.seller.slug) ? ' (Demo)' : ''}`,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Compare</h1>
      {tooMany ? <p className="text-sm">Showing the first 4 you picked.</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <caption className="sr-only">Side-by-side comparison</caption>
          <thead>
            <tr>
              <th scope="col" className="p-2 text-left">
                <span className="sr-only">Detail</span>
              </th>
              {found.map((l) => (
                <th key={l.listingId} scope="col" className="p-2 text-left align-top">
                  <Link href={`/shop/${l.listingId}`} className="underline underline-offset-4">
                    {l.brand} {l.model}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-line">
                <th scope="row" className="p-2 text-left font-normal text-muted">
                  {r.label}
                </th>
                {found.map((l) => (
                  <td key={l.listingId} className="p-2">
                    {r.cell(l)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Link
        href="/shop"
        className="inline-flex min-h-12 w-fit items-center underline underline-offset-4"
      >
        Back to the shop
      </Link>
    </div>
  );
}
