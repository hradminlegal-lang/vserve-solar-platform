'use client';

import { Input, Select } from '@vserve/ui';
import { SubmitButton } from '@/components/submit-button';
import { technicianAction } from '@/lib/services/actions';
import { ActionForm } from './action-form';
import { LocationFields } from './location-fields';

export interface TechnicianDefaults {
  kind: string;
  companyId: string;
  name: string;
  phone: string;
  licenceType: string;
  licenceNo: string;
  licenceExpiry: string;
  city: string;
  lat: string;
  lng: string;
  hasId: boolean;
  hasLicence: boolean;
}

export function TechnicianForm({
  defaults,
  companies,
}: {
  defaults: TechnicianDefaults;
  companies: { id: string; name: string }[];
}) {
  return (
    <ActionForm action={technicianAction} label="Technician application">
      {(saved) => {
        const v = { ...defaults, ...saved };
        const k = (name: keyof TechnicianDefaults) => `${name}-${String(v[name])}`;
        return (
          <>
            <Select
              key={k('kind')}
              name="kind"
              label="Applying as"
              defaultValue={v.kind}
              options={[
                { value: 'individual', label: 'Myself (individual technician)' },
                ...(companies.length ? [{ value: 'company', label: 'My company' }] : []),
              ]}
            />
            {companies.length ? (
              <Select
                key={k('companyId')}
                name="companyId"
                label="Company (if applying as a company)"
                defaultValue={v.companyId || companies[0]!.id}
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            ) : null}
            <Input
              key={k('name')}
              name="name"
              label="Name shown to customers"
              defaultValue={v.name}
              required
            />
            <Input
              key={k('phone')}
              name="phone"
              type="tel"
              label="Mobile number"
              inputMode="tel"
              help="Customers call you on this number after you accept their job."
              defaultValue={v.phone}
            />
            <Select
              key={k('licenceType')}
              name="licenceType"
              label="Licence"
              defaultValue={v.licenceType || 'TESDA'}
              options={[
                { value: 'TESDA', label: 'TESDA certificate (PV installation)' },
                { value: 'PRC RME', label: 'PRC Registered Master Electrician' },
                { value: 'PRC REE', label: 'PRC Registered Electrical Engineer' },
              ]}
            />
            <Input
              key={k('licenceNo')}
              name="licenceNo"
              label="Licence or certificate number"
              defaultValue={v.licenceNo}
            />
            <Input
              key={k('licenceExpiry')}
              name="licenceExpiry"
              type="date"
              label="Valid until"
              defaultValue={v.licenceExpiry}
            />
            <Input
              name="licenceDoc"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              label="Photo of your licence"
              help={
                defaults.hasLicence
                  ? 'Already uploaded. Choose a file only to replace it.'
                  : undefined
              }
            />
            <Input
              name="idDoc"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              label="Government ID (individuals)"
              help={
                defaults.hasId ? 'Already uploaded. Choose a file only to replace it.' : undefined
              }
            />
            <Input key={k('city')} name="city" label="Base city or town" defaultValue={v.city} />
            <LocationFields
              key={`${k('lat')}-${k('lng')}`}
              lat={v.lat}
              lng={v.lng}
              help="You see jobs within 20 km of this spot (40 km if no one takes a job in 12 hours)."
            />
            <p className="text-xs text-muted">
              Your ID and licence are seen only by VServe staff who check applications.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <SubmitButton name="intent" value="submit">
                Send for review
              </SubmitButton>
              <SubmitButton name="intent" value="save" variant="secondary">
                Save for later
              </SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
