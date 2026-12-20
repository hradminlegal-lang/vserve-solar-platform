'use client';

import { Input, Select, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { addLicenceAction, type FormState } from '@/lib/companies/actions';
import { LICENCE_TYPES } from '@/lib/companies/rules';
import { SubmitButton } from '../submit-button';

export function LicenceForm({
  companyId,
  slug,
  members,
}: {
  companyId: string;
  slug: string;
  members: { memberId: string; label: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(addLicenceAction, { status: 'idle' });
  const e = state.errors ?? {};
  const v = state.status === 'error' ? (state.values ?? {}) : {};
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      key={state.status === 'ok' ? state.message : 'f'}
    >
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="slug" value={slug} />
      {state.message ? (
        <WarningBanner tone={state.status === 'ok' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <Input
        name="fullName"
        label="Name on the licence"
        defaultValue={v.fullName}
        error={e.fullName}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          name="licenceType"
          label="Licence"
          defaultValue={v.licenceType || 'PRC REE'}
          error={e.licenceType}
          options={LICENCE_TYPES.map((t) => ({
            value: t,
            label: {
              'PRC REE': 'PRC Registered Electrical Engineer',
              'PRC RME': 'PRC Registered Master Electrician',
              TESDA: 'TESDA certificate',
            }[t],
          }))}
        />
        <Input
          name="licenceNo"
          label="Licence number"
          defaultValue={v.licenceNo}
          error={e.licenceNo}
        />
      </div>
      <Select
        name="memberId"
        label="Team member who holds it"
        help="Needed for this person to sign off designs."
        defaultValue={v.memberId ?? ''}
        options={[
          { value: '', label: 'Not on the team' },
          ...members.map((m) => ({ value: m.memberId, label: m.label })),
        ]}
      />
      <Input
        name="expiry"
        type="date"
        label="Valid until (optional)"
        defaultValue={v.expiry}
        error={e.expiry}
      />
      <SubmitButton variant="secondary">Add licensed person</SubmitButton>
    </form>
  );
}
