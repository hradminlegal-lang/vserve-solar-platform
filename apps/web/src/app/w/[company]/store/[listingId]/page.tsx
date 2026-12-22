import { Card, ErrorState, Input } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { setOdooSkuAction } from '@/lib/market/sale-actions';
import { getSaleService } from '@/lib/market/sales';
import { ListingForm } from '@/components/market/listing-form';
import { requireCompany } from '@/lib/companies/guard';
import { getMarketService } from '@/lib/market/service';

export const metadata = { title: 'Edit listing', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function EditListingPage({
  params,
}: {
  params: Promise<{ company: string; listingId: string }>;
}) {
  const { company: slug, listingId } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/store/${listingId}`);
  const svc = getMarketService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  const l = (await svc.myListings(company.id)).find((x) => x.id === listingId);
  if (!l) notFound();
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  const vserve = manager && (await svc.vserveCompanyId()) === company.id;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href={`/w/${slug}/store`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Store
      </Link>
      <h1 className="font-display text-2xl font-extrabold">
        {l.brand} {l.model}
      </h1>
      {manager ? (
        <ListingForm slug={slug} listing={l} products={[]} />
      ) : (
        <p>Only the owner or an admin can change listings.</p>
      )}
      {vserve ? (
        <Card as="section" aria-labelledby="odoo-h" className="flex flex-col gap-2">
          <h2 id="odoo-h" className="font-bold">
            Odoo
          </h2>
          <p className="text-sm text-muted">
            With an SKU, the stock here follows Odoo every 15 minutes, and paid orders become draft
            quotations in Odoo.
          </p>
          <ActionForm
            action={setOdooSkuAction}
            hidden={{ id: l.id, back: `/w/${slug}/store/${l.id}` }}
            label="Odoo SKU"
          >
            <Input
              name="sku"
              label="Internal reference (SKU) in Odoo"
              maxLength={80}
              defaultValue={(await getSaleService()?.odooSku(l.id)) ?? ''}
            />
            <SubmitButton variant="secondary">Save SKU</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
