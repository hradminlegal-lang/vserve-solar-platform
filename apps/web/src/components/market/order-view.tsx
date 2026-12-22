import { Card, Chip, formatCentavos, KeyValue } from '@vserve/ui';
import { CATEGORIES, type Category } from '@/lib/catalog/specs';
import { ORDER_STATUS, type Order } from '@/lib/market/orders';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/** An order's items, totals and delivery details, for the buyer or the seller. */
export function OrderView({ o, as }: { o: Order; as: 'buyer' | 'seller' }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">Order {o.number}</h1>
        <Chip
          tone={
            o.status === 'disputed'
              ? 'bad'
              : o.status === 'released' || o.status === 'delivered'
                ? 'good'
                : 'sun'
          }
        >
          {ORDER_STATUS[o.status]}
        </Chip>
      </div>
      <Card as="section" aria-label="Items" className="flex flex-col gap-2">
        <table className="w-full text-sm">
          <caption className="sr-only">Items in this order</caption>
          <thead>
            <tr className="text-left text-muted">
              <th scope="col" className="py-1 font-normal">
                Item
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Qty
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((i) => (
              <tr key={`${i.brand}-${i.model}`} className="border-t border-line">
                <td className="py-2">
                  {i.brand} {i.model}
                  <span className="block text-xs text-muted">
                    {CATEGORIES[i.category as Category] ?? i.category} ·{' '}
                    {formatCentavos(i.unitPriceCentavos)} each
                  </span>
                </td>
                <td className="py-2 text-right">{i.qty}</td>
                <td className="py-2 text-right">{formatCentavos(i.lineCentavos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <KeyValue
          items={[
            { label: 'Items', value: formatCentavos(o.itemsCentavos) },
            {
              label: o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery',
              value: o.deliveryFeeCentavos ? formatCentavos(o.deliveryFeeCentavos) : 'Free',
            },
            { label: 'Total', value: formatCentavos(o.totalCentavos) },
          ]}
        />
      </Card>
      <Card as="section" aria-label="Details" className="flex flex-col gap-2">
        <KeyValue
          items={[
            as === 'buyer'
              ? { label: 'Seller', value: o.sellerName }
              : {
                  label: 'Buyer',
                  value: `${o.buyerName ?? 'Customer'}${o.buyerCompany ? `, ${o.buyerCompany}` : ''}`,
                },
            {
              label: o.fulfilment === 'pickup' ? 'Pickup' : 'Deliver to',
              value:
                o.fulfilment === 'pickup'
                  ? 'The buyer picks up from the seller'
                  : (o.deliveryAddress ?? '—'),
            },
            { label: 'Mobile', value: o.contactPhone },
            ...(o.buyerNote ? [{ label: 'Note', value: o.buyerNote }] : []),
            { label: 'Ordered', value: when(o.createdAt) },
            { label: 'Paid', value: o.paidAt ? when(o.paidAt) : 'Not yet' },
          ]}
        />
      </Card>
    </>
  );
}
