import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { dateManila, peso } from '@/lib/quotes/format';
import { getPartsService } from '@/lib/parts/service';
import { PO_STATUS_TEXT, RFQ_STATUS_TEXT } from '@/lib/parts/types';

export const metadata = { title: 'Parts', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function PartsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to request parts prices." />;
  const { company } = await requireCompany(slug, `/w/${slug}/parts`);
  const svc = getPartsService()!;
  const [rfqs, orders, profile] = await Promise.all([
    svc.list(company.id),
    svc.orders(company.id, 'buyer'),
    svc.supplierProfile(company.id),
  ]);
  const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Parts</h1>
      <p className="text-muted">
        Send a parts list to several suppliers at once, compare their prices, stock and delivery,
        and order from one or more. Start from a signed design (its report has “Ask suppliers for
        prices”) or by hand.
      </p>
      <div className="flex flex-wrap gap-x-4">
        <Link
          href={`/w/${slug}/parts/new`}
          className="inline-flex min-h-12 items-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
        >
          New price request
        </Link>
        <Link href={`/w/${slug}/supplier`} className={link}>
          {profile?.active ? 'Supplier inbox' : 'Sell parts to installers'}
        </Link>
      </div>

      <section aria-labelledby="rfq-h" className="flex flex-col gap-2">
        <h2 id="rfq-h" className="font-bold">
          Price requests
        </h2>
        {rfqs.length === 0 ? (
          <EmptyState title="No requests yet" body="Your parts price requests will show here." />
        ) : (
          <ul className="flex flex-col gap-2">
            {rfqs.map((r) => (
              <li key={r.id} className="rounded-[10px] border border-line p-3">
                <Link href={`/w/${slug}/parts/${r.id}`} className={link}>
                  {r.title}
                </Link>
                <p className="text-sm text-muted">
                  {RFQ_STATUS_TEXT[r.status]}
                  {r.invites ? ` · ${r.quotes} of ${r.invites} suppliers sent prices` : ''} · needed
                  by {dateManila(r.neededBy)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="po-h" className="flex flex-col gap-2">
        <h2 id="po-h" className="font-bold">
          Purchase orders
        </h2>
        {orders.length === 0 ? (
          <p className="text-sm text-muted">No orders yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {orders.map((o) => (
              <li key={o.id} className="rounded-[10px] border border-line p-3">
                <Link href={`/w/${slug}/parts/po/${o.id}`} className={link}>
                  {o.number} · {o.supplierName}
                </Link>
                <p className="text-sm text-muted">
                  {PO_STATUS_TEXT[o.status]} · {peso(o.totalCentavos, true)} · delivery{' '}
                  {dateManila(o.deliveryDate)}
                  {o.paymentStatus === 'paid' ? ' · paid' : ' · payment offline'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
