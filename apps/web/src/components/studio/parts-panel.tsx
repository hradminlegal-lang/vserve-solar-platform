'use client';

import type { BomRule } from '@vserve/calc';
import { Button, Input, NumberInput, Select } from '@vserve/ui';
import Link from 'next/link';
import { useState } from 'react';
import {
  type Content,
  type Equipment,
  type Parts,
  ROOF_TYPE_LABEL,
  ROOF_TYPES,
} from '@/lib/studio/content';
import { partsList } from '@/lib/studio/parts';
import { CATEGORY_LABEL } from './bom-labels';

const KIND: Record<string, string> = { equipment: 'Equipment', ...CATEGORY_LABEL };
const MISSING: Record<string, string> = {
  mounting: 'mounting',
  cable: 'cables',
  protection: 'protection',
  labour: 'labour',
};

/** Step 7 of docs/design-studio.md: the parts list, editable before the quote. */
export function PartsPanel({
  slug,
  content,
  equipment,
  rules,
  readOnly,
  onChange,
}: {
  slug: string;
  content: Content;
  equipment: Equipment;
  rules: BomRule[];
  readOnly: boolean;
  onChange: (p: Parts) => void;
}) {
  const p = content.parts;
  const set = (patch: Partial<Parts>) => onChange({ ...p, ...patch });
  const bom = partsList(content, equipment, rules);
  const [extra, setExtra] = useState({ item: '', qty: '', unit: 'pc' });
  const qtyOk = Number(extra.qty) >= 0 && extra.qty.trim() !== '';

  return (
    <section
      className="flex flex-col gap-3 rounded-[10px] border border-line p-3"
      aria-labelledby="parts"
    >
      <h2 id="parts" className="text-lg font-bold">
        Parts list
      </h2>
      <div className="max-w-xs">
        <Select
          label="Roof type"
          value={p.roofType ?? ''}
          disabled={readOnly}
          onChange={(e) => set({ roofType: (e.target.value || null) as Parts['roofType'] })}
          options={[
            { value: '', label: 'Choose the roof type' },
            ...ROOF_TYPES.map((r) => ({ value: r, label: ROOF_TYPE_LABEL[r] })),
          ]}
        />
      </div>
      {bom.missing.length ? (
        <p className="text-sm text-warn" data-testid="parts-missing">
          No parts rules for {bom.missing.map((m) => MISSING[m]).join(', ')}
          {p.roofType ? ` on ${ROOF_TYPE_LABEL[p.roofType].toLowerCase()} roofs` : ''}.{' '}
          <Link href={`/w/${slug}/settings/parts`} className="underline underline-offset-4">
            Set parts rules
          </Link>{' '}
          or add lines by hand.
        </p>
      ) : null}
      {bom.lines.length === 0 ? (
        <p className="text-sm text-muted">Choose a panel model and lay out panels first.</p>
      ) : (
        <table className="w-full text-sm" data-testid="parts-table">
          <caption className="sr-only">Parts list</caption>
          <thead>
            <tr className="text-left text-muted">
              <th scope="col">Item</th>
              <th scope="col">Kind</th>
              <th scope="col" className="text-right">
                Quantity
              </th>
              <th scope="col">Unit</th>
              <th scope="col">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {bom.lines.map((l) => (
              <tr key={l.key} data-line={l.key}>
                <th scope="row" className="font-normal">
                  {l.item}
                  {l.edited && l.source !== 'manual' ? (
                    <span className="text-muted"> (changed)</span>
                  ) : null}
                  {l.source === 'manual' ? <span className="text-muted"> (added)</span> : null}
                  {l.needs ? (
                    <span className="block text-xs text-warn">
                      Enter the {l.needs === 'dc_length' ? 'DC' : 'AC'} cable length in Electrical.
                    </span>
                  ) : null}
                </th>
                <td>{KIND[l.category]}</td>
                <td className="text-right">
                  <input
                    type="number"
                    step="any"
                    min={0}
                    aria-label={`Quantity of ${l.item}`}
                    className="h-12 w-24 rounded-[8px] border border-line bg-surface px-2 text-right text-base tabular-nums"
                    value={l.qty ?? ''}
                    disabled={readOnly}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (e.target.value === '' || !(v >= 0 && v <= 100000)) return;
                      if (l.source === 'manual')
                        set({
                          extra: p.extra.map((x) => (x.key === l.key ? { ...x, qty: v } : x)),
                        });
                      else set({ qty: { ...p.qty, [l.key]: v } });
                    }}
                  />
                </td>
                <td>{l.unit}</td>
                <td>
                  {!readOnly ? (
                    <Button
                      variant="ghost"
                      aria-label={`Remove ${l.item}`}
                      onClick={() =>
                        l.source === 'manual'
                          ? set({ extra: p.extra.filter((x) => x.key !== l.key) })
                          : set({ removed: [...p.removed, l.key] })
                      }
                    >
                      ×
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!readOnly && (p.removed.length || Object.keys(p.qty).length) ? (
        <button
          type="button"
          className="min-h-12 self-start text-sm underline underline-offset-4"
          onClick={() => set({ removed: [], qty: {} })}
        >
          Undo hand changes ({p.removed.length} removed, {Object.keys(p.qty).length} changed)
        </button>
      ) : null}
      {!readOnly ? (
        <div className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_6rem_auto]">
          <Input
            label="Add an item"
            value={extra.item}
            maxLength={120}
            onChange={(e) => setExtra({ ...extra, item: e.target.value })}
          />
          <NumberInput
            label="Quantity"
            step="any"
            value={extra.qty}
            onChange={(e) => setExtra({ ...extra, qty: e.target.value })}
          />
          <Input
            label="Unit"
            value={extra.unit}
            maxLength={20}
            onChange={(e) => setExtra({ ...extra, unit: e.target.value })}
          />
          <Button
            variant="secondary"
            disabled={!extra.item.trim() || !qtyOk || !extra.unit.trim() || p.extra.length >= 100}
            onClick={() => {
              set({
                extra: [
                  ...p.extra,
                  {
                    key: `manual:${Date.now().toString(36)}`,
                    item: extra.item.trim(),
                    category: 'other',
                    qty: Number(extra.qty),
                    unit: extra.unit.trim(),
                  },
                ],
              });
              setExtra({ item: '', qty: '', unit: 'pc' });
            }}
          >
            Add line
          </Button>
        </div>
      ) : null}
      <p className="text-xs text-muted">
        Quantities only. Prices come from your price list in the quote maker.
      </p>
    </section>
  );
}
