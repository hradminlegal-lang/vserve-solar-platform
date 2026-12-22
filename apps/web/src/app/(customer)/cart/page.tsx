import { Card, EmptyState, ErrorState, formatCentavos, Input } from '@vserve/ui';
import Link from 'next/link';
import { CheckoutForm } from '@/components/market/checkout-form';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { getCompanyService } from '@/lib/companies';
import { requireSignedIn } from '@/lib/companies/guard';
import { updateCartAction } from '@/lib/market/order-actions';
import { getOrderService } from '@/lib/market/orders';

export const metadata = { title: 'Cart', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** The cart, grouped by seller, with an estimate; the database works out the final prices. */
export default async function CartPage() {
  await requireSignedIn('/cart');
  const svc = getOrderService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const [lines, companies] = await Promise.all([
    svc.cart(),
    getCompanyService()?.myCompanies() ?? Promise.resolve([]),
  ]);
  const live = lines.filter((l) => l.listing);
  const sellers = [...new Set(live.map((l) => l.listing!.seller.id))];
  const groups = sellers.map((s) => {
    const items = live.filter((l) => l.listing!.seller.id === s);
    const subtotal = items.reduce((a, l) => a + l.qty * l.listing!.priceCentavos, 0);
    const fee = Math.max(...items.map((l) => l.listing!.deliveryFeeCentavos));
    return {
      seller: items[0]!.listing!.seller,
      items,
      subtotal,
      fee,
      pickupOk: items.every((l) => l.listing!.pickupOk),
    };
  });
  const total = groups.reduce((a, g) => a + g.subtotal + g.fee, 0);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Cart</h1>
      {lines.length === 0 ? (
        <>
          <EmptyState title="Your cart is empty" body="Add equipment from the shop." />
          <Link
            href="/shop"
            className="inline-flex min-h-12 items-center underline underline-offset-4"
          >
            Go to the shop
          </Link>
        </>
      ) : (
        <>
          {lines.length > live.length ? (
            <p className="text-sm">
              Some items are no longer for sale and will be left out. Remove them below.
            </p>
          ) : null}
          {groups.map((g) => (
            <Card
              key={g.seller.id}
              as="section"
              aria-label={`From ${g.seller.name}`}
              className="flex flex-col gap-3"
            >
              <h2 className="font-bold">From {g.seller.name}</h2>
              <ul className="flex flex-col gap-3">
                {g.items.map((l) => (
                  <li
                    key={l.listingId}
                    className="flex flex-col gap-1 border-b border-line pb-3 last:border-0"
                  >
                    <p className="font-bold">
                      {l.listing!.brand} {l.listing!.model}
                    </p>
                    <p className="text-sm text-muted">
                      {formatCentavos(l.listing!.priceCentavos)} each · {l.listing!.stock} in stock
                    </p>
                    <ActionForm
                      action={updateCartAction}
                      hidden={{ listingId: l.listingId }}
                      label={`Quantity of ${l.listing!.brand} ${l.listing!.model}`}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <div className="w-28">
                        <Input
                          name="qty"
                          label="Quantity"
                          inputMode="numeric"
                          defaultValue={String(l.qty)}
                        />
                      </div>
                      <SubmitButton variant="secondary">Update</SubmitButton>
                    </ActionForm>
                    <ActionForm
                      action={updateCartAction}
                      hidden={{ listingId: l.listingId, remove: '1' }}
                      label={`Remove ${l.listing!.brand} ${l.listing!.model}`}
                    >
                      <SubmitButton variant="ghost">Remove</SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
              <p className="text-sm">
                Items {formatCentavos(g.subtotal)} · delivery{' '}
                {g.fee ? formatCentavos(g.fee) : 'free'}
                {g.pickupOk ? ' (or free pickup)' : ''}
              </p>
            </Card>
          ))}
          {lines
            .filter((l) => !l.listing)
            .map((l) => (
              <ActionForm
                key={l.listingId}
                action={updateCartAction}
                hidden={{ listingId: l.listingId, remove: '1' }}
                label="Remove item"
              >
                <SubmitButton variant="ghost">Remove an item no longer for sale</SubmitButton>
              </ActionForm>
            ))}
          {groups.length ? (
            <Card as="section" aria-labelledby="pay-h" className="flex flex-col gap-3">
              <h2 id="pay-h" className="text-lg font-bold">
                About {formatCentavos(total)} with delivery
              </h2>
              <p className="text-sm text-muted">
                Each seller ships its own items, so you get one order per seller. You pay once.
                Quantity prices for business buyers and pickup are worked out on the next step.
              </p>
              <CheckoutForm
                pickupOk={groups.every((g) => g.pickupOk)}
                companies={companies.map((c) => ({ id: c.id, name: c.name }))}
              />
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
