'use client';

import { Button, Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import { useState } from 'react';
import {
  type DraftInput,
  optionLinesAction,
  reviseQuoteAction,
  saveQuoteAction,
  sendQuoteAction,
} from '@/lib/quotes/actions';
import { dateManila, peso, STATUS_LABEL } from '@/lib/quotes/format';
import { documentationItems } from '@/lib/quotes/pricing';
import {
  type Quote,
  type QuoteOption,
  type SignedVersion,
  SYSTEM_TYPE_LABEL,
  SYSTEM_TYPES,
} from '@/lib/quotes/types';
import { TextArea } from '../crm/lead/text-area';

const FLAG = {
  below_range: 'below the usual range',
  in_range: 'within the usual range',
  above_range: 'above the usual range',
} as const;
const SECTION_LABEL: Record<string, string> = {
  cover: 'Cover',
  roof: 'Roof',
  energy: 'Energy',
  savings: 'Savings',
  equipment: 'Equipment',
  price: 'Price',
  financing: 'Financing',
  company: 'Company',
  accept: 'Accept',
};

type DraftOption = DraftInput['options'][number];
const toDraft = (q: Quote): DraftInput => ({
  validUntil: q.validUntil,
  marginPct: q.marginPct,
  milestones: q.milestones,
  fields: q.fields,
  assumptions: q.assumptions,
  notes: q.notes,
  options: q.options.map((o) => ({
    position: o.position,
    name: o.name,
    designId: o.designId,
    designVersion: o.designVersion,
    systemType: o.systemType,
    lines: o.lines.map(
      ({ unitPriceCentavos: _p, lineTotalCentavos: _t, ...l }) => (void _p, void _t, l),
    ),
    discountCentavos: o.discountCentavos,
    discountReason: o.discountReason,
  })),
});
const num = (v: string) => (v.trim() === '' ? null : Number(v));
const s = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function QuoteEditor({
  slug,
  initial,
  leadName,
  signed,
  isLatest,
  canEdit,
}: {
  slug: string;
  initial: Quote;
  leadName: string;
  signed: SignedVersion[];
  isLatest: boolean;
  canEdit: boolean;
}) {
  const [quote, setQuote] = useState(initial);
  const [d, setD] = useState<DraftInput>(() => toDraft(initial));
  const [tab, setTab] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [pin, setPin] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [addVersion, setAddVersion] = useState('');
  const editable = canEdit && quote.status === 'draft';

  const set = (patch: Partial<DraftInput>) => {
    setD({ ...d, ...patch });
    setDirty(true);
  };
  const opt = d.options.find((o) => o.position === tab) ?? d.options[0]!;
  const saved: QuoteOption | undefined = quote.options.find((o) => o.position === opt.position);
  const setOpt = (patch: Partial<DraftOption>) =>
    set({ options: d.options.map((o) => (o.position === opt.position ? { ...o, ...patch } : o)) });

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const r = await saveQuoteAction(slug, quote.id, d).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    setBusy(false);
    if (!r.ok) {
      setMessage({ tone: 'bad', text: r.message });
      return false;
    }
    setQuote(r.value);
    setD(toDraft(r.value));
    setDirty(false);
    setMessage({ tone: 'good', text: 'Saved. Prices are worked out from your costs and margin.' });
    return true;
  };
  const send = async () => {
    if (dirty && !(await save())) return;
    setBusy(true);
    const r = await sendQuoteAction(slug, quote.id, pin).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    setBusy(false);
    if (!r.ok) return setMessage({ tone: 'bad', text: r.message });
    setLink(r.value.url);
    setQuote({ ...quote, status: 'sent', sentAt: new Date().toISOString() });
    setMessage({ tone: 'good', text: 'Sent. Copy the link below; it is shown only now.' });
  };
  const addOption = async () => {
    const [designId, version] = addVersion.split('|');
    if (!designId) return;
    const r = await optionLinesAction(slug, designId, Number(version));
    if (!r.ok) return setMessage({ tone: 'bad', text: r.message });
    const position = [1, 2, 3].find((p) => !d.options.some((o) => o.position === p))!;
    set({
      options: [
        ...d.options,
        {
          position,
          name: r.value.systemType === 'hybrid' ? 'Hybrid' : 'Grid-tied',
          designId,
          designVersion: Number(version),
          systemType: r.value.systemType,
          lines: r.value.lines,
          discountCentavos: 0,
          discountReason: null,
        },
      ].sort((a, b) => a.position - b.position),
    });
    setTab(position);
    setAddVersion('');
  };

  const docs = documentationItems(d.fields, opt);
  const docCount = docs.filter((x) => x.done).length;
  const milestoneSum = d.milestones.reduce((a, m) => a + m.pct, 0);
  const p = quote.proposal;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-extrabold">
          {leadName}: quote version {quote.version}
        </h1>
        <span
          className="rounded-full border border-line px-3 py-1 text-sm font-bold"
          data-testid="quote-status"
        >
          {STATUS_LABEL[quote.status]}
        </span>
        {editable ? (
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" onClick={save} disabled={busy}>
              Save
            </Button>
          </div>
        ) : canEdit && isLatest && quote.status !== 'draft' ? (
          <Button
            variant="secondary"
            className="ml-auto"
            onClick={() => reviseQuoteAction(slug, quote.id)}
          >
            Make a new version
          </Button>
        ) : null}
      </header>
      <div role="status" aria-live="polite">
        {message ? <WarningBanner tone={message.tone} title={message.text} /> : null}
        {dirty && editable ? (
          <p className="text-sm text-warn">Unsaved changes. Save to update prices.</p>
        ) : null}
      </div>

      <section
        className="grid gap-3 rounded-[10px] border border-line p-3 sm:grid-cols-3"
        aria-label="Quote terms"
      >
        <Input
          type="date"
          label="Valid until"
          value={d.validUntil}
          disabled={!editable}
          help="At most 30 days from today."
          onChange={(e) => set({ validUntil: e.target.value })}
        />
        <NumberInput
          label="Margin"
          unit="%"
          step="any"
          value={s(d.marginPct)}
          disabled={!editable}
          help="Never shown to the customer."
          onChange={(e) => {
            const v = num(e.target.value);
            if (v !== null && v >= 0 && v <= 95) set({ marginPct: v });
          }}
        />
        <p className="self-center text-sm">
          VAT: {quote.vat ? '12% added' : 'not added (not VAT-registered)'}
        </p>
      </section>

      <div className="flex flex-wrap items-end gap-2" role="tablist" aria-label="Options">
        {d.options.map((o) => (
          <Button
            key={o.position}
            role="tab"
            aria-selected={o.position === opt.position}
            variant={o.position === opt.position ? 'primary' : 'secondary'}
            onClick={() => setTab(o.position)}
          >
            Option {o.position}: {o.name}
          </Button>
        ))}
        {editable && d.options.length < 3 && signed.length ? (
          <>
            <Select
              label="Add an option from"
              value={addVersion}
              onChange={(e) => setAddVersion(e.target.value)}
              options={[
                { value: '', label: 'Choose a signed-off design' },
                ...signed.map((v) => ({
                  value: `${v.designId}|${v.version}`,
                  label: `${v.designName}, version ${v.version} (${v.kwp.toFixed(2)} kWp)`,
                })),
              ]}
            />
            <Button variant="ghost" disabled={!addVersion} onClick={addOption}>
              Add option
            </Button>
          </>
        ) : null}
      </div>

      <section
        role="tabpanel"
        aria-label={`Option ${opt.position}`}
        className="flex flex-col gap-3 rounded-[10px] border border-line p-3"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            label="Option name"
            value={opt.name}
            maxLength={60}
            disabled={!editable}
            onChange={(e) => setOpt({ name: e.target.value })}
          />
          <Select
            label="System type"
            value={opt.systemType}
            disabled={!editable}
            onChange={(e) => setOpt({ systemType: e.target.value as DraftOption['systemType'] })}
            options={SYSTEM_TYPES.map((t) => ({ value: t, label: SYSTEM_TYPE_LABEL[t] }))}
          />
          {editable && d.options.length > 1 ? (
            <Button
              variant="ghost"
              className="self-end"
              onClick={() => {
                set({ options: d.options.filter((o) => o.position !== opt.position) });
                setTab(d.options.find((o) => o.position !== opt.position)!.position);
              }}
            >
              Remove this option
            </Button>
          ) : null}
        </div>
        <table className="w-full text-sm" data-testid="quote-lines">
          <caption className="sr-only">Lines of option {opt.position}</caption>
          <thead>
            <tr className="text-left text-muted">
              <th scope="col">Item</th>
              <th scope="col" className="text-right">
                Qty
              </th>
              <th scope="col" className="text-right">
                Cost per unit (₱)
              </th>
              <th scope="col" className="text-right">
                Price per unit
              </th>
              <th scope="col" className="text-right">
                Line total
              </th>
            </tr>
          </thead>
          <tbody>
            {opt.lines.map((l, i) => {
              const sl = saved?.lines.find((x) => x.key === l.key);
              return (
                <tr key={l.key}>
                  <th scope="row" className="font-normal">
                    {l.item}
                    {l.unitCostCentavos === null ? (
                      <span className="block text-xs text-bad">Enter a cost</span>
                    ) : null}
                  </th>
                  <td className="text-right tabular-nums">
                    {l.qty} {l.unit}
                  </td>
                  <td className="text-right">
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      aria-label={`Cost per unit of ${l.item}`}
                      className="h-12 w-28 rounded-[8px] border border-line bg-surface px-2 text-right text-base tabular-nums"
                      value={l.unitCostCentavos === null ? '' : l.unitCostCentavos / 100}
                      disabled={!editable}
                      onChange={(e) => {
                        const v = num(e.target.value);
                        if (v !== null && !(v >= 0)) return;
                        setOpt({
                          lines: opt.lines.map((x, k) =>
                            k === i
                              ? { ...x, unitCostCentavos: v === null ? null : Math.round(v * 100) }
                              : x,
                          ),
                        });
                      }}
                    />
                  </td>
                  <td className="text-right tabular-nums">
                    {sl ? peso(sl.unitPriceCentavos, true) : '—'}
                  </td>
                  <td className="text-right tabular-nums">
                    {sl ? peso(sl.lineTotalCentavos) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberInput
            label="Discount before VAT"
            unit="₱"
            step="0.01"
            value={opt.discountCentavos ? String(opt.discountCentavos / 100) : ''}
            disabled={!editable}
            onChange={(e) => {
              const v = num(e.target.value);
              if (v === null || v >= 0)
                setOpt({ discountCentavos: v === null ? 0 : Math.round(v * 100) });
            }}
          />
          <Input
            label="Reason for the discount"
            value={opt.discountReason ?? ''}
            maxLength={200}
            disabled={!editable}
            onChange={(e) => setOpt({ discountReason: e.target.value })}
          />
        </div>
        {saved ? (
          <dl
            className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-[10px] bg-sunken p-3 text-sm sm:grid-cols-4"
            data-testid="quote-totals"
          >
            <dt className="text-muted">Your cost</dt>
            <dd className="tabular-nums">{peso(saved.costCentavos)}</dd>
            <dt className="text-muted">Gross profit</dt>
            <dd className="tabular-nums">{peso(saved.priceExVatCentavos - saved.costCentavos)}</dd>
            <dt className="text-muted">Price before VAT</dt>
            <dd className="tabular-nums">{peso(saved.priceExVatCentavos)}</dd>
            <dt className="text-muted">VAT</dt>
            <dd className="tabular-nums">{peso(saved.vatCentavos)}</dd>
            <dt className="font-bold">Total for the customer</dt>
            <dd className="font-bold tabular-nums" data-testid="option-total">
              {peso(saved.totalCentavos)}
            </dd>
            <dt className="text-muted">Per kWp</dt>
            <dd className="tabular-nums">
              {peso(saved.perKwpCentavos)} ({FLAG[saved.flag]})
            </dd>
            {saved.batteryCentavos ? (
              <>
                <dt className="text-muted">Battery</dt>
                <dd className="tabular-nums">{peso(saved.batteryCentavos)}</dd>
              </>
            ) : null}
            {saved.missingCosts ? (
              <p className="col-span-full text-bad">
                {saved.missingCosts} line(s) have no cost yet.
              </p>
            ) : null}
          </dl>
        ) : (
          <p className="text-sm text-muted">Save to see the prices for this option.</p>
        )}
      </section>

      <section
        className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
        aria-labelledby="ms"
      >
        <h2 id="ms" className="font-bold">
          Payment milestones
        </h2>
        {d.milestones.map((m, i) => (
          <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
            <Input
              label={`Milestone ${i + 1}`}
              value={m.label}
              disabled={!editable}
              onChange={(e) =>
                set({
                  milestones: d.milestones.map((x, k) =>
                    k === i ? { ...x, label: e.target.value } : x,
                  ),
                })
              }
            />
            <NumberInput
              label="Percent"
              unit="%"
              step="any"
              value={s(m.pct)}
              disabled={!editable}
              onChange={(e) => {
                const v = num(e.target.value);
                if (v !== null && v >= 0 && v <= 100)
                  set({ milestones: d.milestones.map((x, k) => (k === i ? { ...x, pct: v } : x)) });
              }}
            />
            {editable && d.milestones.length > 1 ? (
              <Button
                variant="ghost"
                aria-label={`Remove milestone ${i + 1}`}
                onClick={() => set({ milestones: d.milestones.filter((_, k) => k !== i) })}
              >
                ×
              </Button>
            ) : null}
          </div>
        ))}
        <p
          className={`text-sm ${Math.abs(milestoneSum - 100) > 0.001 ? 'text-bad' : 'text-muted'}`}
        >
          Together: {milestoneSum}% (must be 100%)
        </p>
        {editable && d.milestones.length < 8 ? (
          <button
            type="button"
            className="min-h-12 self-start underline underline-offset-4"
            onClick={() => set({ milestones: [...d.milestones, { label: '', pct: 0 }] })}
          >
            Add a milestone
          </button>
        ) : null}
      </section>

      <section
        className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
        aria-labelledby="std"
      >
        <h2 id="std" className="font-bold">
          Standard details{' '}
          <span className="font-normal text-muted" data-testid="doc-count">
            ({docCount} of 12 in writing)
          </span>
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Mounting system"
            value={d.fields.mounting}
            disabled={!editable}
            onChange={(e) => set({ fields: { ...d.fields, mounting: e.target.value } })}
          />
          <Input
            label="Protection and wiring"
            value={d.fields.protection}
            disabled={!editable}
            onChange={(e) => set({ fields: { ...d.fields, protection: e.target.value } })}
          />
          <NumberInput
            label="Installation days"
            step="1"
            value={s(d.fields.labourDays)}
            disabled={!editable}
            onChange={(e) => set({ fields: { ...d.fields, labourDays: num(e.target.value) } })}
          />
          <Select
            label="Permits and net-metering processing included"
            value={d.fields.permitsIncluded}
            disabled={!editable}
            onChange={(e) =>
              set({ fields: { ...d.fields, permitsIncluded: e.target.value as 'yes' | 'no' | '' } })
            }
            options={[
              { value: '', label: 'Choose' },
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No' },
            ]}
          />
          <Input
            label="Who files the permits"
            value={d.fields.permitsFiledBy}
            disabled={!editable}
            onChange={(e) => set({ fields: { ...d.fields, permitsFiledBy: e.target.value } })}
          />
          <NumberInput
            label="Panel product warranty"
            unit="years"
            step="1"
            value={s(d.fields.panelWarrantyYears)}
            disabled={!editable}
            onChange={(e) =>
              set({ fields: { ...d.fields, panelWarrantyYears: num(e.target.value) } })
            }
          />
          <Input
            label="Panel performance warranty"
            value={d.fields.panelPerformanceWarranty}
            disabled={!editable}
            onChange={(e) =>
              set({ fields: { ...d.fields, panelPerformanceWarranty: e.target.value } })
            }
          />
          <NumberInput
            label="Inverter warranty"
            unit="years"
            step="1"
            value={s(d.fields.inverterWarrantyYears)}
            disabled={!editable}
            onChange={(e) =>
              set({ fields: { ...d.fields, inverterWarrantyYears: num(e.target.value) } })
            }
          />
          <NumberInput
            label="Workmanship warranty"
            unit="years"
            step="1"
            value={s(d.fields.workmanshipWarrantyYears)}
            disabled={!editable}
            onChange={(e) =>
              set({ fields: { ...d.fields, workmanshipWarrantyYears: num(e.target.value) } })
            }
          />
        </div>
        <ul className="grid gap-x-4 text-xs sm:grid-cols-2" aria-label="Documentation items">
          {docs.map((x) => (
            <li key={x.label}>
              {x.done ? '✓ In writing: ' : '✗ Missing: '}
              {x.label}
            </li>
          ))}
        </ul>
      </section>

      <section
        className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
        aria-labelledby="as"
      >
        <h2 id="as" className="font-bold">
          Savings assumptions
        </h2>
        <p className="text-sm text-muted">Left empty, the proposal says they are not included.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberInput
            label="Upkeep per year"
            unit="₱"
            step="any"
            value={s(d.assumptions.omPhpPerYear)}
            disabled={!editable}
            onChange={(e) =>
              set({ assumptions: { ...d.assumptions, omPhpPerYear: num(e.target.value) } })
            }
          />
          <NumberInput
            label="Inverter replaced in year"
            step="1"
            value={s(d.assumptions.inverterReplaceYear)}
            disabled={!editable}
            onChange={(e) =>
              set({ assumptions: { ...d.assumptions, inverterReplaceYear: num(e.target.value) } })
            }
          />
          <NumberInput
            label="Inverter replacement"
            unit="₱"
            step="any"
            value={s(d.assumptions.inverterReplacePhp)}
            disabled={!editable}
            onChange={(e) =>
              set({ assumptions: { ...d.assumptions, inverterReplacePhp: num(e.target.value) } })
            }
          />
        </div>
        <TextArea
          label="Notes for the customer"
          value={d.notes}
          maxLength={4000}
          disabled={!editable}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </section>

      {editable ? (
        <section
          className="flex flex-wrap items-end gap-3 rounded-[10px] border border-line p-3"
          aria-label="Send"
        >
          <Input
            label="PIN for the link (optional)"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            help="4 to 6 digits. Tell the customer separately."
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
          <Button onClick={send} disabled={busy}>
            Send proposal
          </Button>
        </section>
      ) : null}

      {link ? (
        <section
          className="flex flex-col gap-2 rounded-[10px] border border-good p-3"
          aria-label="Proposal link"
        >
          <p className="font-bold">Proposal link</p>
          <p className="break-all font-mono text-sm" data-testid="proposal-link">
            {link}
          </p>
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => navigator.clipboard?.writeText(link)}
          >
            Copy link
          </Button>
        </section>
      ) : null}

      {p ? (
        <section
          className="flex flex-col gap-1 rounded-[10px] border border-line p-3 text-sm"
          aria-labelledby="pp"
          data-testid="proposal-tracking"
        >
          <h2 id="pp" className="font-bold">
            Proposal
          </h2>
          <p>
            {p.status === 'accepted'
              ? 'Accepted'
              : p.status === 'withdrawn'
                ? 'Replaced by a newer version'
                : p.status === 'expired'
                  ? 'Expired'
                  : 'Waiting for the customer'}{' '}
            · expires {dateManila(p.expiresAt)}
            {p.hasPin ? ' · PIN protected' : ''}
          </p>
          <p>
            Opened {p.opens} time{p.opens === 1 ? '' : 's'}
            {p.lastOpenedAt ? `, last on ${dateManila(p.lastOpenedAt)}` : ''} ·{' '}
            {Math.round(p.seconds / 60)} min on the page
          </p>
          {p.sections.length ? (
            <p>Read: {p.sections.map((x) => SECTION_LABEL[x] ?? x).join(', ')}</p>
          ) : null}
          {p.accepted ? (
            <p className="font-bold text-good">
              Accepted by {p.accepted.name}: option {p.accepted.option} ({p.accepted.optionName}),{' '}
              {new Date(p.accepted.at).toLocaleString('en-PH', {
                timeZone: 'Asia/Manila',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
