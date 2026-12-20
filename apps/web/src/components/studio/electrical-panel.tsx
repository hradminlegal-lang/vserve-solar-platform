'use client';

import { suggestStrings } from '@vserve/calc';
import { Button, NumberInput, Select } from '@vserve/ui';
import Link from 'next/link';
import { useState } from 'react';
import type { Content, Electrical, Equipment } from '@/lib/studio/content';
import {
  checkElectrical,
  inverterSpec,
  layoutPanelCount,
  openWarnings,
  panelSpec,
  warningText,
} from '@/lib/studio/electrical';

const num = (v: string) => (v.trim() === '' ? null : Number(v));
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

/** Step 6 of docs/design-studio.md: inverters, strings, cable runs and warnings. */
export function ElectricalPanel({
  slug,
  content,
  equipment,
  readOnly,
  onChange,
}: {
  slug: string;
  content: Content;
  equipment: Equipment;
  readOnly: boolean;
  onChange: (e: Electrical) => void;
}) {
  const e = content.electrical;
  const set = (patch: Partial<Electrical>) => onChange({ ...e, ...patch });
  const [addInv, setAddInv] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const panel = equipment.panels.find((p) => p.id === content.panelModelId) ?? null;
  const result = checkElectrical(content, equipment);
  const open = result ? openWarnings(result.warnings, content) : [];
  const inverters = e.inverterIds.map((id) => equipment.inverters.find((x) => x.id === id) ?? null);

  const suggest = () => {
    if (!panel) return;
    const total = layoutPanelCount(content);
    const units = inverters.filter((x): x is NonNullable<typeof x> => !!x);
    const share = Math.floor(total / Math.max(1, units.length));
    const strings = units.flatMap((inv, idx) =>
      suggestStrings({
        panel: panelSpec(panel),
        inverter: inverterSpec(inv),
        inverterIndex: idx,
        panels: idx === 0 ? total - share * (units.length - 1) : share,
        tMinC: e.tMinC,
        tHotC: e.tHotC,
      }),
    );
    set({ strings });
  };

  // Runs are stored only when complete; keep half-typed values in the form.
  const [draftRuns, setDraftRuns] = useState<Record<string, string>>({});
  const runField = (
    which: 'dcRun' | 'acRun',
    field: 'lengthM' | 'areaMm2',
    label: string,
    unit: string,
  ) => {
    const k = `${which}.${field}`;
    return (
      <NumberInput
        key={k}
        label={label}
        unit={unit}
        step="any"
        value={draftRuns[k] ?? str(e[which]?.[field])}
        disabled={readOnly}
        onChange={(ev) => {
          const nextDraft = { ...draftRuns, [k]: ev.target.value };
          setDraftRuns(nextDraft);
          const len = num(nextDraft[`${which}.lengthM`] ?? str(e[which]?.lengthM));
          const area = num(nextDraft[`${which}.areaMm2`] ?? str(e[which]?.areaMm2));
          const ok =
            len !== null && len >= 0 && len <= 1000 && area !== null && area > 0 && area <= 500;
          set({ [which]: ok ? { lengthM: len, areaMm2: area } : null } as Partial<Electrical>);
        }}
      />
    );
  };

  return (
    <section
      className="flex flex-col gap-4 rounded-[10px] border border-line p-3"
      aria-labelledby="electrical"
    >
      <h2 id="electrical" className="text-lg font-bold">
        Electrical
      </h2>
      {!panel ? (
        <p className="text-sm text-muted">Choose a panel model first.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-2">
            <h3 className="font-bold">Inverters and battery</h3>
            {equipment.inverters.length === 0 ? (
              <p className="text-sm text-muted">
                No inverters yet.{' '}
                <Link href={`/w/${slug}/designs/panels`} className="underline underline-offset-4">
                  Add one to the catalogue
                </Link>
                .
              </p>
            ) : null}
            <ul className="flex flex-col gap-1 text-sm" aria-label="Inverters">
              {inverters.map((inv, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span>
                    {i + 1}.{' '}
                    {inv
                      ? `${inv.brand} ${inv.model} (${inv.specs.ac_kw} kW, ${inv.specs.mppt_count} MPPT)`
                      : 'Removed from catalogue'}
                  </span>
                  {!readOnly ? (
                    <Button
                      variant="ghost"
                      aria-label={`Remove inverter ${i + 1}`}
                      onClick={() =>
                        set({
                          inverterIds: e.inverterIds.filter((_, k) => k !== i),
                          strings: e.strings
                            .filter((s) => s.inverter !== i)
                            .map((s) => (s.inverter > i ? { ...s, inverter: s.inverter - 1 } : s)),
                        })
                      }
                    >
                      Remove
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            {!readOnly && equipment.inverters.length ? (
              <div className="flex items-end gap-2">
                <Select
                  label="Add an inverter"
                  value={addInv}
                  onChange={(ev) => setAddInv(ev.target.value)}
                  options={[
                    { value: '', label: 'Choose' },
                    ...equipment.inverters.map((x) => ({
                      value: x.id,
                      label: `${x.brand} ${x.model} (${x.specs.ac_kw} kW, ${x.specs.type === 'hybrid' ? 'hybrid' : 'grid-tied'})`,
                    })),
                  ]}
                />
                <Button
                  variant="secondary"
                  disabled={!addInv || e.inverterIds.length >= 10}
                  onClick={() => {
                    set({ inverterIds: [...e.inverterIds, addInv] });
                    setAddInv('');
                  }}
                >
                  Add
                </Button>
              </div>
            ) : null}
            <Select
              label="Battery"
              value={e.batteryId ?? ''}
              disabled={readOnly}
              onChange={(ev) => set({ batteryId: ev.target.value || null })}
              options={[
                { value: '', label: 'No battery' },
                ...equipment.batteries.map((b) => ({
                  value: b.id,
                  label: `${b.brand} ${b.model} (${b.specs.usable_kwh} kWh)`,
                })),
              ]}
            />
            {result ? (
              <dl className="grid grid-cols-2 gap-x-2 text-sm" data-testid="electrical-summary">
                <dt className="text-muted">Array</dt>
                <dd className="tabular-nums">{result.arrayKwp.toFixed(2)} kWp</dd>
                <dt className="text-muted">Inverter AC</dt>
                <dd className="tabular-nums">{result.acKw.toFixed(2)} kW</dd>
                <dt className="text-muted">DC/AC ratio</dt>
                <dd className="tabular-nums">
                  {result.ratio === null ? '—' : result.ratio.toFixed(2)}
                </dd>
                <dt className="text-muted">Highest string voltage (cold)</dt>
                <dd className="tabular-nums">
                  {result.maxDcVoltageV === null ? '—' : `${Math.round(result.maxDcVoltageV)} V`}
                </dd>
                <dt className="text-muted">AC current</dt>
                <dd className="tabular-nums">
                  {result.acCurrentA === null ? '—' : `${result.acCurrentA.toFixed(1)} A`}
                </dd>
              </dl>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="font-bold">Site and cables</h3>
            <div className="grid grid-cols-2 gap-2">
              <NumberInput
                label="Lowest air temperature"
                unit="°C"
                step="any"
                value={str(e.tMinC)}
                disabled={readOnly}
                onChange={(ev) => set({ tMinC: num(ev.target.value) })}
              />
              <NumberInput
                label="Hottest cell temperature"
                unit="°C"
                step="any"
                value={str(e.tHotC)}
                disabled={readOnly}
                onChange={(ev) => set({ tHotC: num(ev.target.value) })}
              />
              {runField('dcRun', 'lengthM', 'DC cable length', 'm')}
              {runField('dcRun', 'areaMm2', 'DC cable size', 'mm²')}
              {runField('acRun', 'lengthM', 'AC cable length', 'm')}
              {runField('acRun', 'areaMm2', 'AC cable size', 'mm²')}
              <NumberInput
                label="DC drop target"
                unit="%"
                step="any"
                value={str(e.dropTargetDcPct)}
                disabled={readOnly}
                onChange={(ev) => set({ dropTargetDcPct: num(ev.target.value) })}
              />
              <NumberInput
                label="AC drop target"
                unit="%"
                step="any"
                value={str(e.dropTargetAcPct)}
                disabled={readOnly}
                onChange={(ev) => set({ dropTargetAcPct: num(ev.target.value) })}
              />
            </div>
            <p className="text-xs text-muted">
              Use the site survey&apos;s cable route and the design limits your engineer works to.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="font-bold">Strings</h3>
            {!readOnly ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={suggest}
                  disabled={!inverters.some(Boolean) || e.tMinC === null || e.tHotC === null}
                >
                  Suggest strings
                </Button>
                <Button
                  variant="ghost"
                  disabled={!e.inverterIds.length || e.strings.length >= 100}
                  onClick={() =>
                    set({
                      strings: [
                        ...e.strings,
                        { inverter: 0, mppt: 0, panelsInSeries: 1, parallel: 1 },
                      ],
                    })
                  }
                >
                  Add a string row
                </Button>
              </div>
            ) : null}
            {e.strings.length ? (
              <table className="w-full text-sm">
                <caption className="sr-only">Strings per MPPT</caption>
                <thead>
                  <tr className="text-left text-muted">
                    <th scope="col">Inverter</th>
                    <th scope="col">MPPT</th>
                    <th scope="col">In series</th>
                    <th scope="col">Parallel</th>
                    <th scope="col">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {e.strings.map((g, i) => {
                    const upd = (patch: Partial<typeof g>) =>
                      set({ strings: e.strings.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
                    const field = (
                      k: 'inverter' | 'mppt' | 'panelsInSeries' | 'parallel',
                      label: string,
                      offset: number,
                      min: number,
                      max: number,
                    ) => (
                      <td>
                        <input
                          type="number"
                          inputMode="numeric"
                          aria-label={`Row ${i + 1}: ${label}`}
                          className="h-12 w-16 rounded-[8px] border border-line bg-surface px-2 text-base"
                          min={min + offset}
                          max={max + offset}
                          value={g[k] + offset}
                          disabled={readOnly}
                          onChange={(ev) => {
                            const v = Math.round(Number(ev.target.value)) - offset;
                            if (Number.isFinite(v) && v >= min && v <= max)
                              upd({ [k]: v } as Partial<typeof g>);
                          }}
                        />
                      </td>
                    );
                    return (
                      <tr key={i}>
                        {field('inverter', 'inverter', 1, 0, 9)}
                        {field('mppt', 'MPPT', 1, 0, 19)}
                        {field('panelsInSeries', 'panels in series', 0, 1, 60)}
                        {field('parallel', 'strings in parallel', 0, 1, 10)}
                        <td>
                          {!readOnly ? (
                            <Button
                              variant="ghost"
                              aria-label={`Remove row ${i + 1}`}
                              onClick={() => set({ strings: e.strings.filter((_, k) => k !== i) })}
                            >
                              ×
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-muted">No strings yet.</p>
            )}
            {result?.mppts.length ? (
              <ul className="text-xs text-muted">
                {result.mppts.map((m, i) => (
                  <li key={i}>
                    Inverter {m.inverter + 1}, MPPT {m.mppt + 1}: {m.panelsInSeries} × {m.parallel}
                    {m.minPanels !== null ? ` (fits ${m.minPanels}–${m.maxPanels} in series)` : ''}
                    {m.fuse.required ? `; string fuses ${m.fuse.ratingA ?? '?'} A` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      )}

      {result ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          <h3 className="font-bold">
            Warnings{' '}
            <span className="font-normal text-muted" data-testid="open-warnings">
              ({open.length} open, {result.warnings.length} in all)
            </span>
          </h3>
          {result.warnings.length === 0 ? (
            <p className="text-sm text-good">No warnings.</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Electrical warnings">
              {result.warnings.map((w) => {
                const ov = e.overrides.find((o) => o.key === w.key);
                const done = !!ov && ov.reason.trim().length >= 10;
                return (
                  <li
                    key={w.key}
                    className={`rounded-[8px] border p-2 text-sm ${done ? 'border-line' : 'border-bad'}`}
                  >
                    <p>
                      <strong>{done ? 'Overridden: ' : 'Fix: '}</strong>
                      {warningText(w)}
                    </p>
                    {done ? (
                      <p className="text-muted">
                        Reason: {ov.reason}
                        {ov.by ? ` (${ov.by})` : ''}{' '}
                        {!readOnly ? (
                          <button
                            type="button"
                            className="min-h-12 underline underline-offset-4"
                            onClick={() =>
                              set({ overrides: e.overrides.filter((o) => o.key !== w.key) })
                            }
                          >
                            Remove override
                          </button>
                        ) : null}
                      </p>
                    ) : !readOnly ? (
                      <div className="mt-1 flex flex-wrap items-end gap-2">
                        <label className="flex grow flex-col gap-1">
                          <span>Reason to override (at least 10 characters)</span>
                          <input
                            className="h-12 rounded-[8px] border border-line bg-surface px-2 text-base"
                            value={reasons[w.key] ?? ''}
                            maxLength={500}
                            onChange={(ev) => setReasons({ ...reasons, [w.key]: ev.target.value })}
                          />
                        </label>
                        <Button
                          variant="secondary"
                          disabled={(reasons[w.key] ?? '').trim().length < 10}
                          onClick={() =>
                            set({
                              overrides: [
                                ...e.overrides.filter((o) => o.key !== w.key),
                                { key: w.key, reason: reasons[w.key]!.trim(), by: '', at: '' },
                              ],
                            })
                          }
                        >
                          Override
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
      <p className="text-xs text-muted">
        Checks use the datasheet values in the catalogue; the engineer confirms them (see the note
        above).
      </p>
    </section>
  );
}
