'use client';

import { Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { createLeadAction, type LeadFormState } from '@/lib/crm/actions';
import { SOURCE_LABELS, SOURCES } from '@/lib/crm/stages';
import { SubmitButton } from '../submit-button';

export function NewLeadForm({
  companyId,
  slug,
  team,
  campaigns = [],
}: {
  companyId: string;
  slug: string;
  team: { id: string; name: string }[];
  campaigns?: { id: string; name: string }[];
}) {
  const [state, action] = useActionState<LeadFormState, FormData>(createLeadAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="slug" value={slug} />
      {state.message ? <WarningBanner tone="bad" title={state.message} /> : null}
      <Input
        name="fullName"
        label="Customer name"
        autoComplete="off"
        defaultValue={v.fullName}
        error={e.fullName}
      />
      <Input
        name="phone"
        type="tel"
        label="Mobile number"
        inputMode="tel"
        defaultValue={v.phone}
        error={e.phone}
      />
      <Input
        name="email"
        type="email"
        label="Email (optional)"
        defaultValue={v.email}
        error={e.email}
      />
      <Input name="city" label="City or municipality" defaultValue={v.city} />
      <Select
        name="source"
        label="Where the lead came from"
        defaultValue={v.source || 'walk_in'}
        error={e.source}
        options={SOURCES.filter((s) => ['manual', 'walk_in', 'referral'].includes(s)).map((s) => ({
          value: s,
          label: SOURCE_LABELS[s],
        }))}
      />
      <NumberInput
        name="bill"
        label="Monthly electric bill (optional)"
        unit="₱"
        step="any"
        defaultValue={v.bill}
        error={e.bill}
      />
      <Select
        name="assignedTo"
        label="Assign to"
        defaultValue={v.assignedTo ?? ''}
        options={[
          { value: '', label: 'Not assigned' },
          ...team.map((m) => ({ value: m.id, label: m.name })),
        ]}
      />
      {campaigns.length ? (
        <Select
          name="campaignId"
          label="Campaign (optional)"
          defaultValue={v.campaignId ?? ''}
          options={[
            { value: '', label: 'None' },
            ...campaigns.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
      ) : null}
      <SubmitButton fullWidth>Add lead</SubmitButton>
    </form>
  );
}
