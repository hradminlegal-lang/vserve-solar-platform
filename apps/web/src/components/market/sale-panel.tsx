import { Card, formatCentavos, Input, WarningBanner } from '@vserve/ui';
import { cancelOrderAction, confirmSaleAction, markDoneAction } from '@/lib/market/sale-actions';
import { getSaleService, type SaleKind } from '@/lib/market/sales';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';
import { DisputeForm, ShipForm } from './sale-forms';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'long' });
const WORDS = {
  order: { seller: 'seller', done: 'I delivered it', confirm: 'I have it, and it is right' },
  po: { seller: 'supplier', done: 'I delivered it', confirm: '' },
  milestone: { seller: 'installer', done: 'This stage is done', confirm: 'Yes, it is done' },
} as const;

/** What happens after payment, for either side: ship, deliver, confirm, cancel or report a problem. */
export async function SalePanel({
  kind,
  id,
  back,
  title,
  pickup = false,
  dispatched = false,
}: {
  kind: SaleKind;
  id: string;
  back: string;
  title: string;
  pickup?: boolean;
  /** Purchase orders: the supplier has dispatched it. */
  dispatched?: boolean;
}) {
  const s = await getSaleService()?.status(kind, id);
  if (!s || (s.state === 'none' && !s.refund)) return null;
  const w = WORDS[kind];
  const held = s.state === 'held';
  const hidden = { kind, id, back };
  const photos = s.dispute ? await getSaleService()!.photoUrls(s.dispute.photos) : [];
  const toShip = kind === 'order' && held && !s.shippedAt;
  const canMarkDone =
    held &&
    s.side === 'seller' &&
    !s.doneAt &&
    (kind === 'milestone' || (kind === 'po' ? dispatched : Boolean(s.shippedAt)));
  const canConfirm = held && s.side === 'buyer' && kind !== 'po' && !toShip;

  return (
    <Card as="section" aria-label={title} className="flex flex-col gap-3 print:hidden">
      <h2 className="font-bold">{title}</h2>

      {s.shippedAt ? (
        <p className="text-sm">
          {pickup ? 'Ready for pickup since' : 'Shipped'} {day(s.shippedAt)}
          {s.tracking ? ` · ${s.tracking}` : ''}
        </p>
      ) : null}
      {s.items
        ?.filter((i) => i.serials.length)
        .map((i) => (
          <p key={i.id} className="text-sm [overflow-wrap:anywhere]">
            {i.name} serials: {i.serials.join(', ')}
          </p>
        ))}

      {held && s.releaseAt ? (
        <WarningBanner
          tone="warn"
          title={
            s.side === 'buyer'
              ? `Confirm, or report a problem before ${day(s.releaseAt)}`
              : `Waiting for the ${kind === 'milestone' ? 'customer' : 'buyer'}`
          }
        >
          VServe pays the {w.seller} on {day(s.releaseAt)} if no problem is reported.
        </WarningBanner>
      ) : held ? (
        <p className="text-sm">VServe is holding this payment.</p>
      ) : null}
      {s.state === 'disputed' && s.dispute ? (
        <WarningBanner tone="warn" title={`VServe decides by ${day(s.dispute.dueAt)}`}>
          The {s.dispute.openedRole === 'seller' ? w.seller : 'buyer'} reported a problem. VServe
          holds the payment until then.
        </WarningBanner>
      ) : null}
      {s.dispute ? (
        <div className="flex flex-col gap-1 text-sm">
          <p className="whitespace-pre-line">Problem reported: {s.dispute.reason}</p>
          {photos.map((url, n) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Photo {n + 1}
            </a>
          ))}
          {s.dispute.resolution ? (
            <p className="whitespace-pre-line">
              <strong>VServe decided:</strong> {s.dispute.resolution}
            </p>
          ) : null}
        </div>
      ) : null}
      {s.refund ? (
        <p className="text-sm font-bold">
          Refund to the buyer: {formatCentavos(s.refund.amountCentavos)}{' '}
          {s.refund.done ? '(sent)' : '(on its way)'}
        </p>
      ) : null}
      {s.payout ? (
        <p className="text-sm">
          <strong>
            {s.payout.status === 'paid' ? 'Paid out' : 'VServe will send'}:{' '}
            {formatCentavos(s.payout.amountCentavos, true)}
          </strong>
          {s.payout.commissionCentavos
            ? ` (${formatCentavos(s.payout.grossCentavos, true)} less ${formatCentavos(s.payout.commissionCentavos, true)} commission)`
            : ''}
          {s.payout.referralCentavos
            ? ` (${formatCentavos(s.payout.grossCentavos, true)} less the ${formatCentavos(s.payout.referralCentavos, true)} referral reward)`
            : ''}
          {s.payout.reference ? ` · reference ${s.payout.reference}` : ''}
        </p>
      ) : s.state === 'released' ? (
        <p className="text-sm">Complete.</p>
      ) : null}

      {toShip && s.side === 'seller' ? (
        <ShipForm id={id} back={back} items={s.items ?? []} pickup={pickup} />
      ) : null}
      {canMarkDone ? (
        <ActionForm action={markDoneAction} hidden={hidden} label={w.done}>
          <SubmitButton>{w.done}</SubmitButton>
        </ActionForm>
      ) : null}
      {canConfirm ? (
        <ActionForm action={confirmSaleAction} hidden={hidden} label={w.confirm}>
          <p className="text-sm text-muted">Confirming pays the {w.seller}. You cannot undo it.</p>
          <SubmitButton>{w.confirm}</SubmitButton>
        </ActionForm>
      ) : null}
      {toShip && s.side ? (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center underline underline-offset-4">
            Cancel this order
          </summary>
          <ActionForm action={cancelOrderAction} hidden={hidden} label="Cancel this order">
            <Input name="reason" label="Reason" required minLength={3} maxLength={250} />
            <SubmitButton variant="secondary">Cancel and refund in full</SubmitButton>
          </ActionForm>
        </details>
      ) : null}
      {held && s.side && !toShip ? (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center underline underline-offset-4">
            Report a problem
          </summary>
          <DisputeForm kind={kind} id={id} back={back} />
        </details>
      ) : null}
    </Card>
  );
}
