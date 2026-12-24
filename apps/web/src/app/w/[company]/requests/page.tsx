import { Card, EmptyState, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { respondRequestAction } from '@/lib/requests/actions';
import { MarketplaceForm } from '@/components/requests/marketplace-form';
import { getRequestService } from '@/lib/requests/service';
import { GOALS, LEVEL_TEXT, ROOF_TYPES, type LeadCard } from '@/lib/requests/types';

export const metadata = { title: 'Customer requests', robots: { index: false } };
export const dynamic = 'force-dynamic';

const peso = (c: number) => `₱${Math.round(c / 100).toLocaleString('en-PH')}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const STATUS: Record<string, string> = {
  offered: 'New',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
  withdrawn: 'Closed by the customer',
};

function CardBody({ c }: { c: LeadCard }) {
  const k = c.card;
  return (
    <KeyValue
      items={[
        { label: 'Area', value: [k.barangay, k.city, k.province].filter(Boolean).join(', ') },
        {
          label: 'Average use',
          value: k.avg_monthly_kwh ? `${k.avg_monthly_kwh.toLocaleString('en-PH')} kWh/month` : '—',
        },
        {
          label: 'Roof',
          value: `${ROOF_TYPES.find((r) => r.value === k.roof_type)?.label ?? k.roof_type ?? '—'}${k.roof?.est_kwp ? ` · fits about ${k.roof.est_kwp} kWp (${k.roof.max_panels} panels)` : ''}`,
        },
        { label: 'Wants', value: GOALS.find((g) => g.value === k.goal)?.label ?? '—' },
        { label: 'Budget', value: k.budget_centavos !== null ? peso(k.budget_centavos) : '—' },
        {
          label: 'Timeline',
          value: k.timeline_months ? `Within ${k.timeline_months} months` : 'Not sure yet',
        },
        { label: 'Financing', value: k.financing_interest ? 'Interested' : 'No' },
      ]}
    />
  );
}

/** Masked lead cards from customer proposal requests: details unlock after accepting (1 credit). */
export default async function RequestsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return (
      <EmptyState title="Sample workspace" body="Create a company to receive customer requests." />
    );
  const { company } = await requireCompany(slug, `/w/${slug}/requests`);
  const svc = getRequestService()!;
  const [m, cards] = await Promise.all([svc.marketplace(company.id), svc.cards(company.id)]);
  const canAnswer = ['owner', 'admin', 'sales'].includes(company.myRole);
  const canSet = ['owner', 'admin'].includes(company.myRole);
  const open = cards.filter((c) => c.status === 'offered');
  const past = cards.filter((c) => c.status !== 'offered');
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Customer requests</h1>
      <p className="text-muted">
        Customers who ask VServe Solar for proposals are matched with up to 3 companies serving
        their area. You see the area, usage, roof and budget. Accepting costs 1 lead credit and
        unlocks their name and mobile number as a lead.
      </p>
      <Link
        href={`/market?${new URLSearchParams({ show: 'customers', company: slug })}`}
        className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
      >
        See customers in the marketplace
      </Link>
      {company.verificationLevel === 'unverified' ? (
        <WarningBanner title="You get requests once your company is at Basic level">
          <Link href={`/w/${slug}/settings`} className="underline underline-offset-4">
            Upload your documents
          </Link>
          . You also get 5 free credits then.
        </WarningBanner>
      ) : null}
      <Card className="flex flex-col gap-2">
        <p className="text-2xl font-extrabold tabular-nums">
          {m.credits} {m.credits === 1 ? 'credit' : 'credits'}
        </p>
        <p className="text-sm text-muted">
          VServe adds credits by hand for now. Ask us when you run low.
        </p>
        {canSet ? (
          <MarketplaceForm
            company={slug}
            companyId={company.id}
            accepting={m.accepting}
            capacity={m.monthlyCapacity}
          />
        ) : null}
        <p className="text-xs text-muted">
          Requests go to the cities on your{' '}
          <Link href={`/w/${slug}/settings`} className="underline underline-offset-4">
            company details
          </Link>
          .
        </p>
      </Card>

      <section aria-labelledby="new-h" className="flex flex-col gap-2">
        <h2 id="new-h" className="font-bold">
          New ({open.length})
        </h2>
        {open.length === 0 ? (
          <EmptyState
            title="No new requests"
            body="New customer requests in your cities appear here and by email."
          />
        ) : (
          open.map((c) => (
            <Card key={c.inviteId} className="flex flex-col gap-3">
              <p className="text-sm font-bold">Answer by {when(c.expiresAt)}</p>
              <CardBody c={c} />
              {c.card.notes ? <p className="text-sm">Customer notes: {c.card.notes}</p> : null}
              <p className="text-xs text-muted">
                {c.reasons.chosen
                  ? 'This customer chose your company.'
                  : `Why you: ${LEVEL_TEXT[c.reasons.level] ?? c.reasons.level}, serves ${c.card.city}${c.reasons.reviews ? `, rating ${c.reasons.rating}` : ''}.`}
              </p>
              {canAnswer ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <ActionForm
                    action={respondRequestAction}
                    hidden={{ company: slug, inviteId: c.inviteId, answer: 'accept' }}
                  >
                    <SubmitButton disabled={m.credits < 1}>Accept (1 credit)</SubmitButton>
                  </ActionForm>
                  <ActionForm
                    action={respondRequestAction}
                    hidden={{ company: slug, inviteId: c.inviteId, answer: 'decline' }}
                  >
                    <SubmitButton variant="secondary">Decline</SubmitButton>
                  </ActionForm>
                </div>
              ) : (
                <p className="text-sm">The owner, an admin or sales can accept.</p>
              )}
            </Card>
          ))
        )}
      </section>

      {past.length ? (
        <section aria-labelledby="past-h" className="flex flex-col gap-2">
          <h2 id="past-h" className="font-bold">
            Earlier
          </h2>
          <ul className="flex flex-col gap-2">
            {past.map((c) => (
              <li key={c.inviteId} className="rounded-[10px] border border-line p-3 text-sm">
                <p className="font-bold">
                  {[c.card.barangay, c.card.city].filter(Boolean).join(', ')} ·{' '}
                  {STATUS[c.status] ?? c.status}
                </p>
                {c.leadId ? (
                  <Link
                    href={`/w/${slug}/leads/${c.leadId}`}
                    className="inline-flex min-h-12 items-center underline underline-offset-4"
                  >
                    Open the lead
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Link
        href={`/w/${slug}/reviews`}
        className="inline-flex min-h-12 items-center underline underline-offset-4"
      >
        Customer reviews
      </Link>
    </div>
  );
}
