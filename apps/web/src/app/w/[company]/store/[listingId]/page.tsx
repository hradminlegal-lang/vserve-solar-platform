import { ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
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
      {company.myRole === 'owner' || company.myRole === 'admin' ? (
        <ListingForm slug={slug} listing={l} products={[]} />
      ) : (
        <p>Only the owner or an admin can change listings.</p>
      )}
    </div>
  );
}
