'use client';

import { Checkbox, Input, NumberInput, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { useActionState } from 'react';
import { type PublicFormState, submitLandingLeadAction } from '@/lib/landing/actions';
import { SubmitButton } from '../submit-button';

export function PublicLeadForm({
  slug,
  companyName,
  cta,
  utm,
  bill,
  askAddress,
}: {
  slug: string;
  companyName: string;
  cta: string;
  utm: Record<string, string>;
  bill: string;
  askAddress: boolean;
}) {
  const [state, action] = useActionState<PublicFormState, FormData>(submitLandingLeadAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const v = state.values ?? { bill };
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label="Get a free estimate"
      key={JSON.stringify(state.values ?? {})}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="utm" value={JSON.stringify(utm)} />
      {/* Left empty by people; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      {state.message ? <WarningBanner tone="bad" title={state.message} /> : null}
      <Input
        name="fullName"
        label="Your name"
        autoComplete="name"
        defaultValue={v.fullName}
        error={e.fullName}
      />
      <Input
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        label="Mobile number"
        defaultValue={v.phone}
        error={e.phone}
      />
      <Input
        name="email"
        type="email"
        autoComplete="email"
        label="Email (optional)"
        defaultValue={v.email}
        error={e.email}
      />
      <Input
        name="city"
        label={askAddress ? 'City or municipality (and barangay)' : 'City or municipality'}
        autoComplete="address-level2"
        defaultValue={v.city}
      />
      <NumberInput
        name="bill"
        label="Monthly electric bill (optional)"
        unit="₱"
        step="any"
        min="0"
        defaultValue={v.bill}
        error={e.bill}
      />
      <Checkbox
        name="consent"
        label={`I agree that ${companyName} may contact me about solar and keep these details for that.`}
        defaultChecked={v.consent === 'on'}
        aria-invalid={e.consent ? true : undefined}
      />
      {e.consent ? <p className="text-xs font-bold text-bad">{e.consent}</p> : null}
      <p className="text-xs text-muted">
        See the{' '}
        <Link href="/privacy" className="underline underline-offset-4">
          privacy notice
        </Link>
        .
      </p>
      <SubmitButton fullWidth>{cta}</SubmitButton>
    </form>
  );
}
