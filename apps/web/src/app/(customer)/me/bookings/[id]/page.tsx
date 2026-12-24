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
import { ReviewCard } from '@/components/services/review-card';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { devPayAction, payAction, pickAction } from '@/lib/services/actions';
import { WINDOW_TEXT, manilaDate, manilaTime } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { SERVICE_LABEL, STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'Booking', robots: { index: false } };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { companies } = await requireSignedIn(`/me/bookings/${id}`);
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Bookings are not switched on yet." />;
  const b = await svc.booking(id);
  if (!b || b.role !== 'customer') notFound();
  const urls = await svc.signedUrls(b.photos.map((p) => p.path));
  const s = b.status;
  const hiring = b.companyId
    ? (await companies.myCompanies()).find((c) => c.id === b.companyId)
    : undefined;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href={hiring ? `/w/${hiring.slug}/hire` : '/me/bookings'}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        {hiring ? `${hiring.name}: hired jobs` : 'All bookings'}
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

      {s === 'requested' && b.picked ? (
        <Card className="flex flex-col gap-1">
          <h2 className="font-bold">You asked {b.picked.name}</h2>
          <p className="text-sm text-muted">
            They have 24 hours to answer. You pay nothing until they say yes.
          </p>
        </Card>
      ) : null}

      {s === 'pick_again' || (s === 'pending_payment' && b.picked) ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">
            {s === 'pick_again' ? 'Pick someone else' : `${b.picked!.name} said yes`}
          </h2>
          <p className="text-sm text-muted">
            {s === 'pick_again'
              ? 'You have not paid anything for this job.'
              : 'Pay above to confirm, or choose someone else if the price is not right.'}
          </p>
          <Link
            href={`/technicians?service=${b.service}&booking=${id}`}
            className="inline-flex min-h-12 items-center justify-center rounded-[10px] border border-sun px-4 font-bold"
          >
            See other technicians
          </Link>
          {b.service !== 'crew' && b.service !== 'repair' ? (
            <ActionForm action={pickAction} hidden={{ id }}>
              <SubmitButton variant="secondary" fullWidth>
                Open it to everyone nearby
              </SubmitButton>
            </ActionForm>
          ) : null}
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

      {b.technician && (b.canReview || b.review) ? (
        <ReviewCard id={id} name={b.technician.name} review={b.review} />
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
            ...(b.workDays > 1 ? [{ label: 'Days', value: String(b.workDays) }] : []),
            { label: 'System size', value: `${b.declaredKwp} kWp` },
            {
              label: 'Price',
              value:
                b.priceCentavos !== null
                  ? formatCentavos(b.priceCentavos)
                  : s === 'quote_requested'
                    ? 'Waiting for VServe'
                    : 'The technician gives a price',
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
      {['pending_payment', 'quote_requested', 'broadcasted', 'requested', 'pick_again'].includes(
        s,
      ) ? (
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
