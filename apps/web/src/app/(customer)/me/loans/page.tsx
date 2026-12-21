import {
  Card,
  Chip,
  EmptyState,
  ErrorState,
  formatCentavos,
  KeyValue,
  WarningBanner,
} from '@vserve/ui';
import Link from 'next/link';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { proceedWithoutLoanAction, withdrawLoanAction } from '@/lib/financing/actions';
import { getFinanceService } from '@/lib/financing/service';
import { BORROWER_TYPES, INCOME_RANGES, LOAN_STATUS, PENDING } from '@/lib/financing/types';

export const metadata = { title: 'My loan applications', robots: { index: false } };
export const dynamic = 'force-dynamic';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });
const day = (iso: string) => when(`${iso}T12:00:00+08:00`);
const TONE = {
  submitted: 'sun',
  sent: 'sun',
  contacted: 'sun',
  approved: 'good',
  declined: 'bad',
  withdrawn: 'neutral',
} as const;

export default async function MyLoansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireSignedIn('/me/loans');
  const { sent } = await searchParams;
  const svc = getFinanceService();
  if (!svc) return <ErrorState body="Financing is not switched on yet." />;
  const apps = await svc.myApplications();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">My loan applications</h1>
      {sent ? (
        <WarningBanner tone="good" title="Application sent to VServe">
          We check it and send it to the lender. You get an email when it moves.
        </WarningBanner>
      ) : null}
      {apps.length === 0 ? (
        <EmptyState
          title="No loan applications"
          body="Compare loans for a system price, then check if you qualify."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {apps.map((a) => {
            const pending = PENDING.includes(a.status);
            return (
              <li key={a.id}>
                <Card className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-lg font-bold">
                      {a.lender}, {a.productName}
                    </h2>
                    <Chip tone={TONE[a.status]}>{LOAN_STATUS[a.status]}</Chip>
                  </div>
                  {a.statusNote ? <p className="text-sm">{a.statusNote}</p> : null}
                  <KeyValue
                    items={[
                      {
                        label: 'Monthly payment',
                        value: `${formatCentavos(a.monthlyPaymentCentavos)} for ${a.termYears} years`,
                      },
                      {
                        label: 'Loan',
                        value: `${formatCentavos(a.loanCentavos)} (${formatCentavos(a.downCentavos)} down)`,
                      },
                      { label: 'Rate', value: `${a.annualRatePct}% as of ${day(a.checkedOn)}` },
                      { label: 'Your work', value: BORROWER_TYPES[a.employmentType] },
                      ...(a.purged
                        ? []
                        : [
                            {
                              label: 'Income range',
                              value: a.incomeRange ? INCOME_RANGES[a.incomeRange] : '—',
                            },
                            ...(a.incomeCentavos !== null
                              ? [
                                  {
                                    label: 'Monthly income',
                                    value: formatCentavos(a.incomeCentavos),
                                  },
                                ]
                              : []),
                            ...(a.debtsCentavos !== null
                              ? [
                                  {
                                    label: 'Loan payments now',
                                    value: formatCentavos(a.debtsCentavos),
                                  },
                                ]
                              : []),
                          ]),
                      { label: 'Sent', value: when(a.createdAt) },
                      { label: 'Last update', value: when(a.statusChangedAt) },
                    ]}
                  />
                  {a.purged ? (
                    <p className="text-xs text-muted">
                      Your income, debts and membership number were deleted 6 months after this
                      application closed.
                    </p>
                  ) : null}
                  {pending && a.proposalId && !a.proceedWithoutLoan ? (
                    <ActionForm
                      action={proceedWithoutLoanAction}
                      hidden={{ id: a.id }}
                      label="Go ahead without waiting"
                    >
                      <p className="text-sm">
                        The company cannot start your contract while this loan is pending, unless
                        you choose to go ahead.
                      </p>
                      <SubmitButton variant="secondary">Go ahead without waiting</SubmitButton>
                    </ActionForm>
                  ) : null}
                  {pending && a.proceedWithoutLoan ? (
                    <p className="text-sm">You chose to go ahead without waiting for this loan.</p>
                  ) : null}
                  {pending ? (
                    <ActionForm
                      action={withdrawLoanAction}
                      hidden={{ id: a.id }}
                      label="Withdraw application"
                    >
                      <SubmitButton variant="ghost">Withdraw this application</SubmitButton>
                    </ActionForm>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Link
        href="/financing"
        className="inline-flex min-h-12 w-fit items-center underline underline-offset-4"
      >
        Compare loans
      </Link>
    </div>
  );
}
