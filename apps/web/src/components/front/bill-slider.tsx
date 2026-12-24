'use client';

import { useId } from 'react';
import { BILL_MAX, BILL_MIN, BILL_STEP } from '@/lib/front/slider';
import { peso } from '@/lib/front/format';

export function BillSlider({
  bill,
  onChange,
  label,
}: {
  bill: number;
  onChange: (bill: number) => void;
  label: string;
}) {
  const id = useId();
  const pct = ((bill - BILL_MIN) / (BILL_MAX - BILL_MIN)) * 100;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <label htmlFor={id} className="font-bold">
          {label}
        </label>
        <output htmlFor={id} className="font-display text-[34px] leading-tight tabular-nums">
          {peso(bill)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={BILL_MIN}
        max={BILL_MAX}
        step={BILL_STEP}
        value={bill}
        aria-valuetext={`${peso(bill)} a month`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="big-range"
        style={{ '--p': `${pct}%` } as React.CSSProperties}
      />
    </div>
  );
}
