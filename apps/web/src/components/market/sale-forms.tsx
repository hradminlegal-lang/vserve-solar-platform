'use client';

import { Input } from '@vserve/ui';
import { useState } from 'react';
import {
  openDisputeAction,
  resolveDisputeAction,
  shipOrderAction,
} from '@/lib/market/sale-actions';
import type { SaleItem, SaleKind } from '@/lib/market/sales';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

/** Seller: courier details and one serial number per panel, inverter or battery. */
export function ShipForm({
  id,
  back,
  items,
  pickup,
}: {
  id: string;
  back: string;
  items: SaleItem[];
  pickup: boolean;
}) {
  return (
    <ActionForm action={shipOrderAction} hidden={{ id, back }} label="Ship this order">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="tracking"
            label={
              pickup
                ? 'Pickup details for the buyer (optional)'
                : 'Courier and tracking number (optional)'
            }
            maxLength={300}
            defaultValue={v.tracking}
          />
          {items
            .filter((i) => i.needsSerials)
            .map((i) => (
              <TextArea
                key={i.id}
                name={`serials:${i.id}`}
                label={`Serial numbers: ${i.name} (${i.qty}, one per line)`}
                required
                defaultValue={v[`serials:${i.id}`]}
              />
            ))}
          <SubmitButton>{pickup ? 'Ready for pickup' : 'Mark as shipped'}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

// The host refuses requests over 4.5 MB, so the photos are checked before sending.
const MAX_TOTAL = 4 * 1024 * 1024;

/** Either side: what is wrong, with photos. VServe holds the payment and decides. */
export function DisputeForm({ kind, id, back }: { kind: SaleKind; id: string; back: string }) {
  const [tooBig, setTooBig] = useState(false);
  return (
    <ActionForm
      action={openDisputeAction}
      hidden={{ kind, id, back }}
      label="Report a problem"
      className="flex flex-col gap-3 pt-2"
    >
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <TextArea
            name="reason"
            label="What is wrong?"
            required
            minLength={10}
            maxLength={2000}
            defaultValue={v.reason}
          />
          <Input
            type="file"
            name="photos"
            label="Photos (optional, up to 5, 4 MB in total)"
            accept="image/jpeg,image/png,image/webp"
            multiple
            error={tooBig ? 'These photos are over 4 MB in total. Choose fewer.' : undefined}
            onChange={(e) =>
              setTooBig(
                [...(e.target.files ?? [])].reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL,
              )
            }
          />
          {tooBig ? null : <SubmitButton variant="secondary">Send to VServe</SubmitButton>}
        </div>
      )}
    </ActionForm>
  );
}

/** VServe staff: the refund (0 to the full amount) and the reason. */
export function ResolveForm({ id, label, total }: { id: string; label: string; total: string }) {
  return (
    <ActionForm action={resolveDisputeAction} hidden={{ id }} label={`Decide ${label}`}>
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="refund"
            label={`Refund to the buyer (₱, 0 to ${total})`}
            inputMode="decimal"
            required
            defaultValue={v.refund}
          />
          <TextArea
            name="note"
            label="What you decided and why (both sides see this)"
            required
            minLength={10}
            maxLength={2000}
            defaultValue={v.note}
          />
          <SubmitButton>Save decision</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
