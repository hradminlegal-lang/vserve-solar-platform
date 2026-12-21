import { Card, Chip, ErrorState, formatCentavos, KeyValue, Select } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { setLoanStatusAction } from '@/lib/financing/actions';
import { getFinanceService } from '@/lib/financing/service';
import { BORROWER_TYPES, INCOME_RANGES, LOAN_STATUS, NEXT_STATUS } from '@/lib/financing/types';

export const metadata = { title: 'Loan application', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const day = (iso: string) =>
  new Date(`${iso}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
  });
const dash = (v: string | null | undefined) => (v ? v : '—');

/** The lender package, for VServe staff to send by hand. Opening it is logged. */
export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const svc = getFinanceService();
  if (!svc) return <ErrorState body="Financing is not switched on." />;
  const a = /^[0-9a-f-]{36}$/i.test(id) ? await svc.loanPackage(id) : null;
  if (!a) notFound();
  const next = NEXT_STATUS[a.status];
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href="/admin/financing"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4 print:hidden"
      >
        ← Financing
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">
          Loan application: {a.lender}, {a.productName}
        </h1>
        <Chip tone="sun">{LOAN_STATUS[a.status]}</Chip>
      </div>
      <p className="text-sm text-muted">
        Sent {when(a.createdAt)}. Consent to share with {a.lender} given {when(a.consentAt)}.
        {a.statusNote ? ` Note: ${a.statusNote}` : ''}
      </p>

      <Card as="section" aria-labelledby="pkg-h" className="flex flex-col gap-2">
        <h2 id="pkg-h" className="text-lg font-bold">
          Lender package
        </h2>
        <p className="text-xs text-muted">
          Sensitive personal information. Send it only to {a.lender}
          {a.lenderContact ? ` (${a.lenderContact})` : ''}, and only for this application.
        </p>
        <KeyValue
          items={[
            { label: 'Name', value: dash(a.contact.name) },
            { label: 'Mobile', value: dash(a.contact.phone) },
            { label: 'Email', value: dash(a.contact.email) },
            {
              label: 'Property',
              value:
                [a.property.address, a.property.barangay, a.property.city, a.property.province]
                  .filter(Boolean)
                  .join(', ') || '—',
            },
            { label: 'Property type', value: dash(a.property.propertyType) },
            { label: 'Solar company', value: dash(a.company) },
            { label: 'System price', value: formatCentavos(a.priceCentavos) },
            { label: 'Down payment', value: formatCentavos(a.downCentavos) },
            {
              label: 'Loan asked',
              value: `${formatCentavos(a.loanCentavos)} over ${a.termYears} years`,
            },
            {
              label: 'Estimated payment',
              value: `${formatCentavos(a.monthlyPaymentCentavos)} a month at ${a.annualRatePct}% (as of ${day(a.checkedOn)})`,
            },
            { label: 'Work', value: BORROWER_TYPES[a.employmentType] },
            ...(a.purged
              ? [{ label: 'Financial details', value: 'Deleted after the retention period' }]
              : [
                  {
                    label: 'Income range',
                    value: a.incomeRange ? INCOME_RANGES[a.incomeRange] : '—',
                  },
                  {
                    label: 'Monthly income',
                    value: a.incomeCentavos === null ? '—' : formatCentavos(a.incomeCentavos),
                  },
                  {
                    label: 'Loan payments now',
                    value: a.debtsCentavos === null ? '—' : formatCentavos(a.debtsCentavos),
                  },
                  { label: 'Membership number', value: dash(a.membership) },
                ]),
            {
              label: 'Documents ready',
              value: a.requiredDocuments.length
                ? a.requiredDocuments
                    .map((d) => `${d}: ${a.documentsReady.includes(d) ? 'ready' : 'not yet'}`)
                    .join('; ')
                : 'None listed',
            },
          ]}
        />
        <a
          href={a.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-12 w-fit items-center text-sm underline underline-offset-4 print:hidden"
        >
          Lender’s published terms
        </a>
      </Card>

      {next.length ? (
        <Card as="section" aria-labelledby="st-h" className="flex flex-col gap-2 print:hidden">
          <h2 id="st-h" className="text-lg font-bold">
            Update the status
          </h2>
          <ActionForm action={setLoanStatusAction} hidden={{ id: a.id }} label="Loan status">
            <Select
              name="status"
              label="New status"
              options={next.map((s) => ({ value: s, label: LOAN_STATUS[s] }))}
            />
            <TextArea
              name="note"
              label="Note for the customer (needed to decline or close)"
              maxLength={500}
            />
            <SubmitButton>Save status</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
