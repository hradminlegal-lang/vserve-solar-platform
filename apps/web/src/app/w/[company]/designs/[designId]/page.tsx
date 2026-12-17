import { notFound } from 'next/navigation';
import { StudioApp } from '@/components/studio/studio-app';
import { requireCompany } from '@/lib/companies/guard';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'Design studio', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Screen W2: design studio, part 1 (roof planes and panel layout). */
export default async function DesignPage({
  params,
}: {
  params: Promise<{ company: string; designId: string }>;
}) {
  const { company: slug, designId } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/designs/${designId}`);
  const svc = getStudioService()!;
  const settings = await svc.settings(company.id);
  const design = /^[0-9a-f-]{36}$/i.test(designId) ? await svc.get(designId, settings.gapM) : null;
  if (!design || design.companyId !== company.id) notFound();
  const products = await svc.panels(company.id);
  return (
    <StudioApp
      slug={slug}
      designId={design.id}
      designName={design.name}
      initial={{ ...design.draft, gapM: design.draft.gapM || settings.gapM }}
      versions={design.versions}
      products={products}
      settings={settings}
      canEdit={['owner', 'admin', 'sales', 'engineer'].includes(company.myRole)}
    />
  );
}
