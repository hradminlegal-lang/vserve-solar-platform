import { Card, Chip, EmptyState, ErrorState, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { requireCompany } from '@/lib/companies/guard';
import { ORDER_STATUS, getOrderService } from '@/lib/market/orders';

export const metadata = { title: 'Shop orders', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });

/** Orders buyers paid to this company in the shop. */
export default async function SellerOrdersPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/store/orders`);
  const svc = getOrderService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const orders = (await svc.orders({ sellerId: company.id })).filter(
    (o) => o.status !== 'pending_payment',
  );
  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/w/${slug}/store`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Store
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Shop orders</h1>
      {orders.length === 0 ? (
        <EmptyState title="No orders yet" body="Paid orders from the shop show here." />
      ) : (
        <ul className="flex flex-col gap-2">
          {orders.map((o) => (
            <li key={o.id}>
              <Card className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link
                    href={`/w/${slug}/store/orders/${o.id}`}
                    className="font-bold underline underline-offset-4"
                  >
                    {o.number}
                  </Link>
                  <p className="text-sm text-muted">
                    {when(o.createdAt)} · {o.buyerName ?? 'Customer'}
                    {o.buyerCompany ? `, ${o.buyerCompany}` : ''} ·{' '}
                    {formatCentavos(o.totalCentavos)} ·{' '}
                    {o.fulfilment === 'pickup' ? 'pickup' : 'delivery'}
                  </p>
                </div>
                <Chip tone={o.status === 'paid' ? 'sun' : 'neutral'}>{ORDER_STATUS[o.status]}</Chip>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
