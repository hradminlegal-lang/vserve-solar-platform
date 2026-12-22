import { EmptyState } from '@vserve/ui';
import { BookingForm } from '@/components/services/booking-form';
import { requireSignedIn } from '@/lib/companies/guard';
import { visitRange } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { getSystemService } from '@/lib/systems/service';
import { CATEGORY } from '@/lib/systems/types';
import { SERVICES, type Service } from '@/lib/services/types';

export const metadata = { title: 'Book a service', robots: { index: false } };

export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string; ticket?: string }>;
}) {
  const { service: raw, ticket: ticketId } = await searchParams;
  const service: Service = (SERVICES as readonly string[]).includes(raw ?? '')
    ? (raw as Service)
    : 'cleaning';
  const { account } = await requireSignedIn(
    `/services/book?${new URLSearchParams({ service, ...(ticketId ? { ticket: ticketId } : {}) })}`,
  );
  if (!getMarketService()) {
    return <EmptyState title="Bookings are not switched on yet" body="Check back soon." />;
  }
  const systems = getSystemService();
  const ticket = /^[0-9a-f-]{36}$/.test(ticketId ?? '') ? await systems?.ticket(ticketId!) : null;
  const system = ticket?.side === 'owner' ? await systems!.detail(ticket.recordId) : null;
  const { min, max } = visitRange();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Book a service</h1>
      <p className="text-sm text-muted">
        {service === 'cleaning'
          ? 'You see the price before you pay.'
          : 'VServe prices inspections and diagnostics by hand. You pay only after you see the price.'}
      </p>
      <BookingForm
        service={service}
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
