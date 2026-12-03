'use client';

import { Input, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useState } from 'react';
import { createCompanyAction, type FormState } from '@/lib/companies/actions';
import { COMPANY_TYPES, slugify, TYPE_LABELS } from '@/lib/companies/rules';
import { SubmitButton } from '../submit-button';

export function NewCompanyForm() {
  const [state, action] = useActionState<FormState, FormData>(createCompanyAction, {
    status: 'idle',
  });
  const v = state.values ?? {};
  const e = state.errors ?? {};
  const [legal, setLegal] = useState(v.legalName ?? '');
  const [trade, setTrade] = useState(v.tradeName ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(v.slug));
  const [slug, setSlug] = useState(v.slug ?? '');
  const shown = slugTouched ? slug : slugify(trade || legal);
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.message ? <WarningBanner tone="bad" title={state.message} /> : null}
      <Select
        name="type"
        label="What does your company do?"
        defaultValue={v.type || 'installer'}
        error={e.type}
        options={COMPANY_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
      />
      <Input
        name="legalName"
        label="Registered business name"
        help="As on your DTI or SEC certificate."
        defaultValue={v.legalName}
        error={e.legalName}
        required
        onChange={(ev) => setLegal(ev.target.value)}
      />
      <Input
        name="tradeName"
        label="Name customers know you by (optional)"
        defaultValue={v.tradeName}
        error={e.tradeName}
        onChange={(ev) => setTrade(ev.target.value)}
      />
      <Input
        name="slug"
        label="Web address"
        help={`Your public page: /companies/${shown || 'your-company'}`}
        value={shown}
        error={e.slug}
        onChange={(ev) => {
          setSlugTouched(true);
          setSlug(ev.target.value.toLowerCase());
        }}
      />
      <SubmitButton fullWidth>Create company</SubmitButton>
    </form>
  );
}
