'use client';

import { Input, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useEffect, useRef } from 'react';
import { saveTemplateAction, type TemplateFormState } from '@/lib/crm/template-actions';
import { SubmitButton } from '../submit-button';
import { TextArea } from './lead/text-area';

export function TemplateForm({
  slug,
  companyId,
  template,
}: {
  slug: string;
  companyId: string;
  template?: { id: string; name: string; channel: string; subject: string | null; body: string };
}) {
  const [state, action] = useActionState<TemplateFormState, FormData>(saveTemplateAction, {
    status: 'idle',
  });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'done' && !template) ref.current?.reset();
  }, [state, template]);
  const e = state.errors ?? {};
  return (
    <form
      ref={ref}
      action={action}
      className="flex flex-col gap-3"
      aria-label={template ? `Edit ${template.name}` : 'New template'}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="id" value={template?.id ?? ''} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <Input name="name" label="Name" defaultValue={template?.name} error={e.name} maxLength={80} />
      <Select
        name="channel"
        label="Channel"
        defaultValue={template?.channel ?? 'viber'}
        error={e.channel}
        options={[
          { value: 'viber', label: 'Viber' },
          { value: 'messenger', label: 'Messenger' },
          { value: 'sms', label: 'SMS' },
          { value: 'email', label: 'Email' },
        ]}
      />
      <Input
        name="subject"
        label="Email subject (email only)"
        defaultValue={template?.subject ?? ''}
        maxLength={200}
      />
      <TextArea
        name="body"
        label="Message"
        help="{name} becomes the customer's first name."
        defaultValue={template?.body}
        error={e.body}
        maxLength={2000}
        rows={4}
      />
      <SubmitButton variant={template ? 'secondary' : 'primary'}>
        {template ? 'Save' : 'Add template'}
      </SubmitButton>
    </form>
  );
}
