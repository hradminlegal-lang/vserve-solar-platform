'use client';

import { Checkbox, Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import type { LeadDetail } from '@/lib/crm/detail-types';
import { type FormState, updateLeadAction } from '@/lib/crm/lead-actions';
import { SubmitButton } from '../../submit-button';
import { TextArea } from './text-area';

const pesos = (c: number | null) => (c === null ? '' : String(c / 100));
const s = (v: string | number | null) => (v === null ? '' : String(v));

export function LeadEditForm({
  slug,
  lead,
  team,
}: {
  slug: string;
  lead: LeadDetail;
  team: { id: string; name: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(updateLeadAction, { status: 'idle' });
  const e = state.errors ?? {};
  const initial: Record<string, string> = {
    fullName: lead.fullName,
    phone: lead.phoneE164 ? `0${lead.phoneE164.slice(3)}` : '',
    email: s(lead.email),
    preferredChannel: s(lead.preferredChannel),
    address: s(lead.address),
    barangay: s(lead.barangay),
    city: s(lead.city),
    province: s(lead.province),
    lat: s(lead.lat),
    lng: s(lead.lng),
    propertyType: s(lead.propertyType),
    occupancy: s(lead.occupancy),
    roofType: s(lead.roofType),
    roofAgeYears: s(lead.roofAgeYears),
    roofSuitable: lead.roofSuitable === null ? '' : lead.roofSuitable ? 'yes' : 'no',
    utility: s(lead.utility),
    bill: pesos(lead.monthlyBillCentavos),
    kwh: s(lead.monthlyKwh),
    daytime: s(lead.daytimeSharePct),
    appliances: s(lead.appliances),
    plannedAdditions: s(lead.plannedAdditions),
    goal: s(lead.goal),
    budget: pesos(lead.budgetCentavos),
    estimateLow: pesos(lead.estimateLowCentavos),
    value: pesos(lead.valueCentavos),
    financingInterest: lead.financingInterest ? 'on' : '',
    timeline: s(lead.timelineMonths),
    assignedTo: s(lead.assignedTo),
  };
  const v = state.values ?? initial;
  const legend = 'mb-2 font-display text-lg font-bold';

  return (
    <form action={action} className="flex flex-col gap-6" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="leadId" value={lead.id} />
      {state.message ? <WarningBanner tone="bad" title={state.message} /> : null}

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Contact</legend>
        <Input name="fullName" label="Customer name" defaultValue={v.fullName} error={e.fullName} />
        <Input
          name="phone"
          type="tel"
          inputMode="tel"
          label="Mobile number"
          defaultValue={v.phone}
          error={e.phone}
        />
        <Input name="email" type="email" label="Email" defaultValue={v.email} error={e.email} />
        <Select
          name="preferredChannel"
          label="Prefers"
          defaultValue={v.preferredChannel}
          options={[
            { value: '', label: 'Not known' },
            { value: 'call', label: 'Call' },
            { value: 'sms', label: 'SMS' },
            { value: 'viber', label: 'Viber' },
            { value: 'messenger', label: 'Messenger' },
            { value: 'email', label: 'Email' },
          ]}
        />
        <Select
          name="assignedTo"
          label="Assigned to"
          defaultValue={v.assignedTo}
          options={[
            { value: '', label: 'Not assigned' },
            ...team.map((m) => ({ value: m.id, label: m.name })),
          ]}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Property</legend>
        <Input name="address" label="Street address" defaultValue={v.address} />
        <Input name="barangay" label="Barangay" defaultValue={v.barangay} />
        <Input name="city" label="City or municipality" defaultValue={v.city} />
        <Input name="province" label="Province" defaultValue={v.province} />
        <div className="grid grid-cols-2 gap-3">
          <NumberInput name="lat" label="Latitude" step="any" defaultValue={v.lat} error={e.lat} />
          <NumberInput name="lng" label="Longitude" step="any" defaultValue={v.lng} error={e.lng} />
        </div>
        <Select
          name="propertyType"
          label="Property type"
          defaultValue={v.propertyType}
          options={[
            { value: '', label: 'Not known' },
            { value: 'house', label: 'House' },
            { value: 'townhouse', label: 'Townhouse' },
            { value: 'condo', label: 'Condo' },
            { value: 'commercial', label: 'Commercial' },
          ]}
        />
        <Select
          name="occupancy"
          label="Lives there as"
          defaultValue={v.occupancy}
          options={[
            { value: '', label: 'Not known' },
            { value: 'owner', label: 'Owner' },
            { value: 'tenant', label: 'Tenant' },
          ]}
        />
        <Input name="roofType" label="Roof type" defaultValue={v.roofType} />
        <NumberInput
          name="roofAgeYears"
          label="Roof age (years)"
          defaultValue={v.roofAgeYears}
          error={e.roofAgeYears}
        />
        <Select
          name="roofSuitable"
          label="Roof suitable"
          defaultValue={v.roofSuitable}
          options={[
            { value: '', label: 'Not checked' },
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Energy and goals</legend>
        <Input name="utility" label="Utility" defaultValue={v.utility} />
        <NumberInput
          name="bill"
          label="Monthly bill"
          unit="₱"
          step="any"
          defaultValue={v.bill}
          error={e.bill}
        />
        <NumberInput
          name="kwh"
          label="Monthly use"
          unit="kWh"
          step="any"
          defaultValue={v.kwh}
          error={e.kwh}
        />
        <NumberInput
          name="daytime"
          label="Daytime use"
          unit="%"
          step="any"
          defaultValue={v.daytime}
          error={e.daytime}
        />
        <TextArea
          name="appliances"
          label="Main appliances"
          defaultValue={v.appliances}
          maxLength={500}
        />
        <TextArea
          name="plannedAdditions"
          label="Planned additions (EV, aircon, etc.)"
          defaultValue={v.plannedAdditions}
          maxLength={500}
        />
        <Select
          name="goal"
          label="Goal"
          defaultValue={v.goal}
          options={[
            { value: '', label: 'Not known' },
            { value: 'save', label: 'Save on bills' },
            { value: 'backup', label: 'Backup power' },
            { value: 'both', label: 'Both' },
          ]}
        />
        <NumberInput
          name="budget"
          label="Budget"
          unit="₱"
          step="any"
          defaultValue={v.budget}
          error={e.budget}
        />
        <NumberInput
          name="estimateLow"
          label="Estimate, low end"
          unit="₱"
          step="any"
          defaultValue={v.estimateLow}
          error={e.estimateLow}
          help="From the calculator or your first estimate."
        />
        <NumberInput
          name="timeline"
          label="Wants it within"
          unit="months"
          defaultValue={v.timeline}
          error={e.timeline}
        />
        <Checkbox
          name="financingInterest"
          label="Interested in financing"
          defaultChecked={v.financingInterest === 'on'}
        />
        <NumberInput
          name="value"
          label="Deal value"
          unit="₱"
          step="any"
          defaultValue={v.value}
          error={e.value}
        />
      </fieldset>

      <SubmitButton fullWidth>Save lead</SubmitButton>
    </form>
  );
}
