import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { RfqForm } from '@/components/parts/rfq-form';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getLeadService } from '@/lib/crm';
import type { RfqLineInput } from '@/lib/parts/types';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'New parts request', robots: { index: false } };

const plusDays = (d: number) =>
  new Date(Date.now() + 8 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);

export default async function NewPartsRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ design?: string; v?: string }>;
}) {
  const { company: slug } = await params;
  const sp = await searchParams;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to request parts prices." />;
  const { company } = await requireCompany(slug, `/w/${slug}/parts/new`);
  if (!['owner', 'admin', 'engineer'].includes(company.myRole)) {
    return (
      <EmptyState
        title="Ask your engineer or admin"
        body="Only the owner, an admin or an engineer can request parts prices."
      />
    );
  }
  let lines: RfqLineInput[] = [];
  let title = '';
  let source: string | null = null;
  let leadId: string | null = null;
  let deliveryAddress = '';
  let designId: string | null = null;
  let designVersion: number | null = null;
  if (sp.design && /^[0-9a-f-]{36}$/i.test(sp.design) && Number(sp.v) > 0) {
    const studio = getStudioService()!;
    const design = await studio.get(sp.design, 0.02);
    const v =
      design && design.companyId === company.id
        ? await studio.version(design.id, Number(sp.v))
        : null;
    if (design && v) {
      designId = design.id;
      designVersion = v.version;
      leadId = design.leadId;
      const lead = await getLeadService()!.lead(design.leadId);
      title = `${design.name}, version ${v.version}`;
      deliveryAddress = lead?.city ?? '';
      // Labour is the company's own work, not a part to buy; lines without a quantity need one typed.
      lines = v.bom
        .filter((l) => l.category !== 'labour')
        .map((l) => ({
          item: l.item,
          brand: null,
          category: l.category,
          unit: l.unit,
          qty: l.qty ?? 1,
          alternativesPolicy: l.category === 'equipment' ? 'same_specs' : 'any',
          allowedModels: null,
          needsSerials: l.key === 'panel' || l.key === 'battery' || l.key.startsWith('inverter:'),
          sourceKey: l.key,
        }));
      source = `From the parts list of ${design.name}, version ${v.version}${v.signedOff ? ' (signed off)' : ''}. Labour lines are left out. Check quantities before sending.`;
    }
  }
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        href={`/w/${slug}/parts`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Parts
      </Link>
      <h1 className="font-display text-2xl font-extrabold">New price request</h1>
      <RfqForm
        company={slug}
        companyId={company.id}
        rfqId={null}
        source={source}
        draft={{
          title,
          leadId,
          designId,
          designVersion,
          deliveryAddress,
          deliveryRegion: 'IV-A',
          neededBy: plusDays(14),
          notes: '',
          lines,
        }}
      />
    </div>
  );
}
