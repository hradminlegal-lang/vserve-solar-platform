import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'Designs', robots: { index: false } };

export default async function DesignsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return (
      <EmptyState
        title="Sample workspace"
        body="Create a company to make designs from your leads."
      />
    );
  const { company } = await requireCompany(slug, `/w/${slug}/designs`);
  const designs = await getStudioService()!.designsForCompany(company.id);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Designs</h1>
      <p className="text-muted">
        Start a design from a lead. Panels, inverters and batteries are on{' '}
        <Link href={`/w/${slug}/designs/panels`} className="underline underline-offset-4">
          Equipment
        </Link>
        .
      </p>
      {designs.length === 0 ? (
        <EmptyState title="No designs yet" body="Open a lead and choose “New design”." />
      ) : (
        <ul className="flex flex-col gap-2">
          {designs.map((d) => (
            <li key={d.id}>
              <Link
                href={`/w/${slug}/designs/${d.id}`}
                className="font-bold underline underline-offset-4"
              >
                {d.name}
              </Link>{' '}
              <span className="text-sm text-muted">
                {d.currentVersion ? `version ${d.currentVersion}` : 'not saved yet'} ·{' '}
                <Link
                  href={`/w/${slug}/leads/${d.leadId}`}
                  className="underline underline-offset-4"
                >
                  lead
                </Link>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
