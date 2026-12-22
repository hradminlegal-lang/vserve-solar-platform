import { Card, ErrorState, formatCentavos } from '@vserve/ui';
import { headers } from 'next/headers';
import { AmbassadorForm, PayoutDetailsForm, ShareLink } from '@/components/referrals/forms';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { day } from '@/lib/delivery/types';
import { getCodeAction } from '@/lib/referrals/actions';
import { getReferralService } from '@/lib/referrals/service';
import { REFERRAL_STATUS } from '@/lib/referrals/types';

export const metadata = { title: 'Refer a friend', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function ReferralsPage() {
  await requireSignedIn('/me/referrals');
  const me = await getReferralService()?.mine();
  if (!me) return <ErrorState body="Referrals are not switched on yet." />;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  const proto = h.get('x-forwarded-proto') ?? 'http';
  const r = me.rates;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Refer a friend</h1>
      <Card as="section" aria-labelledby="how-h" className="flex flex-col gap-2">
        <h2 id="how-h" className="text-lg font-bold">
          How it works
        </h2>
        <ul className="list-disc pl-5 text-sm">
          <li>
            You earn {r.tier1}% of your friend’s installation price, without the battery. From your
            3rd finished referral in a year it is {r.tier2}%, and from the 6th {r.tier3}%.
          </li>
          <li>Only installers who join the referral programme give a reward.</li>
          <li>Your friend must contact the installer within 90 days of opening your link.</li>
          <li>
            The reward counts when the installation is finished, every stage is paid through VServe,
            and 14 days have passed. A refund cancels it.
          </li>
          <li>
            VServe sends rewards once a month, from {formatCentavos(me.minPayoutCentavos)}, by GCash
            or bank.
          </li>
          <li>You cannot refer yourself or someone at your own address.</li>
        </ul>
      </Card>
      {me.code ? (
        <Card as="section" aria-labelledby="code-h" className="flex flex-col gap-2">
          <h2 id="code-h" className="text-lg font-bold">
            Your code: <span className="font-mono">{me.code}</span>
          </h2>
          <ShareLink url={`${proto}://${host}/r/${me.code.toLowerCase()}`} />
        </Card>
      ) : me.eligible ? (
        <ActionForm action={getCodeAction} label="Get your code">
          <SubmitButton>Get my code</SubmitButton>
        </ActionForm>
      ) : me.application ? (
        <p className="font-bold">
          {me.application === 'pending'
            ? 'VServe is checking your ambassador application.'
            : 'Your ambassador application was not approved.'}
        </p>
      ) : (
        <Card as="section" aria-labelledby="amb-h" className="flex flex-col gap-2">
          <h2 id="amb-h" className="text-lg font-bold">
            Become an ambassador
          </h2>
          <p className="text-sm">
            Codes are for customers with a finished installation, and for ambassadors VServe
            approves.
          </p>
          <AmbassadorForm />
        </Card>
      )}
      {me.eligible ? (
        <>
          <Card as="section" aria-labelledby="ref-h" className="flex flex-col gap-2">
            <h2 id="ref-h" className="text-lg font-bold">
              Your referrals
            </h2>
            <p>
              Ready to be paid: <strong>{formatCentavos(me.balanceCentavos, true)}</strong>
            </p>
            {me.referrals.length ? (
              <ul className="flex flex-col text-sm">
                {me.referrals.map((x) => (
                  <li key={x.id} className="border-t border-line py-2">
                    Friend who accepted a proposal on {day(x.createdAt)}:{' '}
                    <strong>{REFERRAL_STATUS[x.status]}</strong>
                    {x.amountCentavos && x.status !== 'reversed'
                      ? ` · ${formatCentavos(x.amountCentavos, true)} (${x.pct}%)`
                      : ''}
                    {x.reason ? ` · ${x.reason}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No friend has accepted a proposal yet.</p>
            )}
            {me.payouts.map((x) => (
              <p key={x.reference + x.at} className="text-sm">
                Sent {day(x.at)}: {formatCentavos(x.amountCentavos, true)}, reference {x.reference}
              </p>
            ))}
          </Card>
          <Card as="section" aria-labelledby="pay-h" className="flex flex-col gap-2">
            <h2 id="pay-h" className="text-lg font-bold">
              Where to send rewards
            </h2>
            <PayoutDetailsForm details={me.details} />
          </Card>
        </>
      ) : null}
    </div>
  );
}
