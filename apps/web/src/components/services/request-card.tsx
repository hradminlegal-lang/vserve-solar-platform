'use client';

import { Card, Input, NumberInput, formatCentavos } from '@vserve/ui';
import { useState } from 'react';
import { SubmitButton } from '@/components/submit-button';
import { answerAction } from '@/lib/services/actions';
import { WINDOW_TEXT, manilaDate, manilaTime } from '@/lib/services/format';
import { SERVICE_LABEL, type TechRequest } from '@/lib/services/types';
import { ActionForm } from './action-form';

/** A job someone picked this technician for. The address and phone come after payment. */
export function RequestCard({ r }: { r: TechRequest }) {
  const suggested =
    r.service === 'crew' && r.dayRateCentavos ? r.dayRateCentavos * r.workDays : null;
  const [price, setPrice] = useState(suggested ? String(suggested / 100) : '');
  return (
    <Card className="flex flex-col gap-2">
      <h3 className="font-bold">
        {SERVICE_LABEL[r.service]} · {r.declaredKwp} kWp
        {r.workDays > 1 ? ` · ${r.workDays} days` : ''}
      </h3>
      <p className="text-sm">
        {r.workDays > 1 ? 'Starts ' : ''}
        {manilaDate(r.visitDate)}, {WINDOW_TEXT[r.visitWindow]}
      </p>
      <p className="text-sm text-muted">
        {[r.barangay, r.city].filter(Boolean).join(', ')}
        {r.distanceKm !== null ? ` · ${r.distanceKm} km away` : ''} ·{' '}
        {r.hiredBy ? `Hired by ${r.hiredBy}` : 'Homeowner'}
      </p>
      {r.notes ? <p className="text-sm">“{r.notes}”</p> : null}
      {r.techCentavos !== null ? (
        <p className="font-bold tabular-nums">You get {formatCentavos(r.techCentavos)}</p>
      ) : null}
      {r.status === 'pending_payment' ? (
        <p role="status" className="text-sm font-bold">
          You said yes. Waiting for the customer to pay by {manilaTime(r.answerBy)}. Do not go yet.
        </p>
      ) : (
        <>
          <p className="text-sm">Answer by {manilaTime(r.answerBy)}.</p>
          <ActionForm
            action={answerAction}
            hidden={{ id: r.id, answer: 'yes' }}
            label={`Say yes to the ${r.city} job`}
          >
            {r.priceCentavos === null ? (
              <NumberInput
                name="price"
                label="Your price for the whole job"
                unit="₱"
                step="any"
                min="100"
                help={
                  Number(price) > 0
                    ? `You get about ${formatCentavos(Math.round(Number(price) * (100 - r.feePct)))} after VServe’s ${r.feePct}% fee.`
                    : `Include your travel and tools. VServe’s ${r.feePct}% fee comes out of this.`
                }
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            ) : null}
            <Input name="note" label="Message (optional)" maxLength={300} />
            <SubmitButton fullWidth>Yes, I can do it</SubmitButton>
          </ActionForm>
          <details className="rounded-[10px] border border-line p-3">
            <summary className="min-h-12 cursor-pointer content-center font-bold">
              I can’t do this job
            </summary>
            <ActionForm
              action={answerAction}
              hidden={{ id: r.id, answer: 'no' }}
              label={`Say no to the ${r.city} job`}
            >
              <Input name="note" label="Reason (optional)" maxLength={300} />
              <SubmitButton variant="secondary">Say no</SubmitButton>
            </ActionForm>
          </details>
        </>
      )}
    </Card>
  );
}
