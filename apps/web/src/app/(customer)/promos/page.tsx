import Link from 'next/link';
import { PersonLabels } from '@/components/site/tools-board';
import { getFinanceService } from '@/lib/financing/service';
import type { LenderProduct } from '@/lib/financing/types';
import { needsRecheck, type Promo, promoDay, PROMOS } from '@/lib/learn/promos';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Promos, loans and rules',
  description:
    'VServe offers, solar loans and government rules that make solar cheaper in the Philippines, each with its source.',
  alternates: { canonical: '/promos' },
};

const years = (t: number[]) =>
  t.length === 1 ? `${t[0]} years to pay` : `${Math.min(...t)} to ${Math.max(...t)} years to pay`;
const peso = (c: number) => `₱${Math.round(c / 100).toLocaleString('en-PH')}`;

export default async function PromosPage() {
  const loans = (await getFinanceService()?.products()) ?? [];
  const now = new Date();
  const group = (g: Promo['group']) => PROMOS.filter((p) => p.group === g);
  return (
    <div className="flex flex-col gap-10">
      <header>
        <h1 className="font-display text-4xl sm:text-5xl">Promos, loans and rules</h1>
        <p className="max-w-[62ch] pt-2 text-lg text-muted">
          What makes solar cheaper or easier now. Every line shows its source and the day we checked
          it.
        </p>
      </header>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-16">
        <div className="flex flex-col gap-10">
          <section aria-labelledby="loans-h">
            <h2 id="loans-h" className="font-display text-3xl">
              Loans for solar
            </h2>
            <p className="py-2 text-muted">
              The lender decides who qualifies. Confirm the terms before you sign.
            </p>
            {loans.length ? (
              <ul>
                {loans.map((l) => (
                  <Loan key={l.id} l={l} />
                ))}
              </ul>
            ) : (
              <p className="border-t border-line py-4">
                We are checking the loan list again. Look here soon.
              </p>
            )}
            <Lines items={group('soon')} now={now} />
          </section>
          <section aria-labelledby="rules-h">
            <h2 id="rules-h" className="pb-2 font-display text-3xl">
              Government rules that help
            </h2>
            <Lines items={group('rule')} now={now} />
          </section>
        </div>
        <aside className="flex flex-col gap-6">
          <section aria-labelledby="vs-h" className="rounded-3xl bg-sun-soft p-5">
            <h2 id="vs-h" className="pb-2 font-display text-3xl">
              From VServe Solar
            </h2>
            <Lines items={group('vserve')} now={now} />
          </section>
          <section className="rounded-3xl bg-navy p-5 text-navy-ink">
            <h2 className="font-display text-2xl">What would a loan cost you?</h2>
            <p className="py-2">
              Put in your system price and see the payment next to your savings.
            </p>
            <Link
              href="/financing"
              className="inline-flex min-h-12 items-center rounded-[14px] bg-sun px-5 font-bold text-sun-ink"
            >
              Compare loans
            </Link>
          </section>
          <section>
            <h2 className="font-display text-2xl">Heard about a tax discount?</h2>
            <p className="pt-1">
              We found no national rebate or VAT discount for homeowners. Some cities give their own
              property tax discount, so ask your city hall.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Loan({ l }: { l: LenderProduct }) {
  return (
    <li className="flex flex-col gap-1 border-t border-line pt-4 pb-1">
      <h3 className="text-lg font-bold">
        {l.lender}: {l.productName}
      </h3>
      <p>
        {[
          l.maxLoanCentavos ? `Up to ${peso(l.maxLoanCentavos)}` : null,
          `${l.annualRatePct}% a year`,
          years(l.termYears),
        ]
          .filter(Boolean)
          .join(', ')}
        .{l.membershipRequired ? ` For ${l.membershipRequired}.` : ''}
      </p>
      <p className="text-sm text-muted">
        <a
          href={l.sourceUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Source
        </a>
        . Checked {promoDay(l.checkedOn)}.
      </p>
    </li>
  );
}

function Lines({ items, now }: { items: Promo[]; now: Date }) {
  return (
    <ul>
      {items.map((p) => (
        <li key={p.title} className="flex flex-col gap-1 border-t border-line pt-4 pb-1">
          <h3 className="text-lg font-bold">{p.title}</h3>
          <p>{p.text}</p>
          <PersonLabels who={p.who} />
          <p className="text-sm text-muted">
            <a
              href={p.source.url}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              {p.source.name}
            </a>
            . Checked {promoDay(p.checkedOn)}.
            {needsRecheck(p.checkedOn, now)
              ? ' This may be out of date. Ask before you rely on it.'
              : ''}
          </p>
        </li>
      ))}
    </ul>
  );
}
