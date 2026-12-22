import { ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OrderView } from '@/components/market/order-view';
import { SalePanel } from '@/components/market/sale-panel';
import { requireCompany } from '@/lib/companies/guard';
import { getOrderService } from '@/lib/market/orders';

export const metadata = { title: 'Order', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function SellerOrderPage({
  params,
}: {
  params: Promise<{ company: string; id: string }>;
}) {
  const { company: slug, id } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/store/orders/${id}`);
  const svc = getOrderService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [o] = await svc.orders({ orderId: id, sellerId: company.id });
  if (!o) notFound();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/store/orders`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Shop orders
      </Link>
      <OrderView o={o} as="seller" />
      <SalePanel
        kind="order"
        id={o.id}
        back={`/w/${slug}/store/orders/${o.id}`}
        title="Delivery and payment"
        pickup={o.fulfilment === 'pickup'}
      />
    </div>
  );
}
