'use client';

import { Button, Checkbox, Chip, Input, NumberInput, WarningBanner } from '@vserve/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CONFIRM_BELOW, type Field, needsConfirmation } from '@fn/read-bill/bill';
import type { BillReading } from '@/lib/crm/detail-types';
import { applyBillAction, readBillAction } from '@/lib/crm/lead-actions';

const NAMES: Record<Field, string> = {
  utility: 'Utility',
  period: 'Billing period',
  kwh: 'kWh used',
  amount: 'Amount due',
  rate: 'Rate per kWh',
  account: 'Account (last 4)',
};

/**
 * Reads an uploaded bill. Values the reader is unsure of (under 80% confidence) must be checked
 * against the bill by a person before anything is saved.
 */
export function BillReader({
  slug,
  leadId,
  fileId,
  fileName,
}: {
  slug: string;
  leadId: string;
  fileId: string;
  fileName: string;
}) {
  const router = useRouter();
  const [reading, setReading] = useState<BillReading | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<Field>>(new Set());
  const [values, setValues] = useState({ utility: '', kwh: '', amountPhp: '' });
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const read = () =>
    start(async () => {
      setError(null);
      setSaved(false);
      const res = await readBillAction({ leadId, fileId });
      if (!res.ok) return setError(res.message);
      setReading(res.reading);
      setLeft(res.readsLeftToday);
      setChecked(new Set());
      setValues({
        utility: res.reading.utility ?? '',
        kwh: res.reading.kwh?.toString() ?? '',
        amountPhp: res.reading.amountPhp?.toString() ?? '',
      });
      router.refresh();
    });

  const unsure = reading ? needsConfirmation(reading) : [];
  const ready = unsure.every((f) => checked.has(f));

  const save = () =>
    start(async () => {
      const res = await applyBillAction({ slug, leadId, ...values });
      if (!res.ok) return setError(res.message ?? 'Could not save.');
      setSaved(true);
      setReading(null);
      router.refresh();
    });

  const flag = (f: Field) =>
    reading && reading.confidence[f] > 0 && reading.confidence[f] < CONFIRM_BELOW ? (
      <Chip tone="warn">Check this</Chip>
    ) : reading && reading.confidence[f] === 0 ? (
      <Chip tone="neutral">Not found</Chip>
    ) : null;

  return (
    <div className="flex flex-col gap-3">
      {!reading ? (
        <Button
          variant="secondary"
          onClick={read}
          loading={pending}
          aria-label={`Read bill ${fileName}`}
        >
          Read bill
        </Button>
      ) : null}
      {error ? <WarningBanner tone="bad" title={error} /> : null}
      {saved ? <WarningBanner tone="good" title="Bill values saved to the lead." /> : null}
      {reading ? (
        <div
          className="flex flex-col gap-3 rounded-[10px] border border-line p-3"
          aria-label="Bill reading"
        >
          <p className="text-sm text-muted">
            Read by AI. Check the values against the bill before saving.
            {left !== null ? ` ${left} read${left === 1 ? '' : 's'} left today for this lead.` : ''}
          </p>
          <div className="flex items-center gap-2">{flag('utility')}</div>
          <Input
            label="Utility"
            value={values.utility}
            onChange={(e) => setValues({ ...values, utility: e.target.value })}
          />
          <div className="flex items-center gap-2">{flag('kwh')}</div>
          <NumberInput
            label="kWh used"
            step="any"
            value={values.kwh}
            onChange={(e) => setValues({ ...values, kwh: e.target.value })}
          />
          <div className="flex items-center gap-2">{flag('amount')}</div>
          <NumberInput
            label="Amount due"
            unit="₱"
            step="any"
            value={values.amountPhp}
            onChange={(e) => setValues({ ...values, amountPhp: e.target.value })}
          />
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">{NAMES.period}</dt>
            <dd className="flex flex-wrap gap-1">
              {reading.periodStart && reading.periodEnd
                ? `${reading.periodStart} to ${reading.periodEnd}`
                : '—'}{' '}
              {flag('period')}
            </dd>
            <dt className="text-muted">{NAMES.rate}</dt>
            <dd className="flex flex-wrap gap-1">
              {reading.ratePhpPerKwh !== null ? `₱${reading.ratePhpPerKwh.toFixed(2)}` : '—'}{' '}
              {flag('rate')}
            </dd>
            <dt className="text-muted">{NAMES.account}</dt>
            <dd className="flex flex-wrap gap-1">
              {reading.accountLast4 ? `•••• ${reading.accountLast4}` : '—'} {flag('account')}
            </dd>
          </dl>
          {unsure.length ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-bold">
                Confirm what the reader was unsure of
              </legend>
              {unsure.map((f) => (
                <Checkbox
                  key={f}
                  label={`I checked the ${NAMES[f].toLowerCase()} on the bill`}
                  checked={checked.has(f)}
                  onChange={(e) => {
                    const next = new Set(checked);
                    if (e.target.checked) next.add(f);
                    else next.delete(f);
                    setChecked(next);
                  }}
                />
              ))}
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} loading={pending} disabled={!ready}>
              Save to lead
            </Button>
            <Button variant="ghost" onClick={() => setReading(null)}>
              Discard
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
