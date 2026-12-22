import { Card, EmptyState, ErrorState, formatCentavos, Input } from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { day } from '@/lib/delivery/types';
import {
  decideAmbassadorAction,
  payReferrerAction,
  reverseReferralAction,
} from '@/lib/referrals/actions';
import { getReferralService } from '@/lib/referrals/service';
import { REFERRAL_STATUS } from '@/lib/referrals/types';

export const metadata = { title: 'Referrals' };
export const dynamic = 'force-dynamic';

/** VServe staff: ambassador applications, monthly payouts, and reversing a reward. */
export default async function ReferralsAdminPage() {
  const q = await getReferralService()?.queue();
  if (!q) return <ErrorState body="Referrals are not switched on." />;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold">Referrals</h1>
      <section aria-labelledby="a-h" className="flex flex-col gap-2">
        <h2 id="a-h" className="font-display text-lg font-bold">
          Ambassador applications ({q.applications.length})
        </h2>
        {q.applications.length === 0 ? (
          <EmptyState title="No applications" body="People who want a code show here." />
        ) : (
          q.applications.map((a) => (
            <Card key={a.profileId} className="flex flex-col gap-2">
              <p className="font-bold [overflow-wrap:anywhere]">
                {a.name ?? 'No name'} · {a.email}
              </p>
              <p className="whitespace-pre-line text-sm">{a.note}</p>
              <div className="flex flex-wrap gap-2">
                {(['yes', 'no'] as const).map((x) => (
                  <ActionForm
                    key={x}
                    action={decideAmbassadorAction}
                    hidden={{ id: a.profileId, approve: x }}
                    label={`${x === 'yes' ? 'Approve' : 'Decline'} ${a.email}`}
                  >
                    <SubmitButton variant={x === 'yes' ? 'primary' : 'secondary'}>
                      {x === 'yes' ? 'Approve' : 'Decline'}
                    </SubmitButton>
                  </ActionForm>
                ))}
              </div>
            </Card>
          ))
        )}
      </section>
      <section aria-labelledby="p-h" className="flex flex-col gap-2">
        <h2 id="p-h" className="font-display text-lg font-bold">
          Rewards to send ({q.payouts.length})
        </h2>
        <p className="text-sm text-muted">Send these once a month, then write the reference.</p>
        {q.payouts.length === 0 ? (
          <EmptyState title="Nothing to send" body="Balances from ₱500 show here." />
        ) : (
          q.payouts.map((p) => (
            <Card key={p.profileId} className="flex flex-col gap-2">
              <p className="font-bold">
                {p.name ?? p.email}: {formatCentavos(p.amountCentavos, true)}
              </p>
              {p.method ? (
                <>
                  <p className="text-sm">
                    {p.method === 'gcash' ? 'GCash' : p.bankName} · {p.accountName} ·{' '}
                    {p.accountNumber}
                  </p>
                  <ActionForm
                    action={payReferrerAction}
                    hidden={{ id: p.profileId }}
                    label={`Reward for ${p.email}`}
                  >
                    <Input name="reference" label="Transfer reference" required maxLength={200} />
                    <SubmitButton variant="secondary">Mark as sent</SubmitButton>
                  </ActionForm>
                </>
              ) : (
                <p className="text-sm">No GCash or bank details yet. Ask {p.email} to add them.</p>
              )}
            </Card>
          ))
        )}
      </section>
      <section aria-labelledby="r-h" className="flex flex-col gap-2">
        <h2 id="r-h" className="font-display text-lg font-bold">
          Referred jobs ({q.referrals.length})
        </h2>
        {q.referrals.map((r) => (
          <Card key={r.id} className="flex flex-col gap-2">
            <p className="font-bold">
              {r.code} · {r.companyName}
            </p>
            <p className="text-sm">
              {REFERRAL_STATUS[r.status]}
              {r.amountCentavos ? ` · ${formatCentavos(r.amountCentavos, true)}` : ''} · accepted{' '}
              {day(r.createdAt)}
            </p>
            {r.status !== 'reversed' ? (
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center text-sm underline underline-offset-4">
                  Reverse this reward
                </summary>
                <ActionForm
                  action={reverseReferralAction}
                  hidden={{ id: r.id }}
                  label={`Reverse ${r.code}`}
                >
                  <Input
                    name="reason"
                    label="Reason (the referrer sees this)"
                    required
                    minLength={5}
                    maxLength={300}
                  />
                  <SubmitButton variant="secondary">Reverse</SubmitButton>
                </ActionForm>
              </details>
            ) : null}
          </Card>
        ))}
      </section>
    </div>
  );
}
