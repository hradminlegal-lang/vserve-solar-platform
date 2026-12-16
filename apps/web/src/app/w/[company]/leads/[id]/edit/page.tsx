import { Card, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LeadEditForm } from '@/components/crm/lead/lead-edit-form';
import { requireCompany } from '@/lib/companies/guard';
import { getLeadService } from '@/lib/crm';

export const metadata = { title: 'Edit lead', robots: { index: false } };

export default async function EditLeadPage({
  params,
}: {
  params: Promise<{ company: string; id: string }>;
}) {
  const { company: slug, id } = await params;
  const { svc, company } = await requireCompany(slug, `/w/${slug}/leads/${id}/edit`);
  const lead = /^[0-9a-f-]{36}$/i.test(id) ? await getLeadService()!.lead(id) : null;
  if (!lead || lead.companyId !== company.id) notFound();
  const editor = ['owner', 'admin', 'sales'].includes(company.myRole);
  const team = (await svc.team(company.id))
    .filter((m) => ['owner', 'admin', 'sales'].includes(m.role))
    .map((m) => ({ id: m.profileId, name: m.fullName ?? m.email ?? 'Team member' }));
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Link
        href={`/w/${slug}/leads/${id}`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Back to lead
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Edit {lead.fullName}</h1>
      {editor ? (
        <Card>
          <LeadEditForm slug={slug} lead={lead} team={team} />
        </Card>
      ) : (
        <WarningBanner title="View only">
          Only the owner, an admin or sales can edit leads.
        </WarningBanner>
      )}
    </div>
  );
}
