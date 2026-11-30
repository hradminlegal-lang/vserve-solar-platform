'use client';

import { Input, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { type ProfileFormState, saveProfileAction } from '@/lib/auth/actions';
import { SubmitButton } from './submit-button';

export function ProfileForm({ fullName, phone }: { fullName: string; phone: string }) {
  const [state, action] = useActionState<ProfileFormState, FormData>(saveProfileAction, {
    status: 'idle',
    values: { fullName, phone },
  });
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.status === 'saved' ? <WarningBanner tone="good" title="Profile saved." /> : null}
      {state.status === 'error' && !state.field ? (
        <WarningBanner tone="bad" title={state.message ?? 'Could not save.'} />
      ) : null}
      <Input
        key={`n-${state.values.fullName}`}
        name="fullName"
        label="Name"
        autoComplete="name"
        defaultValue={state.values.fullName}
        error={state.field === 'fullName' ? state.message : undefined}
      />
      <Input
        key={`p-${state.values.phone}`}
        name="phone"
        type="tel"
        label="Mobile number"
        help="Optional. Companies you share your profile with can call you on it."
        autoComplete="tel-national"
        inputMode="tel"
        defaultValue={state.values.phone}
        error={state.field === 'phone' ? state.message : undefined}
      />
      <SubmitButton>Save details</SubmitButton>
    </form>
  );
}
