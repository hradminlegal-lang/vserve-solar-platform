import { EmptyState } from '@vserve/ui';
import { BookingForm } from '@/components/services/booking-form';
import { requireSignedIn } from '@/lib/companies/guard';
import { visitRange } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { SERVICES, type Service } from '@/lib/services/types';

export const metadata = { title: 'Book a service', robots: { index: false } };

export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string }>;
}) {
  const { service: raw } = await searchParams;
  const service: Service = (SERVICES as readonly string[]).includes(raw ?? '')
    ? (raw as Service)
    : 'cleaning';
  const { account } = await requireSignedIn(`/services/book?service=${service}`);
  if (!getMarketService()) {
    return <EmptyState title="Bookings are not switched on yet" body="Check back soon." />;
  }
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
      />
    </div>
  );
}
