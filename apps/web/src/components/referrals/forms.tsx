'use client';

import { Button, Input, Select } from '@vserve/ui';
import { useState } from 'react';
import { applyAmbassadorAction, payoutDetailsAction } from '@/lib/referrals/actions';
import { DISCLOSURE, type MyReferrals } from '@/lib/referrals/types';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

/** The link with its disclosure, ready to paste. */
export function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const text = `${url}\n${DISCLOSURE}`;
  return (
    <div className="flex flex-col gap-2">
      <Input label="Your link" readOnly value={url} />
      <p className="text-sm">
        Shared with it: <em>{DISCLOSURE}</em>
      </p>
      <Button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        }}
      >
        Copy link and note
      </Button>
      <p role="status" className="text-sm">
        {copied ? 'Copied.' : ''}
      </p>
    </div>
  );
}

export function AmbassadorForm() {
  return (
    <ActionForm action={applyAmbassadorAction} label="Ambassador application">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <TextArea
            name="note"
            label="Who would you tell about solar?"
            help="For example: your community group, page or work."
            required
            minLength={10}
            maxLength={500}
            defaultValue={v.note}
          />
          <SubmitButton>Apply</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function PayoutDetailsForm({ details: d }: { details: MyReferrals['details'] }) {
  return (
    <ActionForm action={payoutDetailsAction} label="Where to send rewards">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="method"
            label="Send by"
            defaultValue={v.method ?? d?.method ?? 'gcash'}
            options={[
              { value: 'gcash', label: 'GCash' },
              { value: 'bank', label: 'Bank transfer' },
            ]}
          />
          <Input
            name="bank"
            label="Bank (for bank transfer)"
            maxLength={80}
            defaultValue={v.bank ?? d?.bankName ?? ''}
          />
          <Input
            name="name"
            label="Account name"
            required
            maxLength={120}
            defaultValue={v.name ?? d?.accountName ?? ''}
          />
          <Input
            name="number"
            label="GCash or account number"
            inputMode="numeric"
            required
            maxLength={30}
            defaultValue={v.number ?? d?.accountNumber ?? ''}
          />
          <SubmitButton variant="secondary">Save details</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
