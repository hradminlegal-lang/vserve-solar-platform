'use client';

import { Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { ROOF_TYPE_LABEL, ROOF_TYPES } from '@/lib/studio/content';
import { addBomRuleAction, type RuleFormState } from '@/lib/studio/parts-actions';
import { SubmitButton } from '../submit-button';
import { BASIS_LABEL, CATEGORY_LABEL } from './bom-labels';

export function BomRuleForm({ slug }: { slug: string }) {
  const [state, action] = useActionState<RuleFormState, FormData>(addBomRuleAction, {
    status: 'idle',
  });
  const v = state.values ?? {};
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label="New parts rule"
      key={state.status === 'done' ? state.message : JSON.stringify(v)}
    >
      <input type="hidden" name="slug" value={slug} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input name="item" label="Item" defaultValue={v.item} maxLength={120} />
        <Select
          name="category"
          label="Kind"
          defaultValue={v.category ?? 'mounting'}
          options={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))}
        />
        <NumberInput name="qtyPer" label="Quantity" step="any" defaultValue={v.qtyPer} />
        <Select
          name="basis"
          label="For each"
          defaultValue={v.basis ?? 'per_panel'}
          options={Object.entries(BASIS_LABEL).map(([value, label]) => ({ value, label }))}
        />
        <Input name="unit" label="Unit" defaultValue={v.unit ?? 'pc'} maxLength={20} />
        <Select
          name="roofType"
          label="Roof type"
          defaultValue={v.roofType ?? ''}
          options={[
            { value: '', label: 'Any roof' },
            ...ROOF_TYPES.map((r) => ({ value: r, label: ROOF_TYPE_LABEL[r] })),
          ]}
        />
      </div>
      <label className="flex min-h-12 items-center gap-2">
        <input
          type="checkbox"
          name="roundUp"
          className="h-5 w-5"
          defaultChecked={v.roundUp ? v.roundUp === 'on' : true}
        />
        Round up to a whole number
      </label>
      <SubmitButton>Add rule</SubmitButton>
    </form>
  );
}
