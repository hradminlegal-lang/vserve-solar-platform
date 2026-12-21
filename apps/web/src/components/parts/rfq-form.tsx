'use client';

import { Button, Checkbox, Input, Select } from '@vserve/ui';
import { useState } from 'react';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { saveRfqAction } from '@/lib/parts/actions';
import { POLICY_TEXT, REGIONS, type RfqDraft, type RfqLineInput } from '@/lib/parts/types';

type Line = Omit<RfqLineInput, 'qty'> & { qty: string; key: string };
const blank = (): Line => ({
  key: crypto.randomUUID(),
  item: '',
  brand: null,
  category: 'other',
  unit: 'pc',
  qty: '1',
  alternativesPolicy: 'same_specs',
  allowedModels: null,
  needsSerials: false,
  sourceKey: null,
});

/** Draft request: details and line items. Quantities and rules are checked again on the server. */
export function RfqForm({
  company,
  companyId,
  rfqId,
  draft,
  source,
}: {
  company: string;
  companyId: string;
  rfqId: string | null;
  draft: Omit<RfqDraft, 'lines'> & { lines: RfqLineInput[] };
  source: string | null;
}) {
  const [lines, setLines] = useState<Line[]>(() =>
    draft.lines.length
      ? draft.lines.map((l) => ({ ...l, qty: String(l.qty), key: crypto.randomUUID() }))
      : [blank()],
  );
  const set = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const payload = JSON.stringify(
    lines.map((l) => ({
      item: l.item,
      brand: l.brand || null,
      category: l.category,
      unit: l.unit,
      qty: Number(l.qty),
      alternativesPolicy: l.alternativesPolicy,
      allowedModels: l.allowedModels || null,
      needsSerials: l.needsSerials,
      sourceKey: l.sourceKey,
    })),
  );
  return (
    <ActionForm
      action={saveRfqAction}
      label="Parts request"
      hidden={{
        company,
        companyId,
        rfqId: rfqId ?? '',
        leadId: draft.leadId ?? '',
        designId: draft.designId ?? '',
        designVersion: draft.designVersion ? String(draft.designVersion) : '',
        lines: payload,
      }}
    >
      {source ? <p className="text-sm text-muted">{source}</p> : null}
      <Input
        name="title"
        label="Request name"
        defaultValue={draft.title}
        required
        maxLength={120}
      />
      <Input
        name="deliveryAddress"
        label="Deliver to"
        defaultValue={draft.deliveryAddress}
        required
      />
      <Select
        name="deliveryRegion"
        label="Region (suppliers serving it are suggested)"
        defaultValue={draft.deliveryRegion}
        options={REGIONS.map((r) => ({ value: r.code, label: r.label }))}
      />
      <Input name="neededBy" type="date" label="Needed by" defaultValue={draft.neededBy} required />
      <TextArea
        name="notes"
        label="Notes for suppliers (optional)"
        defaultValue={draft.notes}
        maxLength={2000}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-bold">Lines ({lines.length})</legend>
        {lines.map((l, i) => (
          <div
            key={l.key}
            className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
            role="group"
            aria-label={`Line ${i + 1}`}
          >
            <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
              <Input
                label={`Line ${i + 1}: item`}
                value={l.item}
                onChange={(e) => set(l.key, { item: e.target.value })}
                required
              />
              <Input
                label="Brand (optional)"
                value={l.brand ?? ''}
                onChange={(e) => set(l.key, { brand: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Input
                label="Quantity"
                inputMode="decimal"
                value={l.qty}
                onChange={(e) => set(l.key, { qty: e.target.value })}
                required
              />
              <Input
                label="Unit"
                value={l.unit}
                onChange={(e) => set(l.key, { unit: e.target.value })}
                required
              />
              <Select
                label="Alternatives"
                value={l.alternativesPolicy}
                onChange={(e) =>
                  set(l.key, { alternativesPolicy: e.target.value as Line['alternativesPolicy'] })
                }
                options={Object.entries(POLICY_TEXT).map(([value, label]) => ({ value, label }))}
              />
              <Input
                label="Allowed models"
                value={l.allowedModels ?? ''}
                onChange={(e) => set(l.key, { allowedModels: e.target.value })}
              />
            </div>
            <Checkbox
              label="Record serial numbers at delivery (panels, inverters, batteries)"
              checked={l.needsSerials}
              onChange={(e) => set(l.key, { needsSerials: e.target.checked })}
            />
            {lines.length > 1 ? (
              <Button
                variant="secondary"
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              >
                Remove line {i + 1}
              </Button>
            ) : null}
          </div>
        ))}
        <Button variant="secondary" onClick={() => setLines((ls) => [...ls, blank()])}>
          Add a line
        </Button>
      </fieldset>
      <SubmitButton>{rfqId ? 'Save draft' : 'Create draft'}</SubmitButton>
    </ActionForm>
  );
}
