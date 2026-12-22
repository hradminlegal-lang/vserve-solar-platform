import { Chip, EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { linkClass } from '@/components/systems/views';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { day } from '@/lib/delivery/types';
import { manilaTime } from '@/lib/services/format';
import { getSystemService } from '@/lib/systems/service';
import { CATEGORY, ticketStatus } from '@/lib/systems/types';

export const metadata = { title: 'Service', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function CompanyServicePage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to get service requests." />;
  const { company } = await requireCompany(slug, `/w/${slug}/service`);
  const q = await getSystemService()?.company(company.id);
  if (!q) return <ErrorState body="Service is not switched on yet." />;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold">Service</h1>
      <section aria-labelledby="t-h" className="flex flex-col gap-2">
        <h2 id="t-h" className="text-lg font-bold">
          Requests ({q.tickets.filter((t) => t.status !== 'closed').length} open)
        </h2>
        {q.tickets.length ? (
          <ul className="flex flex-col gap-2">
            {q.tickets.map((t) => (
              <li key={t.id} className="rounded-[10px] border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/service-requests/${t.id}`} className={`${linkClass} font-bold`}>
                    {CATEGORY[t.category]}: {t.customer ?? 'Customer'}
                  </Link>
                  <Chip tone={t.status === 'closed' ? 'neutral' : 'sun'}>
                    {t.status === 'open'
                      ? 'Needs your answer'
                      : ticketStatus({ status: t.status, routedTo: 'installer' })}
                  </Chip>
                </div>
                <p className="text-sm text-muted">
                  {t.systemName}
                  {t.city ? `, ${t.city}` : ''} · {day(t.createdAt)}
                  {t.status === 'open' && t.respondBy
                    ? ` · answer by ${manilaTime(t.respondBy)}`
                    : ''}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No service requests"
            body="Customers can send you requests for systems you installed. You have 48 hours to answer each one."
          />
        )}
      </section>
      <section aria-labelledby="s-h" className="flex flex-col gap-2">
        <h2 id="s-h" className="text-lg font-bold">
          Systems shared with you ({q.systems.length})
        </h2>
        <ul className="flex flex-col">
          {q.systems.map((s) => (
            <li key={s.id} className="border-t border-line text-sm">
              <Link href={`/systems/${s.id}`} className={linkClass}>
                {s.name}
                {s.kwp > 0 ? `, ${s.kwp} kWp` : ''}
                {s.city ? `, ${s.city}` : ''}
                {s.expiresAt ? `, until ${day(s.expiresAt)}` : ''}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
