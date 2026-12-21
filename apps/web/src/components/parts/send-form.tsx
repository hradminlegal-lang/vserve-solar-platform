'use client';

import { Checkbox, Input } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { sendRfqAction } from '@/lib/parts/actions';
import type { DirectoryEntry } from '@/lib/parts/types';

const LEVEL: Record<string, string> = {
  unverified: 'Not verified',
  basic: 'Basic',
  verified: 'Verified',
  pro: 'Pro',
};

function metricsText(e: DirectoryEntry) {
  const m = e.metrics;
  if (!m.invites) return 'New on VServe Solar';
  return [
    m.responseHours !== null ? `answers in ${m.responseHours} h on average` : null,
    m.awardPct !== null ? `${m.awardPct}% of quotes won` : null,
    m.onTimePct !== null ? `${m.onTimePct}% delivered on time` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Choose 2–8 suppliers and a deadline. Suggested ones (verified, region, brands) come first. */
export function SendForm({
  company,
  rfqId,
  directory,
  defaultDeadline,
  minDeadline,
}: {
  company: string;
  rfqId: string;
  directory: DirectoryEntry[];
  defaultDeadline: string;
  minDeadline: string;
}) {
  return (
    <ActionForm action={sendRfqAction} hidden={{ company, rfqId }} label="Send to suppliers">
      {(v) => {
        const chosen = new Set(
          v.suppliers !== undefined
            ? v.suppliers.split(',')
            : directory
                .filter((d) => d.suggested)
                .slice(0, 8)
                .map((d) => d.companyId),
        );
        return (
          <>
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 font-bold">Suppliers (choose 2 to 8)</legend>
              {directory.map((d) => (
                <div key={d.companyId} className="rounded-[10px] border border-line px-3 py-1">
                  <Checkbox
                    name="suppliers"
                    value={d.companyId}
                    key={`${d.companyId}-${v.suppliers ?? ''}`}
                    defaultChecked={chosen.has(d.companyId)}
                    label={`${d.name}${d.suggested ? ' (suggested)' : ''}`}
                  />
                  <p className="pb-2 text-xs text-muted">
                    {LEVEL[d.verificationLevel] ?? d.verificationLevel} ·{' '}
                    {d.coversRegion ? 'serves this region' : 'outside its regions'}
                    {d.brands.length ? ` · sells ${d.brands.join(', ')}` : ''} · {metricsText(d)}
                  </p>
                </div>
              ))}
            </fieldset>
            <Input
              key={`d-${v.deadline ?? ''}`}
              name="deadline"
              type="datetime-local"
              label="Answer by (Manila time)"
              min={minDeadline}
              defaultValue={v.deadline ?? defaultDeadline}
              required
            />
            <p className="text-xs text-muted">
              Suppliers get an email and a reminder 12 hours before the deadline.
            </p>
            <SubmitButton>Send to suppliers</SubmitButton>
          </>
        );
      }}
    </ActionForm>
  );
}
