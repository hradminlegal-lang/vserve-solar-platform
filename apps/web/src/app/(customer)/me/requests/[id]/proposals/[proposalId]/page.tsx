import { ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProposalView } from '@/components/quotes/proposal-view';
import { requireSignedIn } from '@/lib/companies/guard';
import { currentLenderOffers } from '@/lib/quotes/lenders';
import { getRequestService } from '@/lib/requests/service';

export const metadata = { title: 'Solar proposal', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** A proposal from one of the customer's requests (signed in, so no link or PIN). */
export default async function RequestProposalPage({
  params,
}: {
  params: Promise<{ id: string; proposalId: string }>;
}) {
  const { id, proposalId } = await params;
  await requireSignedIn(`/me/requests/${id}/proposals/${proposalId}`);
  const svc = getRequestService();
  if (!svc) return <ErrorState body="Proposal requests are not switched on yet." />;
  const p = /^[0-9a-f-]{36}$/i.test(proposalId)
    ? await svc.proposal(proposalId)
    : { state: 'not_found' as const };
  if (p.state !== 'ok' || p.requestId !== id) notFound();
  const offers = await currentLenderOffers();
  return (
    <div className="-mx-4">
      <div className="mx-auto max-w-3xl px-4">
        <Link
          href={`/me/requests/${id}`}
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
        >
          ← Compare proposals
        </Link>
      </div>
      <ProposalView
        token={null}
        requestProposalId={proposalId}
        snapshot={p.snapshot!}
        status={p.status!}
        expiresAt={p.expiresAt!}
        accepted={p.accepted ?? null}
        offers={offers}
      />
    </div>
  );
}
