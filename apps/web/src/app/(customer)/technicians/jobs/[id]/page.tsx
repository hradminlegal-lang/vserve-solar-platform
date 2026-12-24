import {
  Card,
  Checkbox,
  ErrorState,
  Input,
  KeyValue,
  WarningBanner,
  formatCentavos,
} from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/services/action-form';
import {
  History,
  Photos,
  RescheduleForm,
  ReportForm,
  StepButton,
} from '@/components/services/booking-parts';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { checklistAction, photoAction } from '@/lib/services/actions';
import { WINDOW_TEXT, manilaDate } from '@/lib/services/format';
import { getSystemService } from '@/lib/systems/service';
import { getMarketService } from '@/lib/services/service';
import { checklistFor, SERVICE_LABEL, STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'Job', robots: { index: false } };

function PhotoForm({ id, kind, count }: { id: string; kind: 'before' | 'after'; count: number }) {
  return (
    <ActionForm action={photoAction} hidden={{ id, kind }} label={`${kind} photos`}>
      <Input
        name="photos"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        multiple
        label={
          kind === 'before'
            ? 'Photos before you start (at least 2)'
            : 'Photos when you finish (at least 2)'
        }
        help={`${count} added so far.`}
      />
      <SubmitButton variant="secondary">Add photos</SubmitButton>
    </ActionForm>
  );
}

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSignedIn(`/technicians/jobs/${id}`);
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Jobs are not switched on yet." />;
  const b = await svc.booking(id);
  if (!b || b.role !== 'technician') notFound();
  const request = await getSystemService()?.ticketForBooking(id);
  const urls = await svc.signedUrls(b.photos.map((p) => p.path));
  const before = b.photos.filter((p) => p.kind === 'before').length;
  const after = b.photos.filter((p) => p.kind === 'after').length;
  const s = b.status;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/technicians/jobs"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        All jobs
      </Link>
      <h1 className="font-display text-2xl font-extrabold">{SERVICE_LABEL[b.service]}</h1>
      <p role="status" className="rounded-lg bg-surface px-3 py-2 font-bold">
        {STATUS_TEXT[s]}
      </p>

      {request ? (
        <Link
          href={`/service-requests/${request}`}
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Service request: problem, system record, and where you write the work
        </Link>
      ) : null}
      <Card className="flex flex-col gap-2">
        <KeyValue
          items={[
            { label: 'Visit', value: `${manilaDate(b.visitDate)}, ${WINDOW_TEXT[b.visitWindow]}` },
            {
              label: 'Address',
              value: [b.address, b.barangay, b.city, b.province].filter(Boolean).join(', '),
            },
            ...(b.workDays > 1 ? [{ label: 'Days', value: String(b.workDays) }] : []),
            { label: 'System size', value: `${b.declaredKwp} kWp` },
            {
              label: 'You get',
              value: b.techCentavos !== null ? formatCentavos(b.techCentavos) : '',
            },
          ]}
        />
        <a
          href={`tel:${b.contactPhone}`}
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Call the customer: 0{b.contactPhone.slice(3)}
        </a>
        {b.notes ? <p className="text-sm">Customer notes: {b.notes}</p> : null}
      </Card>

      {s === 'accepted' ? <StepButton id={id} to="en_route" label="I’m on my way" /> : null}

      {s === 'en_route' ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">1. Before you start</h2>
          <PhotoForm id={id} kind="before" count={before} />
          <StepButton id={id} to="in_progress" label="Start work" />
        </Card>
      ) : null}

      {s === 'in_progress' ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">2. When you finish</h2>
          <PhotoForm id={id} kind="after" count={after} />
          <ActionForm action={checklistAction} hidden={{ id }} label="Checklist">
            <fieldset className="flex flex-col">
              <legend className="font-bold">Checklist</legend>
              {checklistFor(b.service).map((c) => (
                <Checkbox
                  key={c.key}
                  name={c.key}
                  label={c.label}
                  defaultChecked={Boolean(b.checklist[c.key])}
                />
              ))}
            </fieldset>
            <SubmitButton variant="secondary">Save checklist</SubmitButton>
          </ActionForm>
          <StepButton id={id} to="awaiting_approval" label="Ask the customer to approve" />
        </Card>
      ) : null}

      {s === 'awaiting_approval' ? (
        <WarningBanner tone="good" title="Waiting for the customer to approve.">
          It is approved automatically after 48 hours. You are paid after approval.
        </WarningBanner>
      ) : null}

      <Photos photos={b.photos} urls={urls} />
      {s === 'accepted' && b.reschedules === 0 ? <RescheduleForm id={id} /> : null}
      {s === 'accepted' || s === 'en_route' || s === 'in_progress' ? (
        <ReportForm
          id={id}
          kinds={['unable_to_perform', 'unsafe_roof', 'system_bigger']}
          title="Cannot do the job"
        />
      ) : null}
      <History items={b.history} />
    </div>
  );
}
