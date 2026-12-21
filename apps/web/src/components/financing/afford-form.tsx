'use client';

import { Card, formatPhp, Input, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { type AffordState, affordabilityAction } from '@/lib/financing/actions';
import { SubmitButton } from '../submit-button';

/** "Can I afford it?" The numbers are worked out on the server and not stored. */
export function AffordForm({
  price,
  savings,
  borrower,
  maxDtiPct,
}: {
  price: number;
  savings: number;
  borrower: string | null;
  maxDtiPct: number;
}) {
  const [state, run] = useActionState<AffordState, FormData>(affordabilityAction, {
    status: 'idle',
  });
  return (
    <Card as="section" aria-labelledby="afford-h" className="flex flex-col gap-3">
      <h2 id="afford-h" className="text-lg font-bold">
        Can I afford it?
      </h2>
      <p className="text-sm text-muted">
        Add income and debts for an estimate. The lender decides. Nothing you type here is saved.
      </p>
      <form action={run} className="flex flex-col gap-3" aria-label="Affordability estimate">
        <input type="hidden" name="price" value={price} />
        <input type="hidden" name="savings" value={savings} />
        {borrower ? <input type="hidden" name="borrower" value={borrower} /> : null}
        <Input
          name="income"
          label="Monthly income before tax (₱)"
          inputMode="decimal"
          autoComplete="off"
          required
        />
        <Input
          name="debts"
          label="Loan payments you already make each month (₱)"
          inputMode="decimal"
          autoComplete="off"
        />
        <Input name="cash" label="Cash you can put in (₱)" inputMode="decimal" autoComplete="off" />
        <SubmitButton variant="secondary">Estimate</SubmitButton>
      </form>
      {state.status === 'error' ? <WarningBanner tone="bad" title={state.message} /> : null}
      {state.status === 'ok' ? (
        <div role="status" className="flex flex-col gap-1">
          <p className="text-2xl font-extrabold" data-testid="afford-max">
            Up to {formatPhp(state.result.maxMonthlyPaymentPhp)} a month
          </p>
          <p>
            {state.result.basis
              ? `At ${state.result.basis.annualRatePct}% over ${state.result.basis.termYears} years (${state.result.basis.lender}), that is a loan of up to ${formatPhp(state.result.maxLoanPhp)}.`
              : 'No loan above fits this system yet, so no loan amount is shown.'}{' '}
            {state.result.basis
              ? state.result.affordsSystem
                ? 'With your cash, that covers this system.'
                : 'With your cash, that does not cover this system.'
              : ''}
          </p>
          <p className="text-xs text-muted">
            Estimate only. The lender makes the decision. It uses a guide of {maxDtiPct}% of income
            for all loan payments.
          </p>
        </div>
      ) : null}
    </Card>
  );
}
