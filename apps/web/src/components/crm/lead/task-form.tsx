'use client';

import { Input, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useEffect, useRef } from 'react';
import { addTaskAction, type FormState } from '@/lib/crm/lead-actions';
import { SubmitButton } from '../../submit-button';

export function TaskForm({
  slug,
  leadId,
  team,
}: {
  slug: string;
  leadId: string;
  team: { id: string; name: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(addTaskAction, { status: 'idle' });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'done') ref.current?.reset();
  }, [state]);
  const v = state.values ?? {};
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" aria-label="Add a task">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="leadId" value={leadId} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <Input
        name="title"
        label="Task"
        defaultValue={v.title}
        error={state.errors?.title}
        maxLength={200}
      />
      <Input
        name="due"
        type="datetime-local"
        label="Due (Manila time)"
        defaultValue={v.due}
        error={state.errors?.due}
      />
      <Select
        name="assignedTo"
        label="Who"
        defaultValue={v.assignedTo ?? ''}
        options={[
          { value: '', label: 'Not assigned' },
          ...team.map((m) => ({ value: m.id, label: m.name })),
        ]}
      />
      <SubmitButton variant="secondary">Add task</SubmitButton>
    </form>
  );
}
