import { Card, ErrorState, formatPhp, KeyValue } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApplyForm } from '@/components/financing/apply-form';
import { requireSignedIn } from '@/lib/companies/guard';
import { buildOffers } from '@/lib/financing/offers';
import { getFinanceService } from '@/lib/financing/service';

export const metadata = { title: 'Check if you qualify', robots: { index: false } };
export const dynamic = 'force-dynamic';

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const day = (iso: string) =>
  new Date(`${iso}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
  });

/** Pre-qualification for one loan: documents checklist, consent, then VServe sends it to the lender. */
export default async function ApplyPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<SP>;
}) {
  const { productId } = await params;
  const sp = await searchParams;
  const qs = new URLSearchParams(
    Object.entries(sp).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  ).toString();
  await requireSignedIn(`/financing/apply/${productId}${qs ? `?${qs}` : ''}`);
  const svc = getFinanceService();
  if (!svc) return <ErrorState body="Financing is not switched on yet." />;
  const product = (await svc.products()).find((p) => p.id === productId);
  if (!product) notFound();
  const price = Number(one(sp.price));
  const savings = Math.max(0, Number(one(sp.savings)) || 0);
  const proposal = /^[0-9a-f-]{36}$/i.test(one(sp.proposal)) ? one(sp.proposal) : null;
  const option = proposal && /^\d{1,2}$/.test(one(sp.option)) ? Number(one(sp.option)) : null;
  if (!(price > 0)) notFound();
  const [offer] = buildOffers([product], price, savings);
  const term = product.termYears.includes(Number(one(sp.term)))
    ? Number(one(sp.term))
    : offer!.termYears;
  const back = `/financing?${new URLSearchParams({
    price: String(price),
    savings: String(savings),
    ...(proposal ? { proposal, option: String(option ?? '') } : {}),
  }).toString()}`;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href={back}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← All loan options
      </Link>
      <h1 className="font-display text-2xl font-extrabold">
        {product.lender}, {product.productName}
      </h1>
      <Card className="flex flex-col gap-2">
        <KeyValue
          items={[
            { label: 'System price', value: formatPhp(price) },
            {
              label: 'Rate',
              value: `${product.annualRatePct}% a year, ${product.rateType}${product.fixedYears ? ` for ${product.fixedYears} years` : ''}`,
            },
            {
              label: 'Down payment',
              value: `${product.minDownPct}% (${formatPhp(offer!.downPhp)})`,
            },
            { label: 'Loan', value: formatPhp(offer!.loanPhp) },
            ...(product.feesPct
              ? [{ label: 'Fees', value: `${product.feesPct}% of the loan` }]
              : []),
          ]}
        />
        <p className="text-xs text-muted">
          Rate as of {day(product.checkedOn)}, from the{' '}
          <a
            href={product.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            lender’s published terms
          </a>
          .{proposal ? ' The price is taken from the proposal you chose.' : ''}
        </p>
        {offer!.eligible ? null : (
          <p className="font-bold">Not eligible: {offer!.reasons.join('. ')}.</p>
        )}
      </Card>
      <p className="text-sm">
        VServe checks your application, then sends it to {product.lender}. They contact you and make
        the decision. You can follow it under My loan applications.
      </p>
      <ApplyForm
        productId={product.id}
        lender={product.lender}
        productName={product.productName}
        terms={product.termYears}
        defaultTerm={term}
        price={price}
        proposal={proposal}
        option={option}
        membershipRequired={product.membershipRequired}
        documents={product.requiredDocuments}
      />
    </div>
  );
}
