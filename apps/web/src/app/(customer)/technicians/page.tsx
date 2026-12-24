import { EmptyState, Input, Select } from '@vserve/ui';
import Link from 'next/link';
import { ActionForm } from '@/components/services/action-form';
import { TechCard } from '@/components/services/tech-card';
import { SubmitButton } from '@/components/submit-button';
import { pickAction } from '@/lib/services/actions';
import { getMarketService } from '@/lib/services/service';
import { HOME_SERVICES, SERVICE_LABEL, SERVICES, type Service } from '@/lib/services/types';

export const metadata = {
  title: 'Solar technicians',
  description:
    'See solar technicians checked by VServe, the work they do and the jobs they finished, and pick one for cleaning, inspection, repairs or installation work.',
  alternates: { canonical: '/technicians' },
};
export const dynamic = 'force-dynamic';

type SP = { service?: string; city?: string; booking?: string; company?: string };

export default async function TechniciansPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const service = (SERVICES as readonly string[]).includes(sp.service ?? '')
    ? (sp.service as Service)
    : undefined;
  const city = (sp.city ?? '').slice(0, 80);
  const company = /^[a-z0-9-]{1,80}$/.test(sp.company ?? '') ? sp.company : undefined;
  const svc = getMarketService();
  // Choosing again for a booking the caller already made.
  const b = svc && /^[0-9a-f-]{36}$/.test(sp.booking ?? '') ? await svc.booking(sp.booking!) : null;
  const booking = b?.role === 'customer' ? b : null;
  const list =
    (await svc?.directory({
      service: booking?.service ?? service,
      city: city || undefined,
      bookingId: booking?.id,
    })) ?? [];
  const options = (company || booking?.companyId ? SERVICES : HOME_SERVICES).map((s) => ({
    value: s as string,
    label: SERVICE_LABEL[s],
  }));
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">
        {booking ? 'Pick another technician' : company ? 'Hire a technician' : 'Solar technicians'}
      </h1>
      <p className="text-muted">
        VServe checked everyone’s licence. Ask one for your job. You pay only after they say yes.
      </p>
      <form method="get" className="flex flex-col gap-3" aria-label="Find a technician">
        {booking ? <input type="hidden" name="booking" value={booking.id} /> : null}
        {company ? <input type="hidden" name="company" value={company} /> : null}
        {booking ? null : (
          <Select
            name="service"
            label="Work"
            defaultValue={service ?? ''}
            options={[{ value: '', label: 'Any work' }, ...options]}
          />
        )}
        <Input name="city" label="City or town" defaultValue={city} maxLength={80} />
        <SubmitButton variant="secondary">Search</SubmitButton>
      </form>
      {list.length === 0 ? (
        <EmptyState
          title="No technicians found"
          body="Try another city or kind of work. New technicians join as VServe checks them."
          action={
            <Link
              href="/services/book?service=cleaning"
              className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
            >
              Book cleaning with the first one free
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((t) => {
            const q = new URLSearchParams({
              ...(service ? { service } : {}),
              ...(company ? { company } : {}),
            }).toString();
            const href = `/technicians/${t.id}${q ? `?${q}` : ''}`;
            return (
              <li key={t.id}>
                <TechCard
                  t={t}
                  title={booking ? t.name : <Link href={href}>{t.name}</Link>}
                  action={
                    booking ? (
                      <ActionForm
                        action={pickAction}
                        hidden={{ id: booking.id, technician: t.id }}
                        label={`Ask ${t.name}`}
                      >
                        <SubmitButton fullWidth>Ask {t.name}</SubmitButton>
                      </ActionForm>
                    ) : (
                      <Link
                        href={href}
                        className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                      >
                        See profile of {t.name}
                      </Link>
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted">
        Order: {booking ? 'nearest to your job first (in steps of 10 km), then ' : ''}best rated,
        then most finished jobs, then by name. A technician with few reviews counts as close to 4
        stars. Nobody can pay to be higher.
      </p>
    </div>
  );
}
