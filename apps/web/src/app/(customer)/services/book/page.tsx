import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BookingForm } from '@/components/services/booking-form';
import { requireSignedIn } from '@/lib/companies/guard';
import { visitRange } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { getSystemService } from '@/lib/systems/service';
import { CATEGORY } from '@/lib/systems/types';
import { HOME_SERVICES, SERVICES, type Service } from '@/lib/services/types';

export const metadata = { title: 'Book a service', robots: { index: false } };

const UUID = /^[0-9a-f-]{36}$/;

export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{
    service?: string;
    ticket?: string;
    technician?: string;
    company?: string;
  }>;
}) {
  const { service: raw, ticket: ticketId, technician: techId, company: slug } = await searchParams;
  const service: Service = (SERVICES as readonly string[]).includes(raw ?? '')
    ? (raw as Service)
    : 'cleaning';
  // Other work has no fixed price, so technicians send theirs in the marketplace.
  if (service !== 'cleaning' && !techId && !ticketId)
    redirect(
      `/market/post?${new URLSearchParams({ service, ...(slug ? { company: slug } : {}) })}`,
    );
  const { account, companies } = await requireSignedIn(
    `/services/book?${new URLSearchParams({
      service,
      ...(ticketId ? { ticket: ticketId } : {}),
      ...(techId ? { technician: techId } : {}),
      ...(slug ? { company: slug } : {}),
    })}`,
  );
  const svc = getMarketService();
  if (!svc) {
    return <EmptyState title="Bookings are not switched on yet" body="Check back soon." />;
  }
  const tech = UUID.test(techId ?? '') ? (await svc.directory({ id: techId! }))[0] : undefined;
  const hiring = slug
    ? (await companies.myCompanies()).find(
        (c) => c.slug === slug && (c.role === 'owner' || c.role === 'admin'),
      )
    : undefined;
  const pickLink = `/technicians${slug ? `?company=${slug}` : ''}`;
  if (
    (techId && !tech) ||
    (slug && !hiring) ||
    (tech && !hiring && !tech.work.some((w) => HOME_SERVICES.includes(w)))
  )
    return (
      <EmptyState
        title={slug && !hiring ? 'You cannot hire for this company' : 'Pick another technician'}
        body={
          slug && !hiring
            ? 'Only the company owner or an admin can hire.'
            : tech
              ? `${tech.name} works for solar companies only.`
              : 'This technician is not taking requests now.'
        }
        action={
          <Link className="font-bold underline underline-offset-4" href={pickLink}>
            See technicians
          </Link>
        }
      />
    );
  const systems = getSystemService();
  const ticket = /^[0-9a-f-]{36}$/.test(ticketId ?? '') ? await systems?.ticket(ticketId!) : null;
  const system = ticket?.side === 'owner' ? await systems!.detail(ticket.recordId) : null;
  const { min, max } = visitRange();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">
        {tech ? `Ask ${tech.name}` : 'Book a service'}
      </h1>
      {hiring ? <p className="font-bold">Hiring for {hiring.name}</p> : null}
      <p className="text-sm text-muted">
        {tech
          ? 'They answer within 24 hours. You pay only after they say yes and you see the price.'
          : service === 'cleaning'
            ? 'You see the price before you pay.'
            : 'VServe prices inspections and diagnostics by hand. You pay only after you see the price.'}
      </p>
      <BookingForm
        service={service}
        technician={tech ? { id: tech.id, name: tech.name, work: tech.work } : undefined}
        company={hiring ? { id: hiring.id, name: hiring.name } : undefined}
        phone={account.phone ? `0${account.phone.slice(3)}` : ''}
        minDate={min}
        maxDate={max}
        request={
          ticket && system
            ? {
                id: ticket.id,
                kwp: system.kwp > 0 ? String(system.kwp) : '',
                address: system.address ?? '',
                city: system.city ?? '',
                notes: [
                  `${CATEGORY[ticket.category]}: ${ticket.description}`,
                  ticket.errorCode ? `Error code: ${ticket.errorCode}` : '',
                ]
                  .filter(Boolean)
                  .join('\n')
                  .slice(0, 1000),
              }
            : undefined
        }
      />
    </div>
  );
}
