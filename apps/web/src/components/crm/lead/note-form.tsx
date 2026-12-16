'use client';

import { Select, WarningBanner } from '@vserve/ui';
import { useActionState, useEffect, useRef } from 'react';
import { addNoteAction, type FormState } from '@/lib/crm/lead-actions';
import { SubmitButton } from '../../submit-button';
import { TextArea } from './text-area';

/** Add a note (any team member but viewers) or log a call (owner, admin, sales). */
export function NoteForm({
  slug,
  leadId,
  canCall,
}: {
  slug: string;
  leadId: string;
  canCall: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(addNoteAction, { status: 'idle' });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'done') ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" aria-label="Add to timeline">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="leadId" value={leadId} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      {canCall ? (
        <Select
          name="kind"
          label="Type"
          defaultValue="note"
          options={[
            { value: 'note', label: 'Note' },
            { value: 'call', label: 'Call' },
          ]}
        />
      ) : null}
      <TextArea name="body" label="What happened" maxLength={2000} error={state.errors?.body} />
      <SubmitButton variant="secondary">Add to timeline</SubmitButton>
    </form>
  );
}
