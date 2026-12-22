'use client';

import { Checkbox, Input, Select } from '@vserve/ui';
import { saveListingAction } from '@/lib/market/actions';
import type { MyListing } from '@/lib/market/types';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

const pesos = (c: number) => (c / 100).toLocaleString('en-PH', { maximumFractionDigits: 2 });

/** A company's listing: price, quantity prices, stock, lead time, warranty, returns policy. */
export function ListingForm({
  slug,
  listing,
  products,
}: {
  slug: string;
  listing: MyListing | null;
  products: { id: string; label: string }[];
}) {
  const l = listing;
  return (
    <ActionForm
      action={saveListingAction}
      hidden={{ slug, id: l?.id ?? '', ...(l ? { productId: l.productId } : {}) }}
      label={l ? `Edit ${l.brand} ${l.model}` : 'New listing'}
    >
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          {l ? null : (
            <Select
              name="productId"
              label="Product"
              defaultValue={v.productId ?? ''}
              options={[
                { value: '', label: 'Choose' },
                ...products.map((p) => ({ value: p.id, label: p.label })),
              ]}
            />
          )}
          <Input
            name="price"
            label="Price per item (₱, VAT included)"
            inputMode="decimal"
            required
            defaultValue={v.price ?? (l ? pesos(l.priceCentavos) : '')}
          />
          <TextArea
            name="tiers"
            label="Quantity prices for business buyers, one per line (for example “10: 9,500”), optional"
            maxLength={300}
            defaultValue={
              v.tiers ?? l?.tiers.map((t) => `${t.minQty}: ${pesos(t.priceCentavos)}`).join('\n')
            }
          />
          <Input
            name="stock"
            label="Items in stock"
            inputMode="numeric"
            defaultValue={v.stock ?? String(l?.stock ?? 0)}
          />
          <Input
            name="leadTime"
            label="Days to ship"
            inputMode="numeric"
            required
            defaultValue={v.leadTime ?? (l ? String(l.leadTimeDays) : '')}
          />
          <Input
            name="warranty"
            label="Your warranty in years (optional)"
            inputMode="decimal"
            defaultValue={
              v.warranty ?? (l?.warrantyYears !== null && l ? String(l.warrantyYears) : '')
            }
          />
          <Input
            name="shipsFrom"
            label="Ships from (city)"
            required
            maxLength={120}
            defaultValue={v.shipsFrom ?? l?.shipsFrom}
          />
          <Input
            name="deliveryFee"
            label="Delivery fee per order (₱, 0 if free)"
            inputMode="decimal"
            defaultValue={v.deliveryFee ?? (l ? pesos(l.deliveryFeeCentavos) : '0')}
          />
          <Checkbox
            name="pickup"
            label="Buyers can pick up for free"
            defaultChecked={v.pickup ? v.pickup === 'on' : (l?.pickupOk ?? false)}
          />
          <TextArea
            name="returnsPolicy"
            label="Returns policy (shown to buyers)"
            maxLength={2000}
            defaultValue={v.returnsPolicy ?? l?.returnsPolicy}
          />
          <Checkbox
            name="active"
            label="Show in the shop"
            defaultChecked={v.active ? v.active === 'on' : (l?.active ?? true)}
          />
          <SubmitButton fullWidth>{l ? 'Save listing' : 'List it'}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
