import { Card, Chip, ErrorState, formatCentavos, Input, KeyValue } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { addToCartAction } from '@/lib/market/order-actions';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DemoBanner, DemoChip } from '@/components/demo-banner';
import { LevelBadge } from '@/components/verification/level-badge';
import { CATEGORIES, designReady, specLines } from '@/lib/catalog/specs';
import { isDemo } from '@/lib/demo';
import { rankMarket, unitPrice } from '@/lib/market/rank';
import { getMarketService } from '@/lib/market/service';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ listingId: string }> }) {
  const { listingId } = await params;
  const l = /^[0-9a-f-]{36}$/i.test(listingId)
    ? (await getMarketService()?.search({ listingId }))?.[0]
    : null;
  return { title: l ? `${l.brand} ${l.model}` : 'Product' };
}

/** One listing: specs, quantity prices, returns policy, seller, other sellers of the same model. */
export default async function ListingPage({ params }: { params: Promise<{ listingId: string }> }) {
  const { listingId } = await params;
  const svc = getMarketService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  if (!/^[0-9a-f-]{36}$/i.test(listingId)) notFound();
  const [l] = await svc.search({ listingId });
  if (!l) notFound();
  const others = rankMarket(
    (await svc.search({ category: l.category, q: `${l.brand} ${l.model}` })).filter(
      (o) => o.productId === l.productId && o.listingId !== l.listingId,
    ),
  );
  const u = unitPrice(l);
  const level = l.seller.level as 'basic' | 'verified' | 'pro';

  const demo = isDemo(l.seller.slug);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href="/shop"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Shop
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">
          {l.brand} {l.model}
        </h1>
        {l.soldByVserve ? <Chip tone="sun">Sold by VServe</Chip> : null}
        {demo ? <DemoChip /> : null}
      </div>
      {demo ? <DemoBanner what="Products" /> : null}
      <p className="text-muted">{CATEGORIES[l.category]}</p>

      <Card className="flex flex-col gap-2">
        <p className="text-2xl font-extrabold">{formatCentavos(l.priceCentavos)}</p>
        {u ? (
          <p className="text-sm text-muted">
            ₱
            {(u.centavos / 100).toLocaleString('en-PH', {
              maximumFractionDigits: u.unit === 'W' ? 2 : 0,
            })}{' '}
            per {u.unit === 'W' ? 'watt' : 'usable kWh'}
          </p>
        ) : null}
        <p>
          {l.stock > 0 ? `${l.stock} in stock` : 'Out of stock'}. Ships in{' '}
          {l.leadTimeDays === 0 ? 'the same day' : `${l.leadTimeDays} days`} from {l.shipsFrom}.
          {l.warrantyYears !== null ? ` ${l.warrantyYears}-year warranty from the seller.` : ''}
        </p>
        {l.tiers.length ? (
          <div>
            <h2 className="font-bold">Quantity prices</h2>
            <table className="mt-1 w-full text-sm">
              <caption className="sr-only">Price per item by quantity</caption>
              <thead>
                <tr className="text-left text-muted">
                  <th scope="col" className="py-1 font-normal">
                    Quantity
                  </th>
                  <th scope="col" className="py-1 font-normal">
                    Price each
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-1">1 to {l.tiers[0]!.minQty - 1}</td>
                  <td className="py-1">{formatCentavos(l.priceCentavos)}</td>
                </tr>
                {l.tiers.map((t, i) => (
                  <tr key={t.minQty}>
                    <td className="py-1">
                      {t.minQty}
                      {l.tiers[i + 1] ? ` to ${l.tiers[i + 1]!.minQty - 1}` : ' or more'}
                    </td>
                    <td className="py-1">{formatCentavos(t.priceCentavos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="text-sm">
          Delivery:{' '}
          {l.deliveryFeeCentavos ? `${formatCentavos(l.deliveryFeeCentavos)} per order` : 'free'}
          {l.pickupOk ? '. Free pickup from the seller.' : '.'}
        </p>
        {demo ? (
          <p className="font-bold">This is a demo item. It cannot be ordered.</p>
        ) : l.stock > 0 ? (
          <ActionForm
            action={addToCartAction}
            hidden={{ listingId: l.listingId }}
            label="Add to cart"
          >
            <Input name="qty" label="Quantity" inputMode="numeric" defaultValue="1" required />
            <SubmitButton fullWidth>Add to cart</SubmitButton>
          </ActionForm>
        ) : (
          <p className="font-bold">Out of stock.</p>
        )}
        <p className="text-xs text-muted">
          Quantity prices apply when you buy for your company. VServe holds your payment and pays
          the seller after delivery.
        </p>
      </Card>

      <Card as="section" aria-labelledby="spec-h" className="flex flex-col gap-2">
        <h2 id="spec-h" className="text-lg font-bold">
          Specifications
        </h2>
        <KeyValue items={specLines(l.specs)} />
        {['panel', 'inverter', 'battery'].includes(l.category) ? (
          <p className="text-sm">
            {designReady(l.category, l.specs)
              ? 'Complete datasheet values: solar companies can use it in a design.'
              : 'Datasheet values are incomplete, so it cannot be used in a design yet.'}
          </p>
        ) : null}
        {l.certifications.length ? (
          <p className="text-sm">Certifications: {l.certifications.join(', ')}</p>
        ) : null}
        {l.datasheetUrl ? (
          <a
            href={l.datasheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 w-fit items-center underline underline-offset-4"
          >
            Datasheet
          </a>
        ) : null}
      </Card>

      <Card as="section" aria-labelledby="seller-h" className="flex flex-col gap-1">
        <h2 id="seller-h" className="text-lg font-bold">
          Seller
        </h2>
        <p>
          <Link
            href={`/companies/${l.seller.slug}`}
            className="font-bold underline underline-offset-4"
          >
            {l.seller.name}
          </Link>
          {l.seller.rating !== null
            ? ` · ${l.seller.rating.toFixed(1)}★ from ${l.seller.reviews} reviews`
            : ' · no reviews yet'}
        </p>
        {demo ? (
          <DemoChip />
        ) : level === 'verified' || level === 'pro' || level === 'basic' ? (
          <LevelBadge level={level} />
        ) : null}
        <h3 className="mt-2 font-bold">Returns</h3>
        <p className="text-sm whitespace-pre-line">{l.returnsPolicy}</p>
      </Card>

      {others.length ? (
        <section aria-labelledby="others-h" className="flex flex-col gap-2">
          <h2 id="others-h" className="text-lg font-bold">
            Other sellers of this model
          </h2>
          <ul className="flex flex-col gap-2">
            {others.map((o) => (
              <li key={o.listingId}>
                <Link
                  href={`/shop/${o.listingId}`}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface p-3"
                >
                  <span>
                    {o.seller.name}
                    {o.soldByVserve ? ' (Sold by VServe)' : ''}
                  </span>
                  <span className="font-bold">{formatCentavos(o.priceCentavos)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
