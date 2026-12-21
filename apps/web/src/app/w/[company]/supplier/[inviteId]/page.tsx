import { Card, EmptyState, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { QuoteForm } from '@/components/parts/quote-form';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { declineAction, respondHoldAction } from '@/lib/parts/actions';
import { getPartsService } from '@/lib/parts/service';
import { INVITE_STATUS_TEXT, POLICY_TEXT, RFQ_STATUS_TEXT, regionLabel } from '@/lib/parts/types';
import { dateManila } from '@/lib/quotes/format';

export const metadata = { title: 'Price request', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export default async function InvitePage({
  params,
}: {
  params: Promise<{ company: string; inviteId: string }>;
}) {
  const { company: slug, inviteId } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to sell parts." />;
  const { company } = await requireCompany(slug, `/w/${slug}/supplier/${inviteId}`);
  const d = /^[0-9a-f-]{36}$/i.test(inviteId) ? await getPartsService()!.invite(inviteId) : null;
  if (!d) notFound();
  const seller = ['owner', 'admin', 'sales'].includes(company.myRole);
  const open =
    d.rfq.status === 'open' &&
    ['invited', 'quoted'].includes(d.status) &&
    (d.rfq.deadline ?? '') > new Date().toISOString();
  const requested = d.holds.filter((h) => h.status === 'requested');
  const confirmed = d.holds.filter((h) => h.status === 'confirmed');
  const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        href={`/w/${slug}/supplier`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Supplier inbox
      </Link>
      <h1 className="font-display text-2xl font-extrabold">
        {d.rfq.buyerName}: {d.rfq.title}
      </h1>
      <p role="status" className="rounded-lg bg-surface px-3 py-2 font-bold">
        {d.rfq.status === 'open' ? INVITE_STATUS_TEXT[d.status] : RFQ_STATUS_TEXT[d.rfq.status]}
        {d.rfq.deadline && d.rfq.status === 'open' ? ` · answer by ${when(d.rfq.deadline)}` : ''}
      </p>
      <Card>
        <KeyValue
          items={[
            {
              label: 'Deliver to',
              value: `${d.rfq.deliveryAddress} (${regionLabel(d.rfq.deliveryRegion)})`,
            },
            { label: 'Needed by', value: dateManila(d.rfq.neededBy) },
          ]}
        />
        {d.rfq.notes ? <p className="mt-2 text-sm">Buyer notes: {d.rfq.notes}</p> : null}
      </Card>

      {d.poId ? (
        <WarningBanner tone="good" title="You won this order.">
          <Link
            href={`/w/${slug}/parts/po/${d.poId}`}
            className="font-bold underline underline-offset-4"
          >
            Open the purchase order
          </Link>
        </WarningBanner>
      ) : null}
      {d.declineReason ? <p className="text-sm">You declined: {d.declineReason}</p> : null}

      {requested.length && seller ? (
        <Card className="flex flex-col gap-2">
          <h2 className="font-bold">The buyer asks you to hold stock</h2>
          <p className="text-sm">
            {requested.length} {requested.length === 1 ? 'line' : 'lines'} at your quoted
            quantities, until {when(requested[0]!.expiresAt)}. The hold ends on its own after that,
            or when the buyer orders.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <ActionForm
              action={respondHoldAction}
              hidden={{ company: slug, inviteId, quoteId: d.quote!.id, answer: 'confirm' }}
            >
              <SubmitButton>Hold the stock</SubmitButton>
            </ActionForm>
            <ActionForm
              action={respondHoldAction}
              hidden={{ company: slug, inviteId, quoteId: d.quote!.id, answer: 'decline' }}
            >
              <SubmitButton variant="secondary">Cannot hold</SubmitButton>
            </ActionForm>
          </div>
        </Card>
      ) : null}
      {confirmed.length ? (
        <WarningBanner title={`You are holding stock until ${when(confirmed[0]!.expiresAt)}.`}>
          Prices cannot change while the hold lasts.
        </WarningBanner>
      ) : null}

      {open && seller ? (
        <>
          <h2 className="font-bold">{d.quote ? 'Your prices' : 'Send your prices'}</h2>
          <p className="text-sm text-muted">
            The buyer sees only your prices; other suppliers never see them. Leave a price empty for
            lines you do not offer.
          </p>
          <QuoteForm
            company={slug}
            inviteId={inviteId}
            lines={d.lines}
            quote={d.quote}
            today={today}
          />
          <details className="rounded-[10px] border border-line p-3">
            <summary className="min-h-12 cursor-pointer content-center font-bold">
              Decline this request
            </summary>
            <ActionForm action={declineAction} hidden={{ company: slug, inviteId }} label="Decline">
              <TextArea name="reason" label="Reason (the buyer sees it)" maxLength={500} required />
              <SubmitButton variant="secondary">Decline</SubmitButton>
            </ActionForm>
          </details>
        </>
      ) : (
        <section aria-labelledby="lines-h" className="flex flex-col gap-2">
          <h2 id="lines-h" className="font-bold">
            Lines
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {d.lines.map((l) => {
              const q = d.quote?.lines.find((x) => x.rfqLineId === l.id);
              return (
                <li key={l.id} className="rounded-[10px] border border-line p-2">
                  {l.position}. {l.item}: {l.qty} {l.unit} · {POLICY_TEXT[l.alternativesPolicy]}
                  {q?.unitPriceCentavos !== null && q
                    ? ` · your price ₱${(q.unitPriceCentavos! / 100).toLocaleString('en-PH')}`
                    : ''}
                </li>
              );
            })}
          </ul>
          {!seller ? (
            <p className="text-sm">Only the owner, an admin or sales can answer requests.</p>
          ) : null}
        </section>
      )}
    </div>
  );
}
