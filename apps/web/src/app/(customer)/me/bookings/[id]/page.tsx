import { Card, ErrorState, KeyValue, WarningBanner, formatCentavos } from '@vserve/ui';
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
import { devPayAction, payAction } from '@/lib/services/actions';
import { WINDOW_TEXT, manilaDate, manilaTime } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { SERVICE_LABEL, STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'Booking', robots: { index: false } };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSignedIn(`/me/bookings/${id}`);
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Bookings are not switched on yet." />;
  const b = await svc.booking(id);
  if (!b || b.role !== 'customer') notFound();
  const urls = await svc.signedUrls(b.photos.map((p) => p.path));
  const s = b.status;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/me/bookings"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        All bookings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">{SERVICE_LABEL[b.service]}</h1>
      <p role="status" className="rounded-lg bg-surface px-3 py-2 font-bold">
        {STATUS_TEXT[s]}
      </p>

      {s === 'pending_payment' ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">
            Pay {b.priceCentavos !== null ? formatCentavos(b.priceCentavos) : ''}
          </h2>
          {b.paymentDueAt ? (
            <p className="text-sm text-muted">
              Pay by {manilaTime(b.paymentDueAt)} or the booking is cancelled.
            </p>
          ) : null}
          <ActionForm action={payAction} hidden={{ id }}>
            <SubmitButton fullWidth>Pay online</SubmitButton>
          </ActionForm>
          {svc.devPay ? (
            <ActionForm action={devPayAction} hidden={{ id }}>
              <SubmitButton variant="secondary" fullWidth>
                Pay (test)
              </SubmitButton>
            </ActionForm>
          ) : null}
          <p className="text-xs text-muted">
            Your booking is confirmed only when PayMongo tells us the payment went through. This can
            take a minute.
          </p>
        </Card>
      ) : null}

      {s === 'awaiting_approval' ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">Is the work done?</h2>
          <p className="text-sm text-muted">
            Check the photos below. If you do nothing, it is approved automatically 48 hours after
            the technician finished.
          </p>
          <StepButton id={id} to="completed" label="Approve the work" />
          <ReportForm id={id} kinds={['issue']} title="Report a problem" />
        </Card>
      ) : null}

      {b.technician ? (
        <Card className="flex flex-col gap-1">
          <h2 className="font-bold">Your technician</h2>
          <p>{b.technician.name}</p>
          {b.technician.phone ? (
            <a
              href={`tel:${b.technician.phone}`}
              className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
            >
              Call 0{b.technician.phone.slice(3)}
            </a>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <KeyValue
          items={[
            { label: 'Visit', value: `${manilaDate(b.visitDate)}, ${WINDOW_TEXT[b.visitWindow]}` },
            { label: 'Address', value: [b.address, b.barangay, b.city].filter(Boolean).join(', ') },
            { label: 'System size', value: `${b.declaredKwp} kWp` },
            {
              label: 'Price',
              value:
                b.priceCentavos !== null ? formatCentavos(b.priceCentavos) : 'Waiting for VServe',
            },
          ]}
        />
      </Card>

      {b.refunds.map((r, i) => (
        <WarningBanner
          key={i}
          tone="good"
          title={`Refund of ${formatCentavos(r.amountCentavos)} ${r.status === 'pending' ? 'on its way' : r.status}`}
        >
          {r.reason}. Refunds reach your card or wallet in 5 to 10 working days.
        </WarningBanner>
      ))}
      {b.dispute && b.dispute.status === 'open' ? (
        <WarningBanner title="VServe is reviewing this booking">
          We will contact you on {`0${b.contactPhone.slice(3)}`}.
        </WarningBanner>
      ) : null}

      <Photos photos={b.photos} urls={urls} />

      {s === 'broadcasted' || s === 'accepted' ? (
        b.reschedules === 0 ? (
          <RescheduleForm id={id} />
        ) : null
      ) : null}
      {s === 'accepted' || s === 'en_route' || s === 'in_progress' ? (
        <ReportForm
          id={id}
          kinds={['no_show', 'issue', 'cancel_after_accept']}
          title="Report a problem or ask to cancel"
        />
      ) : null}
      {s === 'pending_payment' || s === 'quote_requested' || s === 'broadcasted' ? (
        <StepButton
          id={id}
          to="cancelled"
          variant="secondary"
          label={s === 'broadcasted' ? 'Cancel (full refund)' : 'Cancel booking'}
        />
      ) : null}

      <History items={b.history} />
    </div>
  );
}
