'use client';

import { Button, Input, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useState } from 'react';
import { createInviteAction, type FormState } from '@/lib/companies/actions';
import { INVITABLE_ROLES, ROLE_LABELS } from '@/lib/companies/rules';
import { SubmitButton } from '../submit-button';

export function InviteForm({ companyId, slug }: { companyId: string; slug: string }) {
  const [state, action] = useActionState<FormState, FormData>(createInviteAction, {
    status: 'idle',
  });
  const [copied, setCopied] = useState(false);
  const e = state.errors ?? {};
  const v = state.status === 'error' ? (state.values ?? {}) : {};
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-col gap-3" key={state.link ?? 'f'}>
        <input type="hidden" name="companyId" value={companyId} />
        <input type="hidden" name="slug" value={slug} />
        {state.status === 'error' && state.message ? (
          <WarningBanner tone="bad" title={state.message} />
        ) : null}
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <Input
            name="email"
            type="email"
            label="Their email"
            defaultValue={v.email}
            error={e.email}
            autoComplete="off"
          />
          <Select
            name="role"
            label="Role"
            defaultValue={v.role || 'sales'}
            error={e.role}
            options={INVITABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          />
        </div>
        <SubmitButton variant="secondary">Create invite link</SubmitButton>
      </form>
      {state.status === 'ok' && state.link ? (
        <WarningBanner tone="good" title={state.message ?? 'Invite ready.'}>
          <div className="mt-2 flex flex-col gap-2">
            <Input
              label="Invite link"
              readOnly
              value={state.link}
              onFocus={(ev) => ev.currentTarget.select()}
            />
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard?.writeText(state.link!);
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>
        </WarningBanner>
      ) : null}
    </div>
  );
}
