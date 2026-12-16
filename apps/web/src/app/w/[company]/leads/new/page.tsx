import { Card, WarningBanner } from '@vserve/ui';
import { NewLeadForm } from '@/components/crm/new-lead-form';
import { requireCompany } from '@/lib/companies/guard';
import { getCampaignService } from '@/lib/crm';

export const metadata = { title: 'Add lead', robots: { index: false } };

export default async function NewLeadPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  const { svc, company } = await requireCompany(slug, `/w/${slug}/leads/new`);
  const editor = ['owner', 'admin', 'sales'].includes(company.myRole);
  const team = (await svc.team(company.id))
    .filter((m) => ['owner', 'admin', 'sales'].includes(m.role))
    .map((m) => ({ id: m.profileId, name: m.fullName ?? m.email ?? 'Team member' }));
  const campaigns = (await getCampaignService()!.list(company.id)).map((c) => ({
    id: c.id,
    name: c.name,
  }));
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Add a lead</h1>
      {editor ? (
        <Card>
          <NewLeadForm companyId={company.id} slug={slug} team={team} campaigns={campaigns} />
        </Card>
      ) : (
        <WarningBanner title="View only">
          Only the owner, an admin or sales can add leads.
        </WarningBanner>
      )}
    </div>
  );
}
