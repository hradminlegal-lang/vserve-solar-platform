import { Card, ErrorState, formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { devPayChargeAction, payChargeAction } from '@/lib/market/order-actions';
import { getOrderService } from '@/lib/market/orders';

export const metadata = { title: 'Pay', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/** One payment for a cart, a parts purchase order or a project milestone. Paid only by the webhook. */
export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ chargeId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { chargeId } = await params;
  const { back: rawBack } = await searchParams;
  const back = rawBack && /^\/[a-z0-9/_-]{1,200}$/i.test(rawBack) ? rawBack : '/me/orders';
  await requireSignedIn(`/checkout/${chargeId}`);
  const svc = getOrderService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  if (!/^[0-9a-f-]{36}$/i.test(chargeId)) notFound();
  const c = await svc.charge(chargeId);
  if (!c) notFound();
  const orders = c.kind === 'order' ? await svc.orders({ chargeId }) : [];
  const open = c.status === 'pending';

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">
        Pay {formatCentavos(c.amountCentavos, true)}
      </h1>
      <p className="text-muted">{c.description}</p>
      {c.status === 'paid' ? (
        <WarningBanner tone="good" title="Paid">
          VServe holds the payment and pays the seller after delivery.
        </WarningBanner>
      ) : c.status === 'expired' ? (
        <WarningBanner tone="bad" title="Not paid in time">
          The items went back on sale. Start again from the shop.
        </WarningBanner>
      ) : null}
      {orders.map((o) => (
        <Card
          key={o.id}
          as="section"
          aria-label={`Order ${o.number}`}
          className="flex flex-col gap-1"
        >
          <h2 className="font-bold">
            {o.number} from {o.sellerName}
          </h2>
          <ul className="text-sm">
            {o.items.map((i) => (
              <li key={`${i.brand}-${i.model}`}>
                {i.qty} × {i.brand} {i.model} at {formatCentavos(i.unitPriceCentavos)}
              </li>
            ))}
          </ul>
          <p className="text-sm">
            Items {formatCentavos(o.itemsCentavos)} ·{' '}
            {o.fulfilment === 'pickup'
              ? 'pickup'
              : `delivery ${o.deliveryFeeCentavos ? formatCentavos(o.deliveryFeeCentavos) : 'free'}`}{' '}
            · <span className="font-bold">{formatCentavos(o.totalCentavos)}</span>
          </p>
        </Card>
      ))}
      {open ? (
        <Card className="flex flex-col gap-3">
          <p className="text-sm">
            Pay by QR Ph, GCash, Maya or card on PayMongo’s page by {when(c.expiresAt)}. Until then
            the items are held for you.
          </p>
          <ActionForm action={payChargeAction} hidden={{ chargeId: c.id, back }} label="Pay online">
            <SubmitButton fullWidth>Pay {formatCentavos(c.amountCentavos, true)}</SubmitButton>
          </ActionForm>
          {svc.devPay ? (
            <ActionForm
              action={devPayChargeAction}
              hidden={{ chargeId: c.id, back }}
              label="Pay in test mode"
            >
              <SubmitButton variant="secondary">Pay (test)</SubmitButton>
            </ActionForm>
          ) : null}
          <p className="text-xs text-muted">
            The payment counts only when PayMongo confirms it to VServe, not when you come back to
            this page.
          </p>
        </Card>
      ) : null}
      <Link
        href={back}
        className="inline-flex min-h-12 w-fit items-center underline underline-offset-4"
      >
        {back === '/me/orders' ? 'My orders' : 'Back'}
      </Link>
    </div>
  );
}
