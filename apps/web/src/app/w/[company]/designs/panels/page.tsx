import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { PanelForm } from '@/components/studio/panel-form';
import { requireCompany } from '@/lib/companies/guard';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'Panel models', robots: { index: false } };

export default async function PanelsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/designs/panels`);
  const panels = await getStudioService()!.panels(company.id);
  const canAdd = ['owner', 'admin', 'sales', 'engineer'].includes(company.myRole);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        href={`/w/${slug}/designs`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Designs
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Panel models</h1>
      <p className="text-muted">
        VServe Solar&rsquo;s catalogue plus your own models. Enter values from the datasheet.
      </p>
      {panels.length === 0 ? (
        <EmptyState
          title="No panel models yet"
          body="Add the panels you install, with their datasheet values."
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {panels.map((p) => (
            <li key={p.id}>
              <strong>
                {p.brand} {p.model}
              </strong>{' '}
              <span className="text-sm text-muted">
                {p.watts} W · {Math.round(p.widthM * 1000)} × {Math.round(p.heightM * 1000)} mm ·{' '}
                {p.companyId ? 'yours' : 'catalogue'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canAdd ? (
        <Card as="section" aria-label="Add a panel model">
          <PanelForm slug={slug} />
        </Card>
      ) : null}
    </div>
  );
}
