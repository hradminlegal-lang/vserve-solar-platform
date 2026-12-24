import {
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Input,
  NumberInput,
  Select,
  formatCentavos,
} from '@vserve/ui';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { TextArea } from '@/components/crm/lead/text-area';
import {
  moderateTechReviewAction,
  priceQuoteAction,
  resolveDisputeAction,
  reviewTechnicianAction,
} from '@/lib/services/actions';
import { manilaDate, manilaTime } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { FLAG_TEXT } from '@/lib/reviews';
import { DISPUTE_TEXT, SERVICE_LABEL } from '@/lib/services/types';

export const metadata = { title: 'Service marketplace' };
export const dynamic = 'force-dynamic';

function Section({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="font-display text-lg font-bold">
        {title} ({count})
      </h2>
      {children}
    </section>
  );
}

export default async function ServicesAdminPage() {
  const svc = getMarketService();
  if (!svc) return <ErrorState body="The service marketplace is not switched on." />;
  const q = await svc.adminQueue();
  const docs = await svc.signedUrls(
    q.applications.flatMap((t) =>
      [t.idDocumentPath, t.licenceDocumentPath].filter((p): p is string => Boolean(p)),
    ),
  );

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-extrabold">Service marketplace</h1>

      <Section id="apps-h" title="Technician applications" count={q.applications.length}>
        {q.applications.length === 0 ? (
          <EmptyState
            title="No applications waiting"
            body="New technician applications appear here."
          />
        ) : (
          q.applications.map((t) => (
            <Card key={t.id} className="flex flex-col gap-2">
              <h3 className="font-bold">
                {t.displayName} · {t.kind === 'company' ? 'Company' : 'Individual'}
              </h3>
              <p className="text-sm">
                {t.licenceType} {t.licenceNo} · valid until{' '}
                {t.licenceExpiry ? manilaDate(t.licenceExpiry) : '—'} · {t.baseCity}
              </p>
              <p className="flex flex-wrap gap-3 text-sm">
                {t.idDocumentPath ? (
                  docs[t.idDocumentPath] ? (
                    <a
                      href={docs[t.idDocumentPath]}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-12 items-center underline"
                    >
                      Open ID
                    </a>
                  ) : (
                    <span>ID uploaded</span>
                  )
                ) : null}
                {t.licenceDocumentPath ? (
                  docs[t.licenceDocumentPath] ? (
                    <a
                      href={docs[t.licenceDocumentPath]}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-12 items-center underline"
                    >
                      Open licence
                    </a>
                  ) : (
                    <span>Licence uploaded</span>
                  )
                ) : null}
              </p>
              <ActionForm
                action={reviewTechnicianAction}
                hidden={{ techId: t.id }}
                label={`Review ${t.displayName}`}
              >
                <Select
                  name="decision"
                  label="Decision"
                  options={[
                    { value: 'approved', label: 'Approve' },
                    { value: 'rejected', label: 'Reject' },
                  ]}
                />
                <Input name="reason" label="Reason (needed to reject)" />
                <SubmitButton>Save decision</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </Section>

      <Section id="quotes-h" title="Price requests" count={q.quoteRequests.length}>
        {q.quoteRequests.length === 0 ? (
          <EmptyState
            title="No price requests"
            body="Inspection and diagnostics requests, and oversized cleaning jobs, appear here."
          />
        ) : (
          q.quoteRequests.map((b) => (
            <Card key={b.id} className="flex flex-col gap-2">
              <h3 className="font-bold">
                {SERVICE_LABEL[b.service]} · {b.declaredKwp} kWp · {b.city}
              </h3>
              <p className="text-sm text-muted">
                Visit {manilaDate(b.visitDate)} · asked {manilaTime(b.createdAt)}
              </p>
              <ActionForm
                action={priceQuoteAction}
                hidden={{ id: b.id }}
                label={`Set price: ${SERVICE_LABEL[b.service]}, ${b.declaredKwp} kWp, ${b.city}`}
              >
                <NumberInput
                  name="price"
                  label="Customer pays"
                  unit="₱"
                  step="0.01"
                  min="1"
                  required
                />
                <p className="text-sm text-muted">
                  The technician gets 95%. VServe keeps its 5% fee.
                </p>
                <SubmitButton>Send price</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </Section>

      <Section id="reviews-h" title="Reviews to check" count={q.reviews.length}>
        {q.reviews.length === 0 ? (
          <EmptyState
            title="Nothing to check"
            body="Technician reviews that were flagged automatically appear here."
          />
        ) : (
          q.reviews.map((v) => (
            <Card key={v.id} className="flex flex-col gap-2">
              <h3 className="font-bold">
                {v.technician} · {v.rating} of 5 stars
              </h3>
              <p>{v.body}</p>
              <p className="text-sm text-muted">
                Flagged for: {v.flags.map((f) => FLAG_TEXT[f] ?? f).join(', ')}
              </p>
              <ActionForm
                action={moderateTechReviewAction}
                hidden={{ reviewId: v.id }}
                label={`Check review for ${v.technician}`}
              >
                <Select
                  name="decision"
                  label="Decision"
                  options={[
                    { value: 'publish', label: 'Publish' },
                    { value: 'hide', label: 'Remove (counts as removed on the profile)' },
                  ]}
                />
                <TextArea name="note" label="Reason (needed to remove)" maxLength={500} />
                <SubmitButton>Save</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </Section>

      <Section id="disputes-h" title="Disputes" count={q.disputes.length}>
        {q.disputes.length === 0 ? (
          <EmptyState
            title="No open disputes"
            body="Problems reported by customers or technicians appear here."
          />
        ) : (
          q.disputes.map((b) => (
            <Card key={b.id} className="flex flex-col gap-2">
              <h3 className="font-bold">
                {DISPUTE_TEXT[b.dispute.kind]} · {SERVICE_LABEL[b.service]} · {b.city}
              </h3>
              {b.dispute.body ? <p className="text-sm">“{b.dispute.body}”</p> : null}
              <p className="text-sm text-muted">
                Paid {b.priceCentavos !== null ? formatCentavos(b.priceCentavos) : '—'}
              </p>
              <ActionForm
                action={resolveDisputeAction}
                hidden={{ id: b.id }}
                label="Resolve dispute"
              >
                <Select
                  name="outcome"
                  label="Outcome"
                  options={[
                    { value: 'completed', label: 'Work accepted: pay the technician' },
                    { value: 'broadcasted', label: 'Find another technician' },
                    { value: 'cancelled', label: 'Cancel with a refund' },
                  ]}
                />
                <NumberInput
                  name="refund"
                  label="Refund (only when cancelling)"
                  unit="₱"
                  step="0.01"
                  min="0"
                />
                <TextArea name="note" label="What was decided" required maxLength={1000} />
                <Checkbox name="strike" label="Give the technician a strike (3 strikes suspend)" />
                <SubmitButton>Resolve</SubmitButton>
              </ActionForm>
            </Card>
          ))
        )}
      </Section>

      <Section id="refunds-h" title="Refunds to send" count={q.refunds.length}>
        <p className="text-sm text-muted">
          Send these in the PayMongo dashboard. Refunds through the API come later.
        </p>
        {q.refunds.map((r) => (
          <Card
            key={`${r.bookingId}-${r.createdAt}-${r.amountCentavos}`}
            className="flex justify-between gap-3 text-sm"
          >
            <span>{r.reason}</span>
            <strong className="tabular-nums">{formatCentavos(r.amountCentavos)}</strong>
          </Card>
        ))}
      </Section>

      <Section id="payouts-h" title="Payouts to send" count={q.payouts.length}>
        <p className="text-sm text-muted">
          Pay technicians by bank or e-wallet transfer. Payout tracking comes later.
        </p>
        {q.payouts.map((p) => (
          <Card key={p.bookingId} className="flex justify-between gap-3 text-sm">
            <span>{p.technician}</span>
            <strong className="tabular-nums">{formatCentavos(p.amountCentavos)}</strong>
          </Card>
        ))}
      </Section>
    </div>
  );
}
