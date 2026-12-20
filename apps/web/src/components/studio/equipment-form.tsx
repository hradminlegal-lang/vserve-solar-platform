'use client';

import { Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { addEquipmentAction, type EquipmentFormState } from '@/lib/studio/actions';
import { SubmitButton } from '../submit-button';

/** A company inverter or battery, with every datasheet value the electrical checks need. */
export function EquipmentForm({
  slug,
  category,
}: {
  slug: string;
  category: 'inverter' | 'battery';
}) {
  const [state, action] = useActionState<EquipmentFormState, FormData>(addEquipmentAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const v = state.values ?? {};
  const n = (name: string, label: string, unit?: string, step = 'any') => (
    <NumberInput name={name} defaultValue={v[name]} label={label} unit={unit} step={step} />
  );
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label={category === 'inverter' ? 'New inverter' : 'New battery'}
      key={JSON.stringify(v)}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="category" value={category} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input name="brand" defaultValue={v.brand} label="Brand" error={e.brand} />
        <Input name="model" defaultValue={v.model} label="Model" error={e.model} />
      </div>
      {e.specs ? <p className="text-sm font-bold text-bad">{e.specs}</p> : null}
      {category === 'inverter' ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            name="type"
            label="Type"
            defaultValue={v.type ?? 'grid_tied'}
            options={[
              { value: 'grid_tied', label: 'Grid-tied' },
              { value: 'hybrid', label: 'Hybrid (battery)' },
            ]}
          />
          {n('acKw', 'Rated AC power', 'kW')}
          <Select
            name="phases"
            label="Phases"
            defaultValue={v.phases ?? '1'}
            options={[
              { value: '1', label: 'Single phase' },
              { value: '3', label: 'Three phase' },
            ]}
          />
          {n('acV', 'AC voltage', 'V')}
          {n('maxDcV', 'Max DC input voltage', 'V')}
          {n('mpptCount', 'Number of MPPTs', undefined, '1')}
          {n('mpptLowV', 'MPPT range, low', 'V')}
          {n('mpptHighV', 'MPPT range, high', 'V')}
          {n('maxIsc', 'Max short-circuit current per MPPT', 'A')}
          {n('stringsPerMppt', 'String inputs per MPPT', undefined, '1')}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {n('usableKwh', 'Usable energy', 'kWh')}
          {n('nominalV', 'Nominal voltage', 'V')}
          {n('maxDischargeKw', 'Max discharge power', 'kW')}
        </div>
      )}
      <Input
        name="datasheetUrl"
        defaultValue={v.datasheetUrl}
        label="Datasheet link (optional)"
        error={e.datasheetUrl}
      />
      <SubmitButton>{category === 'inverter' ? 'Add inverter' : 'Add battery'}</SubmitButton>
    </form>
  );
}
