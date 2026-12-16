'use client';

import { Checkbox, Field, Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { useActionState } from 'react';
import { completeOnboardingAction, type OnboardingFormState } from '@/lib/onboarding/actions';
import { TextArea } from '../crm/lead/text-area';
import { SubmitButton } from '../submit-button';

/** Customer onboarding (docs/sales-pipeline.md "Client onboarding"), in the order given there. */
export function OnboardingForm({
  token,
  companyName,
  name,
}: {
  token: string;
  companyName: string;
  name: string;
}) {
  const [state, action] = useActionState<OnboardingFormState, FormData>(completeOnboardingAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const v = state.values ?? { fullName: name };
  const legend = 'mb-2 font-display text-lg font-bold';
  return (
    <form action={action} className="flex flex-col gap-6" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="token" value={token} />
      {state.message ? <WarningBanner tone="bad" title={state.message} /> : null}

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>1. How to reach you</legend>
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
        <Select
          name="preferredChannel"
          label="Best way to reach you"
          defaultValue={v.preferredChannel ?? ''}
          options={[
            { value: '', label: 'Any' },
            { value: 'call', label: 'Call' },
            { value: 'sms', label: 'SMS' },
            { value: 'viber', label: 'Viber' },
            { value: 'messenger', label: 'Messenger' },
            { value: 'email', label: 'Email' },
          ]}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>2. Your property</legend>
        <Input
          name="address"
          label="Street address"
          autoComplete="street-address"
          defaultValue={v.address}
        />
        <Input name="barangay" label="Barangay" defaultValue={v.barangay} />
        <Input name="city" label="City or municipality" defaultValue={v.city} />
        <Input name="province" label="Province" defaultValue={v.province} />
        <Select
          name="propertyType"
          label="Type of property"
          defaultValue={v.propertyType ?? ''}
          options={[
            { value: '', label: 'Choose one' },
            { value: 'house', label: 'House' },
            { value: 'townhouse', label: 'Townhouse' },
            { value: 'condo', label: 'Condo' },
            { value: 'commercial', label: 'Commercial' },
          ]}
        />
        <Select
          name="occupancy"
          label="Do you own it or rent it?"
          defaultValue={v.occupancy ?? ''}
          options={[
            { value: '', label: 'Choose one' },
            { value: 'owner', label: 'I own it' },
            { value: 'tenant', label: 'I rent it' },
          ]}
        />
        <Input
          name="roofType"
          label="Roof type (for example, metal sheet, tile, concrete)"
          defaultValue={v.roofType}
        />
        <NumberInput
          name="roofAgeYears"
          label="Roof age (years, if you know)"
          defaultValue={v.roofAgeYears}
          error={e.roofAgeYears}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>3. Your electricity</legend>
        <Field
          label="Electric bills (photos or PDF)"
          help="Up to 12 bills, 10 MB each, 20 MB in total. The last 3 to 12 months help the most."
          error={e.bills}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              name="bills"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className="min-h-12 w-full text-base file:mr-3 file:min-h-12 file:rounded-[10px] file:border file:border-line file:bg-surface file:px-4 file:font-bold"
            />
          )}
        </Field>
        <Input
          name="utility"
          label="Electric company (for example, Meralco)"
          defaultValue={v.utility}
        />
        <NumberInput
          name="bill"
          label="Usual monthly bill"
          unit="₱"
          step="any"
          defaultValue={v.bill}
          error={e.bill}
        />
        <NumberInput
          name="kwh"
          label="Usual monthly use, if on the bill"
          unit="kWh"
          step="any"
          defaultValue={v.kwh}
          error={e.kwh}
        />
        <NumberInput
          name="daytime"
          label="How much of your use is in the daytime?"
          unit="%"
          step="any"
          defaultValue={v.daytime}
          error={e.daytime}
          help="A guess is fine. Leave blank if you are not sure."
        />
        <TextArea
          name="appliances"
          label="Main appliances (aircon, ref, water heater…)"
          defaultValue={v.appliances}
          maxLength={500}
        />
        <TextArea
          name="plannedAdditions"
          label="Anything you plan to add (aircon, electric car…)"
          defaultValue={v.plannedAdditions}
          maxLength={500}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>4. What you want</legend>
        <Select
          name="goal"
          label="Main goal"
          defaultValue={v.goal ?? ''}
          options={[
            { value: '', label: 'Choose one' },
            { value: 'save', label: 'Lower my bills' },
            { value: 'backup', label: 'Power during brownouts' },
            { value: 'both', label: 'Both' },
          ]}
        />
        <NumberInput
          name="budget"
          label="Budget, if you have one"
          unit="₱"
          step="any"
          defaultValue={v.budget}
          error={e.budget}
        />
        <Checkbox
          name="financingInterest"
          label="I may want to pay in installments"
          defaultChecked={v.financingInterest === 'on'}
        />
        <NumberInput
          name="timeline"
          label="When do you want it installed?"
          unit="months from now"
          defaultValue={v.timeline}
          error={e.timeline}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className={legend}>5. Your consent</legend>
        <Checkbox
          name="consent"
          label={`I agree that ${companyName} may use these details and my bills to prepare a solar offer for me.`}
          defaultChecked={v.consent === 'on'}
          aria-invalid={e.consent ? true : undefined}
        />
        {e.consent ? <p className="text-xs font-bold text-bad">{e.consent}</p> : null}
        <Checkbox
          name="financingShareConsent"
          label="If I choose financing, they may share my details with the lender I pick."
          defaultChecked={v.financingShareConsent === 'on'}
        />
        <p className="text-sm text-muted">
          You can ask the company to delete your details at any time. Read our{' '}
          <Link href="/privacy" className="underline underline-offset-4">
            privacy notice
          </Link>
          .
        </p>
      </fieldset>

      <SubmitButton fullWidth>Send to {companyName}</SubmitButton>
    </form>
  );
}
