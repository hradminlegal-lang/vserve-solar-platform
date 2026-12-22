import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PackView } from '@/components/delivery/views';
import { PrintButton } from '@/components/studio/print-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { getDeliveryService } from '@/lib/delivery/service';

export const metadata = { title: 'Handover pack', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function HandoverPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const back = `/me/projects/${id}`;
  await requireSignedIn(back);
  const p = /^[0-9a-f-]{36}$/.test(id) ? await getDeliveryService()?.detail(id) : null;
  if (!p?.pack) notFound();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link
          href={back}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          ← Project
        </Link>
        <PrintButton />
      </div>
      <PackView name={p.name} pack={p.pack} />
    </div>
  );
}
