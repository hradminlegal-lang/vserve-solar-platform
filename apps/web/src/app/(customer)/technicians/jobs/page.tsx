import { Card, EmptyState, ErrorState, WarningBanner, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { StepButton } from '@/components/services/booking-parts';
import { RequestCard } from '@/components/services/request-card';
import { requireSignedIn } from '@/lib/companies/guard';
import { WINDOW_TEXT, manilaDate } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { SERVICE_LABEL, STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'Jobs', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function JobsPage() {
  await requireSignedIn('/technicians/jobs');
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Jobs are not switched on yet." />;
  const t = await svc.myTechnician();
  if (!t || t.status !== 'approved') {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Jobs</h1>
        <EmptyState
          title="You cannot take jobs yet"
          body="VServe has to approve your application first."
          action={
            <Link
              href="/technicians/apply"
              className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
            >
              {t ? 'See your application' : 'Apply now'}
            </Link>
          }
        />
      </div>
    );
  }
  const [open, mine, asked] = await Promise.all([svc.openJobs(), svc.myJobs(), svc.requests()]);
  const active = mine.filter((j) => !['completed', 'cancelled'].includes(j.status));
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Jobs</h1>
      <Link
        href="/technicians/reviews"
        className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
      >
        Your reviews
      </Link>

      {!t.listing.listed ? (
        <WarningBanner title="Customers cannot pick you yet">
          <Link href="/technicians/apply" className="font-bold underline underline-offset-4">
            Turn on your public profile
          </Link>
        </WarningBanner>
      ) : null}

      <section aria-labelledby="asked-h" className="flex flex-col gap-2">
        <h2 id="asked-h" className="font-bold">
          They picked you
        </h2>
        {asked.length === 0 ? (
          <p className="text-sm text-muted">No requests now.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {asked.map((r) => (
              <li key={r.id}>
                <RequestCard r={r} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="mine-h" className="flex flex-col gap-2">
        <h2 id="mine-h" className="font-bold">
          My jobs
        </h2>
        {active.length === 0 ? (
          <p className="text-sm text-muted">No jobs in progress.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {active.map((j) => (
              <li key={j.id}>
                <Card className="flex flex-col gap-1">
                  <Link
                    href={`/technicians/jobs/${j.id}`}
                    className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                  >
                    {SERVICE_LABEL[j.service]} · {manilaDate(j.visitDate)}
                  </Link>
                  <p className="text-sm">{STATUS_TEXT[j.status]}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="open-h" className="flex flex-col gap-2">
        <h2 id="open-h" className="font-bold">
          Open jobs near you
        </h2>
        {open.length === 0 ? (
          <EmptyState
            title="No open jobs right now"
            body="New paid jobs within your area show here. Check again later."
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {open.map((j) => (
              <li key={j.id}>
                <Card className="flex flex-col gap-2">
                  <h3 className="font-bold">
                    {SERVICE_LABEL[j.service]} · {j.declaredKwp} kWp
                  </h3>
                  <p className="text-sm">
                    {manilaDate(j.visitDate)}, {WINDOW_TEXT[j.visitWindow]}
                  </p>
                  <p className="text-sm text-muted">
                    {[j.barangay, j.city].filter(Boolean).join(', ')} · {j.distanceKm} km away
                  </p>
                  <p className="font-bold tabular-nums">
                    You get {formatCentavos(j.payoutCentavos)}
                  </p>
                  <StepButton id={j.id} to="accepted" label="Accept job" />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
