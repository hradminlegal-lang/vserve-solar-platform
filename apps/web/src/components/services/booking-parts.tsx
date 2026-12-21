import { Card, Input, Select } from '@vserve/ui';
import Image from 'next/image';
import { SubmitButton } from '@/components/submit-button';
import { TextArea } from '@/components/crm/lead/text-area';
import { rescheduleAction, stepAction } from '@/lib/services/actions';
import { manilaTime, visitRange } from '@/lib/services/format';
import {
  type BookingDetail,
  DISPUTE_TEXT,
  type DisputeKind,
  STATUS_TEXT,
  type BookingStatus,
} from '@/lib/services/types';
import { ActionForm } from './action-form';

/** One button that moves the booking to the next status (checked again by the database). */
export function StepButton({
  id,
  to,
  label,
  variant = 'primary',
}: {
  id: string;
  to: BookingStatus;
  label: string;
  variant?: 'primary' | 'secondary';
}) {
  return (
    <ActionForm action={stepAction} hidden={{ id, to }}>
      <SubmitButton variant={variant} fullWidth>
        {label}
      </SubmitButton>
    </ActionForm>
  );
}

export function ReportForm({
  id,
  kinds,
  title,
}: {
  id: string;
  kinds: DisputeKind[];
  title: string;
}) {
  return (
    <details className="rounded-[10px] border border-line p-3">
      <summary className="min-h-12 cursor-pointer content-center font-bold">{title}</summary>
      <ActionForm action={stepAction} hidden={{ id, to: 'disputed' }} label={title}>
        <Select
          name="kind"
          label="What happened?"
          options={kinds.map((k) => ({ value: k, label: DISPUTE_TEXT[k] }))}
        />
        <TextArea name="note" label="Tell VServe more" maxLength={1000} required />
        <p className="text-xs text-muted">
          VServe reviews it, usually within 1 working day. Payment stays on hold meanwhile.
        </p>
        <SubmitButton variant="secondary">Send to VServe</SubmitButton>
      </ActionForm>
    </details>
  );
}

export function RescheduleForm({ id }: { id: string }) {
  const { min, max } = visitRange();
  return (
    <details className="rounded-[10px] border border-line p-3">
      <summary className="min-h-12 cursor-pointer content-center font-bold">
        Change the date (once)
      </summary>
      <ActionForm action={rescheduleAction} hidden={{ id }} label="Change the date">
        <Input name="date" type="date" label="New date" min={min} max={max} required />
        <Select
          name="window"
          label="Time"
          options={[
            { value: 'morning', label: 'Morning (8 am to 12 nn)' },
            { value: 'afternoon', label: 'Afternoon (1 pm to 5 pm)' },
          ]}
        />
        <SubmitButton variant="secondary">Save new date</SubmitButton>
      </ActionForm>
    </details>
  );
}

export function History({ items }: { items: BookingDetail['history'] }) {
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-bold">History</h2>
      <ol className="flex flex-col gap-2 text-sm">
        {items.map((h, i) => (
          <li key={i} className="border-l-2 border-line pl-3">
            <p className="font-bold">{STATUS_TEXT[h.to as BookingStatus] ?? h.to}</p>
            <p className="text-muted">
              {manilaTime(h.at)}
              {h.note ? ` · ${h.note}` : ''}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function Photos({
  photos,
  urls,
}: {
  photos: BookingDetail['photos'];
  urls: Record<string, string>;
}) {
  if (photos.length === 0) return null;
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-bold">Photos</h2>
      {(['before', 'after'] as const).map((k) => {
        const list = photos.filter((p) => p.kind === k);
        return list.length ? (
          <div key={k} className="flex flex-col gap-1">
            <h3 className="text-sm font-bold">
              {k === 'before' ? 'Before' : 'After'} ({list.length})
            </h3>
            <ul className="grid grid-cols-3 gap-2">
              {list.map((p, i) => (
                <li key={p.path}>
                  {urls[p.path] ? (
                    <Image
                      src={urls[p.path]!}
                      alt={`${k === 'before' ? 'Before' : 'After'} photo ${i + 1}`}
                      width={160}
                      height={160}
                      unoptimized
                      className="aspect-square w-full rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex aspect-square items-center justify-center rounded-lg bg-bg text-xs text-muted">
                      Photo {i + 1}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
    </Card>
  );
}
