'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BILL_START, type BillEstimate, estimateFor } from '@/lib/front/slider';
import { one, peso, years } from '@/lib/front/format';
import { BillSlider } from './bill-slider';

export function HeroEstimate({
  rows,
  assumptions,
  href,
}: {
  rows: BillEstimate[];
  assumptions: string;
  href: string;
}) {
  const [bill, setBill] = useState(BILL_START);
  const r = estimateFor(rows, bill);
  return (
    <div className="flex max-w-[580px] flex-col gap-4 rounded-2xl bg-surface p-5 text-ink sm:p-7">
      <BillSlider bill={bill} onChange={setBill} label="My monthly bill" />
      <dl
        className="grid grid-cols-3 gap-3 border-t border-line pt-4"
        aria-live="polite"
        data-testid="hero-estimate"
      >
        {[
          [peso(r.savings), 'saved a month', 'text-good'],
          [String(r.panels), `panels, ${one(r.kwp)} kWp`, ''],
          [years(r.yearsLow, r.yearsHigh), 'years to pay back', ''],
        ].map(([v, l, c]) => (
          <div key={l} className="flex flex-col-reverse justify-end">
            <dt className="text-sm text-muted">{l}</dt>
            <dd className={`font-display text-2xl leading-tight tabular-nums sm:text-3xl ${c}`}>
              {v}
            </dd>
          </div>
        ))}
      </dl>
      <Link
        href={`${href}?bill=${bill}`}
        className="inline-flex min-h-14 items-center justify-center rounded-[14px] bg-sun px-5 text-lg font-bold text-sun-ink"
      >
        Make this estimate mine
      </Link>
      <p className="text-sm text-muted">
        Estimate at {assumptions}. A company confirms it on site.
      </p>
    </div>
  );
}
