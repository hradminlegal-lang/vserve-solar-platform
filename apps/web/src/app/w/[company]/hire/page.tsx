import { Card, EmptyState, ErrorState, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { manilaDate } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { SERVICE_LABEL, STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'Hire', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function HirePage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to hire technicians." />;
  const { company, svc: companies } = await requireCompany(slug, `/w/${slug}/hire`);
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Hiring is not switched on yet." />;
  const role = (await companies.myCompanies()).find((c) => c.id === company.id)?.role;
  if (role !== 'owner' && role !== 'admin')
    return <EmptyState title="Hire" body="Only the company owner or an admin can hire." />;
  const jobs = await svc.companyBookings(company.id);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Hire</h1>
      <p className="text-muted">
        Find checked technicians for installation work, cleaning, inspections and repairs. You pay
        through VServe after they say yes, and they are paid after you approve the work.
      </p>
      <Link
        href={`/technicians?company=${slug}`}
        className="inline-flex min-h-12 items-center justify-center self-start rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
      >
        Find a technician
      </Link>
      {jobs.length === 0 ? (
        <EmptyState title="No hired jobs yet" body="Jobs you ask technicians to do show here." />
      ) : (
        <ul className="flex flex-col gap-2">
          {jobs.map((b) => (
            <li key={b.id}>
              <Card className="flex flex-col gap-1">
                <Link
                  href={`/me/bookings/${b.id}`}
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  {SERVICE_LABEL[b.service]} · {manilaDate(b.visitDate)}
                </Link>
                <p className="text-sm">{STATUS_TEXT[b.status]}</p>
                <p className="text-sm text-muted">
                  {[b.barangay, b.city].filter(Boolean).join(', ')}
                  {b.workDays > 1 ? ` · ${b.workDays} days` : ''}
                  {b.priceCentavos !== null ? ` · ${formatCentavos(b.priceCentavos)}` : ''}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
