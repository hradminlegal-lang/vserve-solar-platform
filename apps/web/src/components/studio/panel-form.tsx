'use client';

import { Input, NumberInput, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { addPanelAction, type PanelFormState } from '@/lib/studio/actions';
import { SubmitButton } from '../submit-button';

/** A company panel model, with every datasheet value the studio and electrical checks need. */
export function PanelForm({ slug }: { slug: string }) {
  const [state, action] = useActionState<PanelFormState, FormData>(addPanelAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const v = state.values ?? {};
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label="New panel model"
      key={JSON.stringify(v)}
    >
      <input type="hidden" name="slug" value={slug} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input name="brand" defaultValue={v.brand} label="Brand" error={e.brand} />
        <Input name="model" defaultValue={v.model} label="Model" error={e.model} />
      </div>
      {e.specs ? <p className="text-sm font-bold text-bad">{e.specs}</p> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberInput name="watts" defaultValue={v.watts} label="Power (Pmax)" unit="W" step="any" />
        <NumberInput name="widthMm" defaultValue={v.widthMm} label="Width" unit="mm" step="any" />
        <NumberInput
          name="heightMm"
          defaultValue={v.heightMm}
          label="Length"
          unit="mm"
          step="any"
        />
        <NumberInput name="voc" defaultValue={v.voc} label="Voc" unit="V" step="any" />
        <NumberInput name="isc" defaultValue={v.isc} label="Isc" unit="A" step="any" />
        <NumberInput name="vmp" defaultValue={v.vmp} label="Vmp" unit="V" step="any" />
        <NumberInput name="imp" defaultValue={v.imp} label="Imp" unit="A" step="any" />
        <NumberInput
          name="tcPmax"
          defaultValue={v.tcPmax}
          label="Temp. coefficient of Pmax"
          unit="%/°C"
          step="any"
        />
        <NumberInput
          name="tcVoc"
          defaultValue={v.tcVoc}
          label="Temp. coefficient of Voc"
          unit="%/°C"
          step="any"
        />
        <NumberInput
          name="maxV"
          defaultValue={v.maxV}
          label="Max system voltage"
          unit="V"
          step="any"
        />
        <NumberInput
          name="fuse"
          defaultValue={v.fuse}
          label="Max series fuse"
          unit="A"
          step="any"
        />
      </div>
      <Input
        name="datasheetUrl"
        defaultValue={v.datasheetUrl}
        label="Datasheet link (optional)"
        error={e.datasheetUrl}
      />
      <SubmitButton>Add panel model</SubmitButton>
    </form>
  );
}
