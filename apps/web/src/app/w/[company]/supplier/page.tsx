import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getPartsService } from '@/lib/parts/service';
import {
  INVITE_STATUS_TEXT,
  PO_STATUS_TEXT,
  RFQ_STATUS_TEXT,
  regionLabel,
} from '@/lib/parts/types';
import { dateManila, peso } from '@/lib/quotes/format';

export const metadata = { title: 'Supplier inbox', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/** W9: requests to answer, purchase orders to fulfil. */
export default async function SupplierInboxPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to sell parts." />;
  const { company } = await requireCompany(slug, `/w/${slug}/supplier`);
  const svc = getPartsService()!;
  const [profile, inbox, orders] = await Promise.all([
    svc.supplierProfile(company.id),
    svc.inbox(company.id),
    svc.orders(company.id, 'supplier'),
  ]);
  const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Supplier inbox</h1>
      {!profile?.active ? (
        <EmptyState
          title="Sell parts to installers"
          body="Set your regions and brands. Installers in those regions can then send you price requests."
          action={
            <Link href={`/w/${slug}/settings/supplier`} className={link}>
              Set up selling
            </Link>
          }
        />
      ) : (
        <p className="text-sm text-muted">
          You get requests for {profile.regions.map(regionLabel).join(', ')}.{' '}
          <Link href={`/w/${slug}/settings/supplier`} className="underline underline-offset-4">
            Change
          </Link>
        </p>
      )}

      <section aria-labelledby="req-h" className="flex flex-col gap-2">
        <h2 id="req-h" className="font-bold">
          Price requests
        </h2>
        {inbox.length === 0 ? (
          <p className="text-sm text-muted">No requests yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {inbox.map((i) => (
              <li key={i.inviteId} className="rounded-[10px] border border-line p-3">
                <Link href={`/w/${slug}/supplier/${i.inviteId}`} className={link}>
                  {i.buyerName}: {i.title}
                </Link>
                <p className="text-sm text-muted">
                  {i.rfqStatus === 'open'
                    ? INVITE_STATUS_TEXT[i.status]
                    : RFQ_STATUS_TEXT[i.rfqStatus]}
                  {i.deadline && i.rfqStatus === 'open' ? ` · answer by ${when(i.deadline)}` : ''} ·{' '}
                  {regionLabel(i.region)} · needed by {dateManila(i.neededBy)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ord-h" className="flex flex-col gap-2">
        <h2 id="ord-h" className="font-bold">
          Purchase orders
        </h2>
        {orders.length === 0 ? (
          <p className="text-sm text-muted">No orders yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {orders.map((o) => (
              <li key={o.id} className="rounded-[10px] border border-line p-3">
                <Link href={`/w/${slug}/parts/po/${o.id}`} className={link}>
                  {o.number} · {o.buyerName}
                </Link>
                <p className="text-sm text-muted">
                  {PO_STATUS_TEXT[o.status]} · {peso(o.totalCentavos, true)} · deliver by{' '}
                  {dateManila(o.deliveryDate)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
