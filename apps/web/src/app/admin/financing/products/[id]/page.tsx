import { ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductForm } from '@/components/financing/product-form';
import { manilaDate } from '@/lib/financing/offers';
import { getFinanceService } from '@/lib/financing/service';

export const metadata = { title: 'Lender product' };
export const dynamic = 'force-dynamic';

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const svc = getFinanceService();
  if (!svc) return <ErrorState body="Financing is not switched on." />;
  const product =
    id === 'new' ? null : ((await svc.allProducts()).find((p) => p.id === id) ?? null);
  if (id !== 'new' && !product) notFound();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/admin/financing"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Financing
      </Link>
      <h1 className="font-display text-2xl font-extrabold">
        {product ? `${product.lender}, ${product.productName}` : 'Add a lender product'}
      </h1>
      <ProductForm product={product} today={manilaDate(new Date())} />
    </div>
  );
}
