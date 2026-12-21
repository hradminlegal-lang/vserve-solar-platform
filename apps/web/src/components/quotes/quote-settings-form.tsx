'use client';

import { Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { TextArea } from '../crm/lead/text-area';
import { useActionState, useState } from 'react';
import { saveQuoteSettingsAction, type SettingsFormState } from '@/lib/quotes/actions';
import type { QuoteSettings } from '@/lib/quotes/types';
import { SubmitButton } from '../submit-button';

export function QuoteSettingsForm({
  slug,
  settings,
  canEdit,
}: {
  slug: string;
  settings: QuoteSettings;
  canEdit: boolean;
}) {
  const [state, action] = useActionState<SettingsFormState, FormData>(saveQuoteSettingsAction, {
    status: 'idle',
  });
  const [rows, setRows] = useState(settings.milestones.length);
  const f = settings.fieldDefaults;
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  return (
    <form action={action} className="flex flex-col gap-4" aria-label="Quote settings">
      <input type="hidden" name="slug" value={slug} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <fieldset className="flex flex-col gap-2" disabled={!canEdit}>
        <legend className="font-bold">Payment milestones</legend>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="grid grid-cols-[1fr_8rem] gap-2">
            <Input
              name="mLabel"
              label={`Milestone ${i + 1}`}
              defaultValue={settings.milestones[i]?.label ?? ''}
            />
            <NumberInput
              name="mPct"
              label="Percent"
              unit="%"
              step="any"
              defaultValue={s(settings.milestones[i]?.pct)}
            />
          </div>
        ))}
        {canEdit && rows < 8 ? (
          <button
            type="button"
            className="min-h-12 self-start underline underline-offset-4"
            onClick={() => setRows(rows + 1)}
          >
            Add a milestone
          </button>
        ) : null}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2" disabled={!canEdit}>
        <legend className="mb-2 font-bold">Usual quote details</legend>
        <NumberInput
          name="validityDays"
          label="Quotes stay valid"
          unit="days"
          step="1"
          defaultValue={String(settings.validityDays)}
        />
        <Input
          name="mounting"
          label="Mounting system"
          defaultValue={s(f.mounting)}
          help="Material and roof type, e.g. aluminium rails, L-feet"
        />
        <Input
          name="protection"
          label="Protection and wiring"
          defaultValue={s(f.protection)}
          help="Breakers, SPD, DC isolator, cable sizes"
        />
        <NumberInput
          name="labourDays"
          label="Installation days"
          step="1"
          defaultValue={s(f.labourDays)}
        />
        <Select
          name="permitsIncluded"
          label="Permits and net-metering processing included"
          defaultValue={s(f.permitsIncluded)}
          options={[
            { value: '', label: 'Choose' },
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
        />
        <Input name="permitsFiledBy" label="Who files them" defaultValue={s(f.permitsFiledBy)} />
        <NumberInput
          name="panelWarrantyYears"
          label="Panel product warranty"
          unit="years"
          step="1"
          defaultValue={s(f.panelWarrantyYears)}
        />
        <Input
          name="panelPerformanceWarranty"
          label="Panel performance warranty"
          defaultValue={s(f.panelPerformanceWarranty)}
          help="From the datasheet, e.g. 80% at 25 years"
        />
        <NumberInput
          name="inverterWarrantyYears"
          label="Inverter warranty"
          unit="years"
          step="1"
          defaultValue={s(f.inverterWarrantyYears)}
        />
        <NumberInput
          name="workmanshipWarrantyYears"
          label="Workmanship warranty"
          unit="years"
          step="1"
          defaultValue={s(f.workmanshipWarrantyYears)}
        />
      </fieldset>
      <TextArea
        name="contractTerms"
        label="Contract terms"
        help="Scope, warranties, timeline and cancellation. Added to the contract when a customer accepts."
        defaultValue={settings.contractTerms ?? ''}
        rows={8}
        disabled={!canEdit}
      />
      {canEdit ? <SubmitButton>Save quote settings</SubmitButton> : null}
    </form>
  );
}
