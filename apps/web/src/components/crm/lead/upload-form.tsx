'use client';

import { Field, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useEffect, useRef } from 'react';
import { type FormState, uploadFileAction } from '@/lib/crm/lead-actions';
import { SubmitButton } from '../../submit-button';

export function UploadForm({ slug, leadId }: { slug: string; leadId: string }) {
  const [state, action] = useActionState<FormState, FormData>(uploadFileAction, { status: 'idle' });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'done') ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" aria-label="Upload a file">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="leadId" value={leadId} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <Select
        name="kind"
        label="What it is"
        defaultValue="bill"
        options={[
          { value: 'bill', label: 'Electric bill' },
          { value: 'photo', label: 'Photo (roof, meter, panel board)' },
          { value: 'document', label: 'Document' },
          { value: 'other', label: 'Other' },
        ]}
      />
      <Field label="File" help="JPG, PNG, WebP or PDF, up to 20 MB." error={state.errors?.file}>
        {({ id, describedBy, invalid }) => (
          <input
            id={id}
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            className="min-h-12 w-full text-base file:mr-3 file:min-h-12 file:rounded-[10px] file:border file:border-line file:bg-surface file:px-4 file:font-bold"
          />
        )}
      </Field>
      <SubmitButton variant="secondary">Upload</SubmitButton>
    </form>
  );
}
