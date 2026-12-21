'use client';

import { Checkbox, Input, Select } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { saveSupplierProfileAction } from '@/lib/parts/actions';
import { REGIONS, type SupplierProfile } from '@/lib/parts/types';

export function SupplierProfileForm({
  company,
  companyId,
  profile,
  defaultKind,
}: {
  company: string;
  companyId: string;
  profile: SupplierProfile | null;
  defaultKind: 'distributor' | 'installer_seller';
}) {
  return (
    <ActionForm
      action={saveSupplierProfileAction}
      hidden={{ company, companyId }}
      label="Supplier details"
    >
      {(v) => {
        const has = Object.keys(v).length > 0;
        const regions = new Set<string>(
          has ? (v.regions ?? '').split(',') : (profile?.regions ?? []),
        );
        return (
          <>
            <Checkbox
              key={`a-${has}`}
              name="active"
              label="We sell parts: show us to buyers"
              defaultChecked={has ? v.active === 'on' : (profile?.active ?? true)}
            />
            <Select
              key={`k-${v.kind ?? ''}`}
              name="kind"
              label="We are"
              defaultValue={v.kind ?? profile?.kind ?? defaultKind}
              options={[
                { value: 'distributor', label: 'A distributor' },
                { value: 'installer_seller', label: 'An installer that also sells parts' },
              ]}
            />
            <fieldset className="flex flex-col">
              <legend className="mb-1 font-bold">Regions we deliver to</legend>
              <div className="grid sm:grid-cols-2">
                {REGIONS.map((r) => (
                  <Checkbox
                    key={`${r.code}-${has}`}
                    name="regions"
                    value={r.code}
                    label={r.label}
                    defaultChecked={regions.has(r.code)}
                  />
                ))}
              </div>
            </fieldset>
            <Input
              key={`b-${v.brands ?? ''}`}
              name="brands"
              label="Brands we are authorised to sell (comma-separated)"
              defaultValue={v.brands ?? profile?.brands.join(', ') ?? ''}
            />
            <Input
              key={`n-${v.contactName ?? ''}`}
              name="contactName"
              label="Contact for quotes"
              defaultValue={v.contactName ?? profile?.contactName ?? ''}
            />
            <Input
              key={`e-${v.contactEmail ?? ''}`}
              name="contactEmail"
              type="email"
              label="Email for new requests"
              help="Requests also go to your owner, admins and sales team."
              defaultValue={v.contactEmail ?? profile?.contactEmail ?? ''}
            />
            <Input
              key={`p-${v.contactPhone ?? ''}`}
              name="contactPhone"
              type="tel"
              inputMode="tel"
              label="Mobile number (optional)"
              defaultValue={
                v.contactPhone ?? (profile?.contactPhone ? `0${profile.contactPhone.slice(3)}` : '')
              }
            />
            <SubmitButton>Save supplier details</SubmitButton>
          </>
        );
      }}
    </ActionForm>
  );
}
