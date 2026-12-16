'use client';

import { Field } from '@vserve/ui';
import type { TextareaHTMLAttributes } from 'react';

export function TextArea({
  label,
  error,
  help,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & {
  label: string;
  error?: string;
  help?: string;
}) {
  return (
    <Field label={label} error={error} help={help}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          rows={3}
          className="min-h-24 w-full rounded-[10px] border border-line bg-surface p-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-sun"
          {...rest}
        />
      )}
    </Field>
  );
}
