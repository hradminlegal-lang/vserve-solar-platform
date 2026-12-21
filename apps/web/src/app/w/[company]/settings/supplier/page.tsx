import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { SupplierProfileForm } from '@/components/parts/supplier-profile-form';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getPartsService } from '@/lib/parts/service';

export const metadata = { title: 'Supplier details', robots: { index: false } };

export default async function SupplierSettingsPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to sell parts." />;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/supplier`);
  const profile = (await getPartsService()?.supplierProfile(company.id)) ?? null;
  const canEdit = company.myRole === 'owner' || company.myRole === 'admin';
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/settings`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Settings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Selling parts to installers</h1>
      <p className="text-muted">
        Installers send parts price requests to suppliers that serve their region. Requests reach
        you by email and in your{' '}
        <Link href={`/w/${slug}/supplier`} className="underline underline-offset-4">
          supplier inbox
        </Link>
        . Buyers see only your own prices; other suppliers never do. You are suggested to buyers
        once your company is verified.
      </p>
      <Card>
        {canEdit ? (
          <SupplierProfileForm
            company={slug}
            companyId={company.id}
            profile={profile}
            defaultKind={company.type === 'distributor' ? 'distributor' : 'installer_seller'}
          />
        ) : (
          <p>Only the owner or an admin can change these details.</p>
        )}
      </Card>
    </div>
  );
}
