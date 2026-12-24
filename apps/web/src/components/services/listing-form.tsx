'use client';

import { Checkbox, NumberInput } from '@vserve/ui';
import { TextArea } from '@/components/crm/lead/text-area';
import { SubmitButton } from '@/components/submit-button';
import { listingAction } from '@/lib/services/actions';
import { type Listing, SERVICE_LABEL, SERVICES } from '@/lib/services/types';
import { ActionForm } from './action-form';

/** The technician's public profile: off until they turn it on. */
export function ListingForm({ listing }: { listing: Listing }) {
  return (
    <ActionForm action={listingAction} label="Public profile">
      <Checkbox
        name="listed"
        label="Show my profile, so homeowners and solar companies can pick me"
        defaultChecked={listing.listed}
      />
      <fieldset className="flex flex-col">
        <legend className="text-sm font-bold">Work I do</legend>
        {SERVICES.map((s) => (
          <Checkbox
            key={s}
            name={`work_${s}`}
            label={SERVICE_LABEL[s]}
            defaultChecked={listing.work.includes(s)}
          />
        ))}
      </fieldset>
      <NumberInput
        name="rate"
        label="Day rate (optional)"
        unit="₱"
        step="any"
        min="100"
        help="Shown as a starting point. You give the final price for each job."
        defaultValue={listing.day_rate_centavos ? String(listing.day_rate_centavos / 100) : ''}
      />
      <TextArea name="bio" label="About me (optional)" maxLength={500} defaultValue={listing.bio} />
      <p className="text-xs text-muted">
        People see your name, city, licence type, work and finished jobs. They never see your phone
        number, licence number or exact place here.
      </p>
      <SubmitButton>Save profile</SubmitButton>
    </ActionForm>
  );
}
