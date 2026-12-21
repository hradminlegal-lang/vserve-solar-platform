'use client';

import { WarningBanner } from '@vserve/ui';
import { type ReactNode, useActionState } from 'react';
import type { FormState } from '@/lib/services/actions';

/**
 * A form posting to one server action, with its error or success line. Hidden fields carry ids;
 * every rule is checked again on the server and in the database.
 */
export function ActionForm({
  action,
  hidden = {},
  children,
  className = 'flex flex-col gap-3',
  label,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  hidden?: Record<string, string>;
  children: ReactNode | ((values: Record<string, string>) => ReactNode);
  className?: string;
  label?: string;
}) {
  const [state, run] = useActionState(action, { status: 'idle' });
  const values = state.values ?? {};
  return (
    <form action={run} className={className} aria-label={label}>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state.status === 'error' ? (
        <WarningBanner tone="bad" title={state.message ?? 'Could not save.'} />
      ) : null}
      {state.status === 'ok' && state.message ? (
        <WarningBanner tone="good" title={state.message} />
      ) : null}
      {typeof children === 'function' ? children(values) : children}
    </form>
  );
}
