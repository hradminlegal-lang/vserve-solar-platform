import { Card, EmptyState, ErrorState, formatCentavos, Input } from '@vserve/ui';
import { ResolveForm } from '@/components/market/sale-forms';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import {
  odooRetryAction,
  payoutPaidAction,
  refundDoneAction,
  refundRetryAction,
} from '@/lib/market/sale-actions';
import { getSaleService } from '@/lib/market/sales';

export const metadata = { title: 'Orders and payouts' };
export const dynamic = 'force-dynamic';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });
const php = (c: number) => formatCentavos(c, true);

/** VServe staff: disputes to decide, payouts to send, refunds and Odoo orders that need a person. */
export default async function SalesAdminPage() {
  const svc = getSaleService();
  const q = await svc?.queue();
  if (!svc || !q) return <ErrorState body="The marketplace is not switched on." />;
  const disputes = await Promise.all(
    q.disputes.map(async (d) => ({ ...d, urls: await svc.photoUrls(d.photos) })),
  );
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold">Orders and payouts</h1>

      <section aria-labelledby="d-h" className="flex flex-col gap-2">
        <h2 id="d-h" className="font-display text-lg font-bold">
          Disputes to decide ({disputes.length})
        </h2>
        {disputes.length === 0 ? (
          <EmptyState
            title="No open disputes"
            body="Problems that buyers or sellers report show here."
          />
        ) : (
          disputes.map((d) => (
            <Card key={d.id} className="flex flex-col gap-2">
              <p className="font-bold">
                {d.label} · {d.sellerName} · {php(d.totalCentavos)}
              </p>
              <p className="text-sm text-muted">
                Reported by the {d.openedRole}. Decide by {day(d.dueAt)}.
              </p>
              {d.upheld12m >= 3 ? (
                <p className="text-sm font-bold">
                  {d.upheld12m} disputes against this seller were upheld in the last 12 months.
                  Review its verification level.
                </p>
              ) : null}
              <p className="whitespace-pre-line">{d.reason}</p>
              {d.urls.map((url, n) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center underline underline-offset-4"
                >
                  Photo {n + 1}
                </a>
              ))}
              <ResolveForm id={d.id} label={d.label} total={php(d.totalCentavos)} />
            </Card>
          ))
        )}
      </section>

      <section aria-labelledby="p-h" className="flex flex-col gap-2">
        <h2 id="p-h" className="font-display text-lg font-bold">
          Payouts to send ({q.payouts.length})
        </h2>
        <p className="text-sm text-muted">
          Send each amount by bank transfer, then write the reference here. The seller gets an
          email.
        </p>
        {q.payouts.length === 0 ? (
          <EmptyState title="Nothing to send" body="Released payments show here." />
        ) : (
          q.payouts.map((p) => (
            <Card key={p.id} className="flex flex-col gap-2">
              <p className="font-bold">
                {p.sellerName}: {php(p.amountCentavos)}
              </p>
              <p className="text-sm text-muted">
                {p.label} · {php(p.grossCentavos)} less {php(p.commissionCentavos)} commission
                {p.referralCentavos ? ` and ${php(p.referralCentavos)} referral reward` : ''} ·
                released {day(p.createdAt)}
              </p>
              <ActionForm
                action={payoutPaidAction}
                hidden={{ id: p.id }}
                label={`Payout for ${p.label}`}
              >
                <Input name="reference" label="Transfer reference" required maxLength={200} />
                <SubmitButton variant="secondary">Mark as sent</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </section>

      <section aria-labelledby="r-h" className="flex flex-col gap-2">
        <h2 id="r-h" className="font-display text-lg font-bold">
          Refunds not finished ({q.refunds.length})
        </h2>
        <p className="text-sm text-muted">
          Refunds go out through PayMongo every 15 minutes. If one fails, refund it by hand and
          write the reference here.
        </p>
        {q.refunds.length === 0 ? (
          <EmptyState title="No refunds waiting" body="Refunds that are not finished show here." />
        ) : (
          q.refunds.map((r) => (
            <Card key={r.id} className="flex flex-col gap-2">
              <p className="font-bold">
                {r.label}: {php(r.amountCentavos)}
              </p>
              <p className="text-sm text-muted [overflow-wrap:anywhere]">
                {r.reason} · payment {r.paymentId} ·{' '}
                {r.status === 'pending'
                  ? 'waiting to be sent'
                  : r.status === 'failed'
                    ? `failed (${r.error ?? 'no reason given'})`
                    : r.providerRefundId
                      ? 'PayMongo is working on it'
                      : 'no clear answer: check PayMongo before refunding by hand'}
              </p>
              {r.status === 'failed' ? (
                <ActionForm
                  action={refundRetryAction}
                  hidden={{ id: r.id }}
                  label={`Try the refund for ${r.label} again`}
                >
                  <SubmitButton variant="secondary">Try again</SubmitButton>
                </ActionForm>
              ) : null}
              {r.status !== 'pending' || r.paymentId === 'pay_test' ? (
                <ActionForm
                  action={refundDoneAction}
                  hidden={{ id: r.id }}
                  label={`Refund for ${r.label}`}
                >
                  <Input name="reference" label="Refund reference" required maxLength={200} />
                  <SubmitButton variant="secondary">I refunded it by hand</SubmitButton>
                </ActionForm>
              ) : null}
            </Card>
          ))
        )}
      </section>

      <section aria-labelledby="o-h" className="flex flex-col gap-2">
        <h2 id="o-h" className="font-display text-lg font-bold">
          Waiting for Odoo ({q.odoo.length})
        </h2>
        {q.odoo.length === 0 ? (
          <EmptyState
            title="Odoo is up to date"
            body="VServe’s own shop orders wait here until Odoo has them."
          />
        ) : (
          q.odoo.map((j) => (
            <Card key={j.id} className="flex flex-col gap-2">
              <p className="font-bold">
                {j.kind === 'order' ? 'Order' : 'Cancelled order'} {j.label}
              </p>
              <p className="text-sm text-muted">
                {j.status === 'failed' ? 'Stopped' : 'Waiting'} after {j.attempts}{' '}
                {j.attempts === 1 ? 'try' : 'tries'}
                {j.error ? `: ${j.error}` : ''}
              </p>
              <ActionForm
                action={odooRetryAction}
                hidden={{ id: j.id }}
                label={`Send ${j.label} to Odoo again`}
              >
                <SubmitButton variant="secondary">Send again</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </section>
    </div>
  );
}
