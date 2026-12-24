'use client';

import { Checkbox, Input, NumberInput, Select } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { LocationFields } from '@/components/services/location-fields';
import { SubmitButton } from '@/components/submit-button';
import { saveSolarProfileAction } from '@/lib/requests/actions';
import { GOALS, PROPERTY_TYPES, ROOF_TYPES, type SolarProfileInput } from '@/lib/requests/types';

export function SolarProfileForm({ profile }: { profile: SolarProfileInput | null }) {
  return (
    <ActionForm action={saveSolarProfileAction} label="Solar profile">
      {(v) => {
        const has = Object.keys(v).length > 0;
        const d = (k: string, fallback: string) => (has ? (v[k] ?? '') : fallback);
        const p = profile;
        return (
          <>
            <Input
              key={`a-${d('address', '')}`}
              name="address"
              label="Street address"
              autoComplete="street-address"
              defaultValue={d('address', p?.address ?? '')}
              required
            />
            <Input
              key={`b-${d('barangay', '')}`}
              name="barangay"
              label="Barangay"
              defaultValue={d('barangay', p?.barangay ?? '')}
            />
            <Input
              key={`c-${d('city', '')}`}
              name="city"
              label="City or town"
              autoComplete="address-level2"
              defaultValue={d('city', p?.city ?? '')}
              required
            />
            <Input
              key={`pr-${d('province', '')}`}
              name="province"
              label="Province"
              autoComplete="address-level1"
              defaultValue={d('province', p?.province ?? '')}
            />
            <LocationFields
              key={`l-${d('lat', '')}-${d('lng', '')}`}
              lat={d('lat', p?.lat ? String(p.lat) : '')}
              lng={d('lng', p?.lng ? String(p.lng) : '')}
              help="Put the pin on your roof. Companies see only your barangay and city until you choose to share more."
            />
            <Select
              key={`pt-${d('propertyType', '')}`}
              name="propertyType"
              label="Property"
              defaultValue={d('propertyType', p?.propertyType ?? 'house')}
              options={PROPERTY_TYPES.map((x) => ({ value: x.value, label: x.label }))}
            />
            <Select
              key={`rt-${d('roofType', '')}`}
              name="roofType"
              label="Roof"
              defaultValue={d('roofType', p?.roofType ?? 'metal')}
              options={ROOF_TYPES.map((x) => ({ value: x.value, label: x.label }))}
            />
            <Input
              key={`u-${d('utility', '')}`}
              name="utility"
              label="Electric company (e.g. Meralco)"
              defaultValue={d('utility', p?.utility ?? '')}
            />
            <NumberInput
              key={`k-${d('monthlyKwh', '')}`}
              name="monthlyKwh"
              label="Average monthly use"
              unit="kWh"
              step="any"
              min="1"
              help="On your electric bill, as “kWh used”."
              defaultValue={d('monthlyKwh', p?.monthlyKwh ? String(p.monthlyKwh) : '')}
              required
            />
            <Select
              key={`g-${d('goal', '')}`}
              name="goal"
              label="What you want most"
              defaultValue={d('goal', p?.goal ?? 'save')}
              options={GOALS.map((x) => ({ value: x.value, label: x.label }))}
            />
            <Select
              key={`t-${d('timeline', '')}`}
              name="timeline"
              label="When you want it installed"
              defaultValue={d('timeline', p?.timelineMonths?.toString() ?? '3')}
              options={[
                { value: '1', label: 'Within a month' },
                { value: '3', label: 'Within 3 months' },
                { value: '6', label: 'Within 6 months' },
                { value: '12', label: 'Within a year' },
                { value: '', label: 'Not sure yet' },
              ]}
            />
            <NumberInput
              key={`bu-${d('budget', '')}`}
              name="budget"
              label="Budget"
              unit="₱"
              step="any"
              min="0"
              defaultValue={d('budget', p?.budgetCentavos ? String(p.budgetCentavos / 100) : '')}
              required
            />
            <Checkbox
              key={`f-${has}`}
              name="financing"
              label="I'm interested in a loan or installment plan"
              defaultChecked={has ? v.financing === 'on' : (p?.financingInterest ?? false)}
            />
            <SubmitButton>Save profile</SubmitButton>
          </>
        );
      }}
    </ActionForm>
  );
}
