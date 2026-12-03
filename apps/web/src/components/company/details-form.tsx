'use client';

import { Checkbox, Input, NumberInput, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { type FormState, saveDetailsAction } from '@/lib/companies/actions';
import type { Company } from '@/lib/companies/types';
import { SubmitButton } from '../submit-button';

export function DetailsForm({ company, canEdit }: { company: Company; canEdit: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(saveDetailsAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const v = state.values;
  const val = (k: string, fallback: string) => (v && k in v ? v[k] : fallback);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="companyId" value={company.id} />
      <input type="hidden" name="slug" value={company.slug} />
      {state.message ? (
        <WarningBanner tone={state.status === 'ok' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <fieldset disabled={!canEdit} className="flex flex-col gap-3">
        <Input
          name="legalName"
          label="Registered business name"
          defaultValue={val('legalName', company.legalName)}
          error={e.legalName}
        />
        <Input
          name="tradeName"
          label="Trade name (optional)"
          defaultValue={val('tradeName', company.tradeName ?? '')}
        />
        <Input
          name="dtiSecNo"
          label="DTI or SEC registration number"
          defaultValue={val('dtiSecNo', company.dtiSecNo ?? '')}
          error={e.dtiSecNo}
        />
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted">Cities and municipalities you serve</span>
          <textarea
            name="cities"
            rows={3}
            defaultValue={val('cities', company.cities.join(', '))}
            aria-describedby="cities-help"
            className="rounded-lg border border-line bg-bg p-3 text-base"
          />
          <span id="cities-help" className="text-xs text-muted">
            Separate with commas, e.g. Bacoor, Imus, Dasmariñas. A map area comes later.
          </span>
        </label>
        <Checkbox
          name="vatRegistered"
          label="VAT-registered (quotes add 12% VAT)"
          defaultChecked={v ? v.vatRegistered === 'on' : company.vatRegistered}
        />
        <NumberInput
          name="margin"
          label="Default margin on quotes"
          unit="%"
          step="any"
          help="Only your team sees this."
          defaultValue={val('margin', company.defaultMarginPct?.toString() ?? '')}
          error={e.margin}
        />
        <div className="grid grid-cols-2 gap-3">
          <NumberInput
            name="edge"
            label="Roof edge setback"
            unit="m"
            step="any"
            defaultValue={val('edge', String(company.setbacks.edgeM))}
            error={e.edge}
          />
          <NumberInput
            name="ridge"
            label="Ridge setback"
            unit="m"
            step="any"
            defaultValue={val('ridge', String(company.setbacks.ridgeM))}
            error={e.ridge}
          />
        </div>
        {canEdit ? <SubmitButton>Save details</SubmitButton> : null}
      </fieldset>
    </form>
  );
}
