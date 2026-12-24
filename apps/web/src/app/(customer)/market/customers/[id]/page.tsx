import { ErrorState, formatCentavos, formatNumber, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { customerTitle } from '@/components/board/lists';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { getAccountService } from '@/lib/auth';
import { getCompanyService } from '@/lib/companies';
import { takeCustomerAction } from '@/lib/requests/actions';
import { getRequestService } from '@/lib/requests/service';
import { GOALS, PROPERTY_TYPES, ROOF_TYPES, type TakeBlock } from '@/lib/requests/types';

export const metadata = { title: 'Customer who wants solar', robots: { index: false } };
export const dynamic = 'force-dynamic';

const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';
const button =
  'inline-flex min-h-14 items-center justify-center rounded-2xl bg-sun px-6 text-lg font-bold text-sun-ink';
const WHY: Record<Exclude<TakeBlock, 'sign_in' | 'not_company' | 'have'>, string> = {
  not_installer: 'Only solar installers can send this customer an offer.',
  not_checked: 'VServe checks your company first. Upload its papers in Settings.',
  sample: 'This is a sample. It shows how the marketplace looks.',
  own: 'This is your own request.',
  closed: 'This request is closed.',
  role: 'The owner, an admin or sales can take this customer.',
  full: 'Three companies already have this customer.',
  area: 'This city is not on your profile. Add it in Settings if you work there.',
};

export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ company?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const svc = getRequestService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const signedIn = await getAccountService()?.currentUserId();
  const mine = signedIn ? ((await getCompanyService()?.myCompanies()) ?? []) : [];
  const company = mine.find((c) => c.slug === sp.company) ?? mine[0];
  const [c] = await svc.openCustomers({ id, companyId: company?.id });
  if (!c) notFound();
  const k = c.card;
  const credits =
    company && c.blocked === null ? (await svc.marketplace(company.id)).credits : null;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <Link href="/market?show=customers" className={link}>
        Back to customers
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-3xl leading-tight sm:text-4xl">{customerTitle(c)}</h1>
        <p className="flex flex-wrap gap-2 text-sm">
          {c.sample ? (
            <span className="rounded-full bg-warn-soft px-3 py-0.5 font-bold">Sample</span>
          ) : null}
          <span className="rounded-full bg-sunken px-3 py-0.5">
            {c.placesLeft} of 3 {c.placesLeft === 1 ? 'place' : 'places'} left
          </span>
        </p>
      </header>
      <KeyValue
        items={[
          {
            label: 'Area',
            value: k ? [k.barangay, k.city, k.province].filter(Boolean).join(', ') : c.city,
          },
          {
            label: 'Average use',
            value: c.avgMonthlyKwh ? `${formatNumber(c.avgMonthlyKwh)} kWh a month` : 'Not given',
          },
          {
            label: 'Budget',
            value: c.budgetCentavos ? `Up to ${formatCentavos(c.budgetCentavos)}` : 'Not given',
          },
          ...(k
            ? [
                {
                  label: 'Place',
                  value:
                    PROPERTY_TYPES.find((x) => x.value === k.property_type)?.label ?? 'Not given',
                },
                {
                  label: 'Roof',
                  value: `${ROOF_TYPES.find((x) => x.value === k.roof_type)?.label ?? 'Not given'}${k.roof?.est_kwp ? `, fits about ${k.roof.est_kwp} kWp` : ''}`,
                },
                {
                  label: 'Wants',
                  value: GOALS.find((x) => x.value === k.goal)?.label ?? 'Not given',
                },
                {
                  label: 'When',
                  value: k.timeline_months ? `Within ${k.timeline_months} months` : 'Not sure yet',
                },
                { label: 'Loan', value: k.financing_interest ? 'Interested' : 'No' },
              ]
            : []),
        ]}
      />
      {k?.notes ? (
        <p className="rounded-2xl bg-sunken px-5 py-4">Customer note: {k.notes}</p>
      ) : null}
      {k ? null : (
        <p className="text-muted">
          Checked installers also see the roof, the barangay and what the customer wants. Nobody
          sees the name, phone number or address before taking a place.
        </p>
      )}

      {c.blocked === 'sign_in' ? (
        <div className="flex flex-col gap-2">
          <Link
            href={`/sign-in?${new URLSearchParams({ next: `/market/customers/${c.id}` })}`}
            className={button}
          >
            Sign in to send an offer
          </Link>
          <Link href="/start/company" className={link}>
            New here? Join as a company
          </Link>
        </div>
      ) : c.blocked === 'not_company' ? (
        <div className="flex flex-col gap-2">
          <p>Only checked solar companies can send an offer.</p>
          <Link href="/start/company" className={button}>
            Join as a company
          </Link>
        </div>
      ) : c.blocked === 'have' ? (
        <WarningBanner tone="good" title="This customer is yours">
          {c.leadId && company ? (
            <Link
              href={`/w/${company.slug}/leads/${c.leadId}`}
              className="font-bold underline underline-offset-4"
            >
              Open the lead
            </Link>
          ) : null}
        </WarningBanner>
      ) : c.blocked ? (
        <WarningBanner title={WHY[c.blocked]} />
      ) : (
        <section aria-labelledby="take-h" className="flex flex-col gap-3">
          <h2 id="take-h" className="font-display text-2xl">
            Take this customer for {company!.name}?
          </h2>
          <p>
            It costs 1 credit. You see the name and mobile number at once, and the customer waits
            for your offer. You have {credits} {credits === 1 ? 'credit' : 'credits'}.
          </p>
          <ActionForm
            action={takeCustomerAction}
            hidden={{ request: c.id, companyId: company!.id, company: company!.slug }}
            label="Take this customer"
          >
            <SubmitButton fullWidth disabled={!credits}>
              Take this customer (1 credit)
            </SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
