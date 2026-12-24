'use client';

import { useState } from 'react';
import { Checkbox, Input, NumberInput, Select } from '@vserve/ui';
import { SubmitButton } from '@/components/submit-button';
import { TextArea } from '@/components/crm/lead/text-area';
import { bookAction } from '@/lib/services/actions';
import { HOME_SERVICES, SERVICE_LABEL, SERVICES, type Service } from '@/lib/services/types';
import { ActionForm } from './action-form';
import { LocationFields } from './location-fields';

export function BookingForm({
  service,
  phone,
  minDate,
  maxDate,
  request,
  technician,
  company,
}: {
  service: Service;
  phone: string;
  minDate: string;
  maxDate: string;
  /** Set when the booking answers a service request from a system record. */
  request?: { id: string; kwp: string; address: string; city: string; notes: string };
  /** Picked by the customer: only the work they do is offered. */
  technician?: { id: string; name: string; work: Service[] };
  /** A solar company hiring for its own project. */
  company?: { id: string; name: string };
}) {
  const offered = (company ? SERVICES : HOME_SERVICES).filter(
    // Without a person, only cleaning has a price. A service request from a system record goes to VServe.
    (s) =>
      technician ? technician.work.includes(s) : s === 'cleaning' || (request && s !== 'repair'),
  );
  const [chosen, setChosen] = useState<Service>(offered.includes(service) ? service : offered[0]!);
  return (
    <ActionForm
      action={bookAction}
      hidden={{
        ...(request ? { ticket: request.id } : {}),
        ...(technician ? { technician: technician.id } : {}),
        ...(company ? { company: company.id } : {}),
      }}
      label="Book a service"
    >
      {(v) => (
        <>
          <Select
            key={`s-${v.service}`}
            name="service"
            label="Service"
            defaultValue={v.service ?? chosen}
            onChange={(e) => setChosen(e.target.value as Service)}
            options={offered.map((s) => ({ value: s, label: SERVICE_LABEL[s] }))}
          />
          {chosen === 'crew' ? (
            <NumberInput
              key={`dy-${v.days}`}
              name="days"
              label="How many days"
              unit="days"
              min="1"
              max="60"
              defaultValue={v.days || '1'}
              required
            />
          ) : null}
          <NumberInput
            key={`k-${v.kwp}`}
            name="kwp"
            label="System size"
            unit="kWp"
            step="any"
            min="0.1"
            help="On your inverter label or your installer's papers. The price depends on it."
            defaultValue={v.kwp ?? request?.kwp}
            required
          />
          <Input
            key={`a-${v.address}`}
            name="address"
            label="Street address"
            autoComplete="street-address"
            defaultValue={v.address ?? request?.address}
            required
          />
          <Input
            key={`b-${v.barangay}`}
            name="barangay"
            label="Barangay"
            defaultValue={v.barangay}
          />
          <Input
            key={`c-${v.city}`}
            name="city"
            label="City or town"
            autoComplete="address-level2"
            defaultValue={v.city ?? request?.city}
            required
          />
          <Input
            key={`p-${v.province}`}
            name="province"
            label="Province"
            autoComplete="address-level1"
            defaultValue={v.province}
          />
          <LocationFields
            key={`l-${v.lat}-${v.lng}`}
            lat={v.lat}
            lng={v.lng}
            help={
              technician
                ? `${technician.name} sees only the barangay and city until you pay.`
                : 'We send the job to technicians near this spot. They see only your barangay and city until one accepts.'
            }
          />
          <Input
            key={`d-${v.date}`}
            name="date"
            type="date"
            label={chosen === 'crew' ? 'Start date' : 'Visit date'}
            min={minDate}
            max={maxDate}
            defaultValue={v.date}
            required
          />
          <Select
            key={`w-${v.window}`}
            name="window"
            label="Time"
            defaultValue={v.window ?? 'morning'}
            options={[
              { value: 'morning', label: 'Morning (8 am to 12 nn)' },
              { value: 'afternoon', label: 'Afternoon (1 pm to 5 pm)' },
            ]}
          />
          <Input
            key={`ph-${v.phone}`}
            name="phone"
            type="tel"
            label="Mobile number"
            autoComplete="tel-national"
            inputMode="tel"
            help="The technician who accepts calls you on this number."
            defaultValue={v.phone ?? phone}
            required
          />
          <Input
            name="roof"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            label="Photo of your panels (optional)"
          />
          <TextArea
            key={`n-${v.notes}`}
            name="notes"
            label={
              chosen === 'cleaning'
                ? 'Notes for the technician (optional)'
                : 'What needs to be done'
            }
            maxLength={1000}
            defaultValue={v.notes ?? request?.notes}
          />
          {request ? (
            <Checkbox
              name="share"
              label="Let the technician who accepts read my system record until the job is finished"
              defaultChecked
            />
          ) : null}
          <SubmitButton fullWidth>
            {technician ? `Ask ${technician.name}` : 'Continue'}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
