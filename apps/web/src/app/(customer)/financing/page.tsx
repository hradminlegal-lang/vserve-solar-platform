import { Card, Chip, EmptyState, ErrorState, formatPhp, Input, Select } from '@vserve/ui';
import Link from 'next/link';
import { AffordForm } from '@/components/financing/afford-form';
import { buildOffers } from '@/lib/financing/offers';
import { getFinanceService } from '@/lib/financing/service';
import { BORROWER_TYPES, type BorrowerType } from '@/lib/financing/types';
import { loadCalcSettings } from '@/lib/settings';

export const metadata = {
  title: 'How to pay for solar',
  description: 'Compare loans for a solar system: monthly payment against your bill savings.',
};
export const dynamic = 'force-dynamic';

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const day = (iso: string) =>
  new Date(`${iso}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${formatPhp(Math.abs(v))}`;

/** Screen C4: how to pay. Monthly payment against monthly savings for each listed loan. */
export default async function FinancingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const svc = getFinanceService();
  if (!svc) return <ErrorState body="Financing is not switched on yet." />;
  const price = Number(one(sp.price).replace(/[,₱\s]/g, ''));
  const savings = Math.max(0, Number(one(sp.savings).replace(/[,₱\s]/g, '')) || 0);
  const borrower = (
    one(sp.borrower) in BORROWER_TYPES ? one(sp.borrower) : null
  ) as BorrowerType | null;
  const proposal = /^[0-9a-f-]{36}$/i.test(one(sp.proposal)) ? one(sp.proposal) : null;
  const option = proposal && /^\d{1,2}$/.test(one(sp.option)) ? Number(one(sp.option)) : null;
  const hasPrice = Number.isFinite(price) && price > 0 && price <= 100_000_000;
  const [products, settings] = await Promise.all([svc.products(), loadCalcSettings()]);
  const offers = hasPrice ? buildOffers(products, price, savings, borrower) : [];
  const dates = [...new Set(products.map((p) => p.checkedOn))].sort();
  const fees = products.filter((p) => p.referralFeeNote);
  const keep = (extra: Record<string, string>) =>
    new URLSearchParams({
      price: String(price),
      savings: String(savings),
      ...(proposal ? { proposal, option: String(option ?? '') } : {}),
      ...(borrower ? { borrower } : {}),
      ...extra,
    }).toString();

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">How to pay</h1>

      {!hasPrice ? (
        <Card as="section" className="flex flex-col gap-3" aria-label="Your system">
          <p>
            Enter the system price and what it saves you each month. Get both from a calculator
            result or a proposal.
          </p>
          <form method="get" className="flex flex-col gap-3" aria-label="System price">
            <Input name="price" label="System price (₱)" inputMode="decimal" required />
            <Input name="savings" label="Bill savings a month (₱)" inputMode="decimal" />
            <button
              type="submit"
              className="min-h-12 rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
            >
              Show loan options
            </button>
          </form>
          <Link
            href="/calculators/bill-to-system"
            className="inline-flex min-h-12 items-center underline underline-offset-4"
          >
            Work out a system from your bill
          </Link>
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-1">
            <p className="text-muted" data-testid="fin-summary">
              {formatPhp(price)} system
              {savings ? ` · saves ~${formatPhp(savings)}/month` : ''}
            </p>
            <p className="font-bold">
              {products.length} {products.length === 1 ? 'option' : 'options'}
              {dates.length ? ` checked ${dates.map(day).join(', ')}` : ''}
            </p>
            <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Your work">
              <input type="hidden" name="price" value={price} />
              <input type="hidden" name="savings" value={savings} />
              {proposal ? <input type="hidden" name="proposal" value={proposal} /> : null}
              {proposal ? <input type="hidden" name="option" value={option ?? ''} /> : null}
              <div className="min-w-48 flex-1">
                <Select
                  name="borrower"
                  label="Your work (to check who can apply)"
                  defaultValue={borrower ?? ''}
                  options={[
                    { value: '', label: 'Any' },
                    ...Object.entries(BORROWER_TYPES).map(([value, label]) => ({ value, label })),
                  ]}
                />
              </div>
              <button
                type="submit"
                className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
              >
                Update
              </button>
            </form>
          </Card>

          {offers.length === 0 ? (
            <EmptyState
              title="No loans listed right now"
              body="VServe lists loans only while their published terms are less than 60 days old. Ask the solar company about payment terms, or check again soon."
            />
          ) : (
            <ul className="flex flex-col gap-3" aria-label="Loan options">
              {offers.map((o) => (
                <li key={o.productId}>
                  <Card
                    className={`flex flex-col gap-1 ${o.eligible ? (o.monthlyCashFlowPhp >= 0 && savings ? 'border-good' : '') : 'border-dashed bg-sunken'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-bold">
                        {o.lender}, {o.productName}
                      </h2>
                      {o.eligible ? (
                        savings ? (
                          <Chip tone={o.monthlyCashFlowPhp >= 0 ? 'good' : 'bad'}>
                            <span className="sr-only">Savings minus payment: </span>
                            {signed(o.monthlyCashFlowPhp)}/mo
                          </Chip>
                        ) : null
                      ) : (
                        <Chip>Not eligible</Chip>
                      )}
                    </div>
                    {o.eligible ? (
                      <>
                        <p className="text-sm text-muted">
                          {o.annualRatePct}% {o.rateType === 'variable' ? 'variable' : 'fixed'}
                          {o.fixedYears ? ` for ${o.fixedYears} years` : ''} · {o.termYears} years
                          {o.minDownPct ? ` · ${o.minDownPct}% down` : ''}
                          {o.otherTerms.length ? ` · also ${o.otherTerms.join(', ')} years` : ''}
                        </p>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-xl" data-testid="offer-monthly">
                            {formatPhp(o.monthlyPaymentPhp)}/month
                          </p>
                          <p className="text-sm text-muted">
                            {o.downPhp > 0
                              ? `${formatPhp(o.upfrontPhp)} upfront`
                              : o.feesPhp > 0
                                ? `${formatPhp(o.feesPhp)} fees`
                                : 'No down payment or fees listed'}
                          </p>
                        </div>
                        {o.membershipRequired ? (
                          <p className="text-sm">For {o.membershipRequired}.</p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-sm text-muted">{o.reasons.join('. ')}</p>
                    )}
                    <p className="text-xs text-muted">
                      Rate as of {day(o.checkedOn)}, from the{' '}
                      <a
                        href={o.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2"
                      >
                        lender’s published terms
                      </a>
                      .
                    </p>
                    {o.eligible ? (
                      <Link
                        href={`/financing/apply/${o.productId}?${keep({ term: String(o.termYears) })}`}
                        className="inline-flex min-h-12 w-fit items-center font-bold underline underline-offset-4"
                      >
                        Check if I qualify<span className="sr-only"> for {o.lender}</span>
                      </Link>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ul>
          )}

          <AffordForm
            price={price}
            savings={savings}
            borrower={borrower}
            maxDtiPct={settings.finance.maxDtiPct}
          />
        </>
      )}

      <section aria-labelledby="disc-h" className="flex flex-col gap-1 text-sm">
        <h2 id="disc-h" className="font-bold">
          About these loans
        </h2>
        <p>
          VServe does not lend and does not promise approval. The lender makes the decision. Rates
          come from each lender’s published terms; loans not checked in the last 60 days are hidden.
        </p>
        {fees.length ? (
          <ul className="list-disc pl-5">
            {fees.map((p) => (
              <li key={p.id}>{p.referralFeeNote}</li>
            ))}
          </ul>
        ) : (
          <p data-testid="referral-disclosure">VServe gets no referral fees from lenders today.</p>
        )}
        <Link
          href="/me/loans"
          className="inline-flex min-h-12 w-fit items-center underline underline-offset-4"
        >
          My loan applications
        </Link>
      </section>
    </div>
  );
}
