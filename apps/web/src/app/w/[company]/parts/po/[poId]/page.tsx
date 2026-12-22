import { Card, EmptyState, Input, KeyValue, WarningBanner } from '@vserve/ui';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SalePanel } from '@/components/market/sale-panel';
import { PrintButton } from '@/components/studio/print-button';
import { SubmitButton } from '@/components/submit-button';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { deliveryAction, dispatchAction, markPaidAction } from '@/lib/parts/actions';
import { getPartsService } from '@/lib/parts/service';
import { getSaleService } from '@/lib/market/sales';
import { payPurchaseOrderAction } from '@/lib/market/order-actions';
import { PO_STATUS_TEXT } from '@/lib/parts/types';
import { dateManila, peso } from '@/lib/quotes/format';

export const metadata = { title: 'Purchase order', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/** Purchase order for the buyer and the supplier: printable, with dispatch and delivery steps. */
export default async function PoPage({
  params,
}: {
  params: Promise<{ company: string; poId: string }>;
}) {
  const { company: slug, poId } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to order parts." />;
  const { company } = await requireCompany(slug, `/w/${slug}/parts/po/${poId}`);
  const po = /^[0-9a-f-]{36}$/i.test(poId) ? await getPartsService()!.po(poId) : null;
  if (!po) notFound();
  const role = company.myRole;
  const canDispatch =
    po.role === 'supplier' && ['owner', 'admin', 'sales'].includes(role) && po.status === 'issued';
  const canReceive =
    po.role === 'buyer' &&
    ['owner', 'admin', 'engineer'].includes(role) &&
    ['issued', 'dispatched'].includes(po.status);
  const canPay =
    po.role === 'buyer' && ['owner', 'admin'].includes(role) && po.paymentStatus === 'offline';
  const pct = canPay ? await getSaleService()?.commissionPct() : null;
  const serialLines = po.lines.filter((l) => l.needsSerials);

  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-4 print:max-w-none print:text-sm">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link
          href={po.role === 'buyer' ? `/w/${slug}/parts/${po.rfqId}` : `/w/${slug}/supplier`}
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
        >
          ← {po.role === 'buyer' ? 'Request' : 'Supplier inbox'}
        </Link>
        <PrintButton />
      </div>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-extrabold">Purchase order {po.number}</h1>
        <p>
          From <strong>{po.buyerName}</strong> to <strong>{po.supplierName}</strong> ·{' '}
          {when(po.createdAt)}
        </p>
        <p>For: {po.rfqTitle}</p>
        <p role="status" className="font-bold print:hidden">
          {PO_STATUS_TEXT[po.status]}
          {po.paymentStatus === 'paid'
            ? po.paymentNote === 'Paid online through VServe'
              ? ' · paid online through VServe'
              : ' · paid'
            : ' · payment arranged directly (offline)'}
        </p>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full text-sm [overflow-wrap:anywhere]">
          <caption className="sr-only">Ordered lines</caption>
          <thead>
            <tr className="border-b border-line text-left">
              <th scope="col" className="py-2">
                Item
              </th>
              <th scope="col" className="py-2 text-right">
                Qty
              </th>
              <th scope="col" className="py-2 text-right">
                Unit price
              </th>
              <th scope="col" className="py-2 text-right">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id} className="border-b border-line align-top">
                <td className="py-2">
                  {l.item}
                  {l.alternative ? (
                    <span className="block text-muted">Supplied as: {l.alternative}</span>
                  ) : null}
                  {l.serials.length ? (
                    <span className="block text-xs text-muted">
                      Serials: {l.serials.join(', ')}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {l.qty} {l.unit}
                </td>
                <td className="py-2 text-right tabular-nums">{peso(l.unitPriceCentavos, true)}</td>
                <td className="py-2 text-right tabular-nums">{peso(l.lineTotalCentavos, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Card>
        <KeyValue
          items={[
            { label: 'Items', value: peso(po.itemsCentavos, true) },
            { label: 'Delivery', value: peso(po.deliveryFeeCentavos, true) },
            { label: 'Total', value: peso(po.totalCentavos, true) },
            { label: 'Deliver to', value: po.deliveryAddress },
            { label: 'Delivery date', value: dateManila(po.deliveryDate) },
          ]}
        />
      </Card>
      {po.supplierNotes ? <p className="text-sm">Supplier notes: {po.supplierNotes}</p> : null}
      {po.tracking || po.dispatchedAt ? (
        <p className="text-sm">
          Dispatched {po.dispatchedAt ? when(po.dispatchedAt) : ''}
          {po.tracking ? ` · tracking: ${po.tracking}` : ''}
        </p>
      ) : null}
      {po.deliveredAt ? (
        <WarningBanner
          tone="good"
          title={`Delivered ${when(po.deliveredAt)}, received by ${po.receivedBy}`}
        >
          {po.podPhotoUrl ? (
            <Image
              src={po.podPhotoUrl}
              alt="Photo of the delivery"
              width={320}
              height={240}
              unoptimized
              className="mt-2 rounded-lg"
            />
          ) : null}
        </WarningBanner>
      ) : null}
      {po.paymentNote ? <p className="text-sm">Payment reference: {po.paymentNote}</p> : null}

      <SalePanel
        kind="po"
        id={po.id}
        back={`/w/${slug}/parts/po/${po.id}`}
        title="Payment held by VServe"
        dispatched={po.status === 'dispatched'}
      />

      {canDispatch ? (
        <Card className="flex flex-col gap-2 print:hidden">
          <h2 className="font-bold">Dispatch</h2>
          <ActionForm
            action={dispatchAction}
            hidden={{ company: slug, poId: po.id }}
            label="Dispatch"
          >
            <Input name="tracking" label="Courier and tracking number (optional)" />
            <SubmitButton>Mark as dispatched</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}

      {canReceive ? (
        <Card className="flex flex-col gap-2 print:hidden">
          <h2 className="font-bold">Confirm delivery</h2>
          <ActionForm
            action={deliveryAction}
            hidden={{ company: slug, poId: po.id }}
            label="Confirm delivery"
          >
            <Input name="receivedBy" label="Received by" autoComplete="name" required />
            <Input
              name="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              label="Photo of the delivery"
              required
            />
            {serialLines.map((l) => (
              <TextArea
                key={l.id}
                name={`serials:${l.id}`}
                label={`Serial numbers: ${l.item} (${l.qty}, one per line)`}
                help="Scan or type each unit's serial. They are saved to the project for warranty claims."
                rows={4}
                required
              />
            ))}
            <SubmitButton>Confirm delivery</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}

      {canPay ? (
        <Card className="flex flex-col gap-2 print:hidden">
          <h2 className="font-bold">Payment</h2>
          <p className="text-sm">
            Pay online through VServe. VServe holds the payment and pays the supplier when you
            confirm delivery{pct ? `, less a ${pct}% commission on the items` : ''}.
          </p>
          <ActionForm
            action={payPurchaseOrderAction}
            hidden={{ poId: po.id, back: `/w/${slug}/parts/po/${po.id}` }}
            label="Pay online"
          >
            <SubmitButton>Pay {peso(po.totalCentavos, true)} online</SubmitButton>
          </ActionForm>
          <p className="text-sm text-muted">
            Or pay the supplier by bank transfer or your agreed terms, then record it here.
          </p>
          <ActionForm
            action={markPaidAction}
            hidden={{ company: slug, poId: po.id }}
            label="Record payment"
          >
            <Input name="note" label="Payment reference (bank, date, reference number)" required />
            <SubmitButton variant="secondary">Record payment</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}
    </article>
  );
}
