import { Chip, EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getDeliveryService } from '@/lib/delivery/service';
import { stageOf } from '@/lib/delivery/types';

export const metadata = { title: 'Projects', robots: { index: false } };

export default async function ProjectsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to run projects." />;
  const { company } = await requireCompany(slug, `/w/${slug}/projects`);
  const svc = getDeliveryService();
  if (!svc) return <ErrorState body="Projects are not switched on yet." />;
  const projects = await svc.list(company.id);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Projects</h1>
      {projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          body="A project starts by itself when a customer accepts your proposal."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {projects.map((p) => (
            <li key={p.id} className="rounded-[10px] border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/w/${slug}/projects/${p.id}`}
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  {p.customer}: {p.name}
                </Link>
                <Chip tone={p.commissionedAt ? 'good' : 'sun'}>{stageOf(p)}</Chip>
              </div>
              <p className="text-sm text-muted">
                {p.kwp} kWp{p.city ? ` · ${p.city}` : ''} · checklist {p.checklistDone} of{' '}
                {p.checklistTotal} · {p.permitsOpen} permit step{p.permitsOpen === 1 ? '' : 's'}{' '}
                open
                {p.permitsDue ? (
                  <strong className="text-ink"> · {p.permitsDue} to follow up</strong>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
