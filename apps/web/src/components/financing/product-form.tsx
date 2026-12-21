'use client';

import { Checkbox, Input, Select } from '@vserve/ui';
import { saveProductAction } from '@/lib/financing/actions';
import { BORROWER_TYPES, type LenderProduct, PRODUCT_TYPES } from '@/lib/financing/types';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

/** VServe admin: one lender product, copied from the lender's published terms. */
export function ProductForm({ product, today }: { product: LenderProduct | null; today: string }) {
  const p = product;
  return (
    <ActionForm action={saveProductAction} hidden={{ id: p?.id ?? '' }} label="Lender product">
      {(v) => (
        // Remount after a failed send so selects show what was chosen (React resets the form).
        <div key={JSON.stringify(v)} className="contents">
          <Input name="lender" label="Lender" required defaultValue={v.lender ?? p?.lender} />
          <Input
            name="productName"
            label="Product name"
            required
            defaultValue={v.productName ?? p?.productName}
          />
          <Select
            name="productType"
            label="Type of loan"
            defaultValue={v.productType ?? p?.productType ?? ''}
            options={[
              { value: '', label: 'Choose' },
              ...Object.entries(PRODUCT_TYPES).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Input
            name="rate"
            label="Yearly interest rate (%)"
            inputMode="decimal"
            required
            defaultValue={v.rate ?? (p ? String(p.annualRatePct) : '')}
          />
          <Select
            name="rateType"
            label="Rate type"
            defaultValue={v.rateType ?? p?.rateType ?? 'fixed'}
            options={[
              { value: 'fixed', label: 'Fixed' },
              { value: 'variable', label: 'Variable' },
            ]}
          />
          <Input
            name="fixedYears"
            label="Years the rate is fixed (blank if the whole term)"
            inputMode="numeric"
            defaultValue={v.fixedYears ?? (p?.fixedYears ? String(p.fixedYears) : '')}
          />
          <Input
            name="terms"
            label="Terms offered, in years (for example 3, 5, 10)"
            required
            defaultValue={v.terms ?? p?.termYears.join(', ')}
          />
          <Input
            name="minLoan"
            label="Minimum loan (₱)"
            inputMode="decimal"
            defaultValue={v.minLoan ?? (p ? String(p.minLoanCentavos / 100) : '0')}
          />
          <Input
            name="maxLoan"
            label="Maximum loan (₱)"
            inputMode="decimal"
            required
            defaultValue={v.maxLoan ?? (p ? String(p.maxLoanCentavos / 100) : '')}
          />
          <Input
            name="minDown"
            label="Minimum down payment (%)"
            inputMode="decimal"
            defaultValue={v.minDown ?? (p ? String(p.minDownPct) : '0')}
          />
          <Input
            name="fees"
            label="Fees (% of the loan)"
            inputMode="decimal"
            defaultValue={v.fees ?? (p ? String(p.feesPct) : '0')}
          />
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm text-muted">
              Who can borrow (none ticked means anyone)
            </legend>
            {Object.entries(BORROWER_TYPES).map(([value, label]) => (
              <Checkbox
                key={value}
                name="borrowerTypes"
                value={value}
                label={label}
                defaultChecked={p?.borrowerTypes.includes(value as never)}
              />
            ))}
          </fieldset>
          <TextArea
            name="documents"
            label="Documents the lender asks for (one per line)"
            maxLength={2000}
            defaultValue={v.documents ?? p?.requiredDocuments.join('\n')}
          />
          <Input
            name="membership"
            label="Membership needed (for example Pag-IBIG member)"
            defaultValue={v.membership ?? p?.membershipRequired ?? ''}
          />
          <Input
            name="sourceUrl"
            label="Source: link to the lender’s published terms"
            type="url"
            required
            defaultValue={v.sourceUrl ?? p?.sourceUrl}
          />
          <Input
            name="checkedOn"
            label="Date you checked the terms"
            type="date"
            max={today}
            required
            defaultValue={v.checkedOn ?? p?.checkedOn ?? today}
          />
          <Input
            name="referralFee"
            label="Referral fee VServe gets from this lender (blank if none; shown to customers)"
            maxLength={300}
            defaultValue={v.referralFee ?? p?.referralFeeNote ?? ''}
          />
          <Input
            name="lenderContact"
            label="How to send applications (email or branch; staff only)"
            maxLength={300}
            defaultValue={v.lenderContact ?? p?.lenderContact ?? ''}
          />
          <TextArea
            name="adminNote"
            label="Staff note (not shown to customers)"
            maxLength={1000}
            defaultValue={v.adminNote ?? p?.adminNote ?? ''}
          />
          <Checkbox
            name="active"
            label="Show to customers"
            defaultChecked={v.active ? v.active === 'on' : (p?.active ?? true)}
          />
          <SubmitButton fullWidth>Save product</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
