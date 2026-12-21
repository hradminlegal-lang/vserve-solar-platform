'use client';

import { Checkbox, Input } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { saveMarketplaceAction } from '@/lib/requests/actions';

export function MarketplaceForm({
  company,
  companyId,
  accepting,
  capacity,
}: {
  company: string;
  companyId: string;
  accepting: boolean;
  capacity: number | null;
}) {
  return (
    <ActionForm
      action={saveMarketplaceAction}
      hidden={{ company, companyId }}
      label="Request settings"
    >
      {(v) => (
        <>
          <Checkbox
            key={`a-${v.accepting ?? ''}`}
            name="accepting"
            label="Send me customer requests"
            defaultChecked={Object.keys(v).length ? v.accepting === 'on' : accepting}
          />
          <Input
            key={`c-${v.capacity ?? ''}`}
            name="capacity"
            label="Most requests I can take per month (empty for no limit)"
            inputMode="numeric"
            defaultValue={v.capacity ?? capacity?.toString() ?? ''}
          />
          <SubmitButton variant="secondary">Save</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
