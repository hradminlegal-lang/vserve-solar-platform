import { Card, Chip, EmptyState, ErrorState, formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { ListingForm } from '@/components/market/listing-form';
import { ShopProductForm } from '@/components/market/shop-product-form';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { CATEGORIES, designReady, isDesignCategory } from '@/lib/catalog/specs';
import { getSaleService } from '@/lib/market/sales';
import { getMarketService } from '@/lib/market/service';

export const metadata = { title: 'Store', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** W7: the company's marketplace listings. */
export default async function StorePage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { company: slug } = await params;
  const { saved } = await searchParams;
  if (slug === DEMO_SLUG)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Store</h1>
        <EmptyState title="Sample workspace" body="Create a company to sell in the shop." />
      </div>
    );
  const { company } = await requireCompany(slug, `/w/${slug}/store`);
  const svc = getMarketService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const [sellerOk, listings, products] = await Promise.all([
    svc.sellerOk(company.id),
    svc.myListings(company.id),
    svc.products(company.id),
  ]);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  const listed = new Set(listings.map((l) => l.productId));
  const choices = products
    .filter(
      (p) =>
        !listed.has(p.id) && (!isDesignCategory(p.category) || designReady(p.category, p.specs)),
    )
    .map((p) => ({
      id: p.id,
      label: `${CATEGORIES[p.category]}: ${p.brand} ${p.model}${p.companyId ? ' (your product)' : ''}`,
    }));

  const pct = await getSaleService()?.commissionPct();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">Store</h1>
        <Link
          href={`/w/${slug}/store/orders`}
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Shop orders
        </Link>
      </div>
      {saved ? <WarningBanner tone="good" title="Listing saved." /> : null}
      {!sellerOk ? (
        <WarningBanner tone="warn" title="Only Verified companies can sell in the marketplace">
          Your listings stay hidden from the shop until VServe sets your company to Verified or Pro.{' '}
          <Link href={`/w/${slug}/settings`} className="font-bold underline underline-offset-4">
            Upload your documents
          </Link>
          .
        </WarningBanner>
      ) : null}

      <section aria-labelledby="mine-h" className="flex flex-col gap-2">
        <h2 id="mine-h" className="font-display text-lg font-bold">
          Your listings
        </h2>
        {listings.length === 0 ? (
          <EmptyState title="No listings yet" body="List a product below to sell it in the shop." />
        ) : (
          <ul className="flex flex-col gap-2">
            {listings.map((l) => (
              <li key={l.id}>
                <Card className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Link
                      href={`/w/${slug}/store/${l.id}`}
                      className="font-bold underline underline-offset-4"
                    >
                      {l.brand} {l.model}
                    </Link>
                    <p className="text-sm text-muted">
                      {CATEGORIES[l.category]} · {formatCentavos(l.priceCentavos)} · {l.stock} in
                      stock · ships in {l.leadTimeDays} days
                      {l.tiers.length ? ` · ${l.tiers.length} quantity prices` : ''}
                    </p>
                  </div>
                  <Chip tone={l.active && sellerOk ? 'good' : 'neutral'}>
                    {l.active ? (sellerOk ? 'In the shop' : 'Hidden until Verified') : 'Paused'}
                  </Chip>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {manager ? (
        <>
          <Card as="section" aria-labelledby="new-h" className="flex flex-col gap-3">
            <h2 id="new-h" className="text-lg font-bold">
              List a product
            </h2>
            {pct ? (
              <p className="text-sm">
                VServe holds each payment and pays you when the buyer confirms delivery, or 7 days
                after you record delivery. It keeps {pct}% of the item total (not of the delivery
                fee).
              </p>
            ) : null}
            <p className="text-sm text-muted">
              Panels, inverters and batteries come from the catalogue with complete datasheet
              values, so buyers can use them in designs. Add your own models under{' '}
              <Link href={`/w/${slug}/designs`} className="underline underline-offset-4">
                Designs
              </Link>
              .
            </p>
            {choices.length ? (
              <ListingForm slug={slug} listing={null} products={choices} />
            ) : (
              <p className="text-sm">Every product you can list is already listed.</p>
            )}
          </Card>
          <Card as="section" aria-labelledby="prod-h" className="flex flex-col gap-3">
            <h2 id="prod-h" className="text-lg font-bold">
              Add mounting, cables, protection, kits or accessories
            </h2>
            <ShopProductForm slug={slug} />
          </Card>
        </>
      ) : (
        <p className="text-sm text-muted">Only the owner or an admin can manage listings.</p>
      )}
    </div>
  );
}
