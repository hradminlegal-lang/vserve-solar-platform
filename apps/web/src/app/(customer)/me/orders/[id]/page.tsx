import { Card, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OrderReviewForm } from '@/components/board/forms';
import { OrderView } from '@/components/market/order-view';
import { SalePanel } from '@/components/market/sale-panel';
import { Stars } from '@/components/services/tech-reviews';
import { getBoardService } from '@/lib/board/service';
import { requireSignedIn } from '@/lib/companies/guard';
import { getOrderService } from '@/lib/market/orders';
import { REVIEW_STATUS_TEXT } from '@/lib/reviews';

export const metadata = { title: 'Order', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function MyOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { account } = await requireSignedIn(`/me/orders/${id}`);
  const svc = getOrderService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [o] = await svc.orders({ orderId: id });
  if (!o || o.buyerId !== account.id) notFound();
  const v = await getBoardService()?.orderReview(o.id);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/me/orders"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← My orders
      </Link>
      <OrderView o={o} as="buyer" />
      <SalePanel
        kind="order"
        id={o.id}
        back={`/me/orders/${o.id}`}
        title="Delivery and payment"
        pickup={o.fulfilment === 'pickup'}
      />
      {v?.review ? (
        <Card className="flex flex-col gap-1">
          <h2 className="font-bold">Your review of {o.sellerName}</h2>
          <p>
            <Stars n={v.review.rating} /> · {REVIEW_STATUS_TEXT[v.review.status]}
          </p>
          <p className="whitespace-pre-line">{v.review.body}</p>
          {v.review.reply ? (
            <p className="rounded-lg bg-bg p-2 text-sm">
              Reply from {o.sellerName}: {v.review.reply}
            </p>
          ) : null}
        </Card>
      ) : v?.canReview ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">How was {o.sellerName}?</h2>
          <p className="text-sm text-muted">
            Your review is public, with your first name and one letter. You cannot change it later.
            Leave out phone numbers and links.
          </p>
          <OrderReviewForm order={o.id} seller={o.sellerName} />
        </Card>
      ) : null}
      {o.status === 'pending_payment' ? (
        <Link
          href={`/checkout/${o.chargeId}`}
          className="inline-flex min-h-12 w-fit items-center font-bold underline underline-offset-4"
        >
          Pay now
        </Link>
      ) : null}
    </div>
  );
}
