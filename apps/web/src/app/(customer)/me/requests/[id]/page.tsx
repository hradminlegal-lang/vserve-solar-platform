import { Card, ErrorState, Input, Select, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import {
  boardRequestAction,
  cancelRequestAction,
  fillRequestAction,
  submitReviewAction,
} from '@/lib/requests/actions';
import { compareProposals } from '@/lib/requests/compare';
import { getRequestService } from '@/lib/requests/service';
import { LEVEL_TEXT, placesLeft, type RequestCompany } from '@/lib/requests/types';
import { loadCalcSettings } from '@/lib/settings';

export const metadata = { title: 'Your proposals', robots: { index: false } };
export const dynamic = 'force-dynamic';

const peso = (c: number) => `₱${Math.round(c / 100).toLocaleString('en-PH')}`;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });

function waiting(c: RequestCompany) {
  if (c.inviteStatus === 'offered') return 'Deciding whether to take your request';
  if (c.inviteStatus === 'accepted')
    return c.proposalId ? null : 'Preparing a proposal. They may call you first.';
  if (c.inviteStatus === 'declined') return 'Could not take your request';
  if (c.inviteStatus === 'expired') return 'Did not answer in time';
  return 'Request closed';
}

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSignedIn(`/me/requests/${id}`);
  const svc = getRequestService();
  if (!svc) return <ErrorState body="Proposal requests are not switched on yet." />;
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await svc.request(id) : null;
  if (!r) notFound();
  const settings = await loadCalcSettings();
  const withProposal = r.companies.filter((c) => c.snapshot && c.proposalId);
  const cards = compareProposals(
    withProposal.map((c) => ({ id: c.proposalId!, company: c.companyName, snapshot: c.snapshot! })),
    r.avgMonthlyKwh,
    settings.config,
  ).sort((a, b) => b.score - a.score);
  const byProposal = new Map(withProposal.map((c) => [c.proposalId!, c]));
  const best = cards[0];
  const left = r.status === 'open' ? placesLeft(r.companies) : 0;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/me/requests"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Proposal requests
      </Link>
      <h1 className="font-display text-2xl font-extrabold">
        {cards.length
          ? `${cards.length} ${cards.length === 1 ? 'proposal' : 'proposals'}`
          : 'Waiting for proposals'}
      </h1>
      {r.status === 'accepted' ? (
        <WarningBanner
          tone="good"
          title="You chose a proposal. The company will contact you about the contract."
        />
      ) : null}
      {r.status === 'cancelled' ? <WarningBanner title="You closed this request." /> : null}
      {r.companies.length === 0 ? (
        <WarningBanner title="No company serves your area yet">
          Your request stays open. Show it in the marketplace below, so a new company can take it.
        </WarningBanner>
      ) : null}

      {cards.length ? (
        <p className="text-sm text-muted">
          Compared on one fair basis: price per kWp with the battery taken out, and each production
          claim checked against a typical yield for your area. The score is a guide, not a verdict.
        </p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {cards.map((c) => {
          const co = byProposal.get(c.id)!;
          const o = c.option;
          return (
            <li key={c.id}>
              <Card className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-bold">{c.company}</h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-sm font-bold ${c.flag === 'good' ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn'}`}
                  >
                    Score {c.score}
                    <span className="sr-only">
                      {c.flag === 'good' ? ', looks complete' : ', check the notes'}
                    </span>
                  </span>
                </div>
                <p className="flex flex-wrap justify-between gap-x-3 text-sm">
                  <span>
                    {o.kwp} kWp {o.systemLabel.toLowerCase()} · {peso(o.totalCentavos)}
                  </span>
                  <span className="tabular-nums">{peso(c.perKwpCentavos)}/kWp</span>
                </p>
                <p className="text-sm text-muted">
                  {c.notes.join(' · ')}
                  {co.ratingCount
                    ? ` · ★ ${co.ratingAvg?.toFixed(1)} (${co.ratingCount})`
                    : ''} · {LEVEL_TEXT[co.level] ?? co.level}
                </p>
                {c.optionCount > 1 ? (
                  <p className="text-xs text-muted">Best of {c.optionCount} options</p>
                ) : null}
                {co.proposalStatus === 'expired' ? (
                  <p className="text-sm font-bold">This proposal has expired.</p>
                ) : null}
                <Link
                  href={`/me/requests/${r.id}/proposals/${c.id}`}
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  View {c.company} proposal{co.proposalStatus === 'accepted' ? ' (chosen)' : ''}
                </Link>
              </Card>
            </li>
          );
        })}
      </ul>
      {best && r.status === 'open' ? (
        <Link
          href={`/me/requests/${r.id}/proposals/${best.id}`}
          className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
        >
          View {best.company} proposal
        </Link>
      ) : null}

      {r.companies.some((c) => waiting(c)) ? (
        <section aria-labelledby="co-h" className="flex flex-col gap-2">
          <h2 id="co-h" className="font-bold">
            Companies asked
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {r.companies
              .filter((c) => waiting(c))
              .map((c) => (
                <li key={c.inviteId} className="rounded-[10px] border border-line p-2">
                  <strong>
                    {c.inviteStatus === 'offered' && !r.handPicked
                      ? 'A checked company'
                      : c.companyName}
                  </strong>
                  : {waiting(c)}
                </li>
              ))}
          </ul>
          <p className="text-xs text-muted">
            {r.handPicked
              ? 'You chose who to ask, so VServe asks nobody else unless you say so.'
              : 'If a company declines or does not answer within 24 hours, the next one is asked.'}
          </p>
        </section>
      ) : null}

      {r.status === 'open' ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">
            {left
              ? `${left} of 3 places for companies ${left === 1 ? 'is' : 'are'} free`
              : 'All 3 places are taken'}
          </h2>
          {left ? (
            <>
              <ActionForm
                action={fillRequestAction}
                hidden={{ id: r.id }}
                label="Ask more companies"
              >
                <SubmitButton variant="secondary">Let VServe ask more companies</SubmitButton>
              </ActionForm>
              <Link
                href="/market?show=installers"
                className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
              >
                Choose a company yourself
              </Link>
            </>
          ) : null}
          <p className="text-sm">
            {r.onBoard
              ? 'Your request is in the marketplace. Everyone sees your city, your use and your budget. Never your name, phone or address.'
              : 'Your request is private: only the companies above see it.'}
          </p>
          <ActionForm
            action={boardRequestAction}
            hidden={{ id: r.id, on: r.onBoard ? 'no' : 'yes' }}
            label="Marketplace"
          >
            <SubmitButton variant="secondary">
              {r.onBoard ? 'Take it out of the marketplace' : 'Show it in the marketplace'}
            </SubmitButton>
          </ActionForm>
        </Card>
      ) : null}

      {r.companies
        .filter((c) => c.review)
        .map((c) => (
          <Card key={c.inviteId} className="flex flex-col gap-2">
            <h2 className="font-bold">Review {c.companyName}</h2>
            {c.review!.canReview ? (
              <ActionForm
                action={submitReviewAction}
                hidden={{ inviteId: c.inviteId, requestId: r.id }}
                label={`Review ${c.companyName}`}
              >
                {/* plain inputs: the review is short */}
                <Select
                  name="rating"
                  label="Stars"
                  defaultValue="5"
                  options={[5, 4, 3, 2, 1].map((n) => ({
                    value: String(n),
                    label: `${n} ${n === 1 ? 'star' : 'stars'}`,
                  }))}
                />
                <TextArea
                  name="body"
                  label="Your review (20 to 2,000 characters)"
                  minLength={20}
                  maxLength={2000}
                  required
                />
                <Input name="kwp" label="System size in kWp (optional)" inputMode="decimal" />
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    name="billBefore"
                    label="Monthly bill before (₱, optional)"
                    inputMode="decimal"
                  />
                  <Input
                    name="billAfter"
                    label="Monthly bill after (₱, optional)"
                    inputMode="decimal"
                  />
                </div>
                <SubmitButton>Post review</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm">
                Reviews open {day(c.review!.opensAt)}, two weeks after your system was commissioned,
                so you can see how it works. You can review until {day(c.review!.closesAt)}.
              </p>
            )}
          </Card>
        ))}

      {r.status === 'open' ? (
        <details className="rounded-[10px] border border-line p-3">
          <summary className="min-h-12 cursor-pointer content-center font-bold">
            Close this request
          </summary>
          <ActionForm action={cancelRequestAction} hidden={{ id: r.id }}>
            <p className="text-sm">Companies are told you no longer need proposals.</p>
            <SubmitButton variant="secondary">Close request</SubmitButton>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}
