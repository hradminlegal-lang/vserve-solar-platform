'use client';

import { Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useEffect, useRef } from 'react';
import {
  type CampaignFormState,
  createCampaignAction,
  setSpendAction,
} from '@/lib/crm/campaign-actions';
import { CHANNEL_LABELS, CHANNELS } from '@/lib/crm/campaign-types';
import { SubmitButton } from '../submit-button';

function useResetOnDone(state: CampaignFormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'done') ref.current?.reset();
  }, [state]);
  return ref;
}

export function NewCampaignForm({ slug, companyId }: { slug: string; companyId: string }) {
  const [state, action] = useActionState<CampaignFormState, FormData>(createCampaignAction, {
    status: 'idle',
  });
  const ref = useResetOnDone(state);
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" aria-label="New campaign">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="companyId" value={companyId} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <Input
        name="name"
        label="Campaign name"
        defaultValue={v.name}
        error={e.name}
        maxLength={120}
      />
      <Select
        name="channel"
        label="Where it runs"
        defaultValue={v.channel ?? 'meta'}
        error={e.channel}
        options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))}
      />
      <Input
        name="utm"
        label="UTM campaign name (optional)"
        help="Leads whose link has utm_campaign set to this join the campaign. Example: dec-bacoor-fb"
        defaultValue={v.utm}
        error={e.utm}
        autoCapitalize="none"
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          name="startsOn"
          type="date"
          label="Starts"
          defaultValue={v.startsOn}
          error={e.startsOn}
        />
        <Input name="endsOn" type="date" label="Ends" defaultValue={v.endsOn} error={e.endsOn} />
      </div>
      <SubmitButton>Add campaign</SubmitButton>
    </form>
  );
}

export function SpendForm({
  slug,
  companyId,
  campaignId,
  name,
  month,
}: {
  slug: string;
  companyId: string;
  campaignId: string;
  name: string;
  month: string;
}) {
  const [state, action] = useActionState<CampaignFormState, FormData>(setSpendAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  return (
    <form
      action={action}
      className="flex flex-wrap items-end gap-2"
      aria-label={`Spend for ${name}`}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="campaignId" value={campaignId} />
      <Input
        name="month"
        type="month"
        label="Month"
        defaultValue={state.values?.month ?? month}
        error={e.month}
      />
      <NumberInput
        name="amount"
        label="Spent"
        unit="₱"
        step="any"
        min="0"
        defaultValue={state.values?.amount}
        error={e.amount}
      />
      <SubmitButton variant="secondary">Save spend</SubmitButton>
      {state.message ? (
        <p
          role="status"
          className={
            state.status === 'done'
              ? 'w-full text-sm text-good'
              : 'w-full text-sm font-bold text-bad'
          }
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
