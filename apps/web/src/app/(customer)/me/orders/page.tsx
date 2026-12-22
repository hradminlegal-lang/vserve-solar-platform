import { Card, Chip, EmptyState, ErrorState, formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { requireSignedIn } from '@/lib/companies/guard';
import { ORDER_STATUS, getOrderService } from '@/lib/market/orders';

export const metadata = { title: 'My orders', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });
const TONE = {
  pending_payment: 'sun',
  paid: 'sun',
  shipped: 'sun',
  delivered: 'good',
  released: 'good',
  expired: 'neutral',
  cancelled: 'neutral',
  refunded: 'neutral',
  disputed: 'bad',
} as const;

export default async function MyOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { account } = await requireSignedIn('/me/orders');
  const { paid } = await searchParams;
  const svc = getOrderService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const orders = (await svc.orders({})).filter((o) => o.buyerId === account.id);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">My orders</h1>
      {paid ? (
        <WarningBanner tone="good" title="Thank you">
          Your order shows as paid as soon as PayMongo confirms it to VServe.
        </WarningBanner>
      ) : null}
      {orders.length === 0 ? (
        <EmptyState title="No orders yet" body="Equipment you buy in the shop shows here." />
      ) : (
        <ul className="flex flex-col gap-2">
          {orders.map((o) => (
            <li key={o.id}>
              <Card className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/me/orders/${o.id}`}
                    className="font-bold underline underline-offset-4"
                  >
                    {o.number} from {o.sellerName}
                  </Link>
                  <Chip tone={TONE[o.status]}>{ORDER_STATUS[o.status]}</Chip>
                </div>
                <p className="text-sm text-muted">
                  {when(o.createdAt)} · {o.items.reduce((a, i) => a + i.qty, 0)} items ·{' '}
                  {formatCentavos(o.totalCentavos)}
                </p>
                {o.status === 'pending_payment' ? (
                  <Link
                    href={`/checkout/${o.chargeId}`}
                    className="inline-flex min-h-12 w-fit items-center font-bold underline underline-offset-4"
                  >
                    Pay now
                  </Link>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Link
        href="/shop"
        className="inline-flex min-h-12 w-fit items-center underline underline-offset-4"
      >
        Shop
      </Link>
    </div>
  );
}
