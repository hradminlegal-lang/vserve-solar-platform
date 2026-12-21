'use client';

import { Checkbox, Input, Select } from '@vserve/ui';
import { submitApplicationAction } from '@/lib/financing/actions';
import { BORROWER_TYPES, INCOME_RANGES } from '@/lib/financing/types';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

/** Pre-qualification form and documents checklist for one lender product. */
export function ApplyForm({
  productId,
  lender,
  productName,
  terms,
  defaultTerm,
  price,
  proposal,
  option,
  membershipRequired,
  documents,
}: {
  productId: string;
  lender: string;
  productName: string;
  terms: number[];
  defaultTerm: number;
  price: number;
  proposal: string | null;
  option: number | null;
  membershipRequired: string | null;
  documents: string[];
}) {
  return (
    <ActionForm
      action={submitApplicationAction}
      label={`Apply for ${lender} ${productName}`}
      hidden={{
        productId,
        price: String(price),
        ...(proposal ? { proposal, option: String(option ?? '') } : {}),
      }}
    >
      {(v) => (
        // Remount after a failed send so selects show what was chosen (React resets the form).
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="term"
            label="Loan term"
            defaultValue={v.term ?? String(defaultTerm)}
            options={terms.map((t) => ({ value: String(t), label: `${t} years` }))}
          />
          <Select
            name="employment"
            label="Your work"
            defaultValue={v.employment ?? ''}
            options={[
              { value: '', label: 'Choose' },
              ...Object.entries(BORROWER_TYPES).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Select
            name="incomeRange"
            label="Household income range"
            defaultValue={v.incomeRange ?? ''}
            options={[
              { value: '', label: 'Choose' },
              ...Object.entries(INCOME_RANGES).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Input
            name="income"
            label="Monthly income before tax, in pesos (optional)"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={v.income}
          />
          <Input
            name="debts"
            label="Loan payments you already make each month, in pesos (optional)"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={v.debts}
          />
          {membershipRequired ? (
            <Input
              name="membership"
              label={`Membership number (${membershipRequired})`}
              autoComplete="off"
              maxLength={200}
              defaultValue={v.membership}
            />
          ) : null}
          {documents.length ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="text-sm text-muted">
                Documents the lender asks for. Tick the ones you have ready.
              </legend>
              {documents.map((d) => (
                <Checkbox
                  key={d}
                  name="documents"
                  value={d}
                  label={d}
                  defaultChecked={(v.documents ?? '').split('\n').includes(d)}
                />
              ))}
            </fieldset>
          ) : null}
          <div className="rounded-[10px] border border-line bg-sunken p-3 text-sm">
            <Checkbox
              name="consent"
              label={`I agree that VServe sends ${lender} my name, mobile number, email, address, the system price, this loan choice, my work, income range, income, debts${membershipRequired ? ', membership number' : ''} and the documents list, for this application only.`}
            />
            <p className="mt-2 text-xs text-muted">
              VServe does not lend and does not promise approval. The lender makes the decision.
              Your income, debts and membership number are stored encrypted and deleted 6 months
              after the application closes.
            </p>
          </div>
          <SubmitButton fullWidth>Send my application</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
