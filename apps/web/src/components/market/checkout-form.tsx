'use client';

import { Input, Select } from '@vserve/ui';
import { checkoutAction } from '@/lib/market/order-actions';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

/** Delivery or pickup, address, mobile number, and whether the buyer buys for a company. */
export function CheckoutForm({
  pickupOk,
  companies,
}: {
  pickupOk: boolean;
  companies: { id: string; name: string }[];
}) {
  return (
    <ActionForm action={checkoutAction} label="Checkout">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm text-muted">How do you want to get it?</legend>
            <label className="flex min-h-12 items-center gap-2">
              <input
                type="radio"
                name="fulfilment"
                value="delivery"
                defaultChecked={(v.fulfilment ?? 'delivery') === 'delivery'}
                className="h-5 w-5"
              />
              Delivery
            </label>
            {pickupOk ? (
              <label className="flex min-h-12 items-center gap-2">
                <input
                  type="radio"
                  name="fulfilment"
                  value="pickup"
                  defaultChecked={v.fulfilment === 'pickup'}
                  className="h-5 w-5"
                />
                Pickup from the seller (free)
              </label>
            ) : null}
          </fieldset>
          <TextArea
            name="address"
            label="Delivery address (street, barangay, city, province)"
            maxLength={500}
            defaultValue={v.address}
          />
          <Input
            name="phone"
            label="Mobile number"
            inputMode="tel"
            autoComplete="tel"
            required
            defaultValue={v.phone}
          />
          {companies.length ? (
            <Select
              name="company"
              label="Buying for"
              defaultValue={v.company ?? ''}
              options={[
                { value: '', label: 'Myself' },
                ...companies.map((c) => ({
                  value: c.id,
                  label: `${c.name} (quantity prices apply)`,
                })),
              ]}
            />
          ) : null}
          <TextArea
            name="note"
            label="Note to the seller (optional)"
            maxLength={500}
            defaultValue={v.note}
          />
          <SubmitButton fullWidth>Continue to payment</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
