'use client';

import { Checkbox, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import { saveWidgetAction, type WidgetFormState } from '@/lib/widget/actions';
import { TextArea } from '../crm/lead/text-area';
import { SubmitButton } from '../submit-button';

export function WidgetSettingsForm({
  slug,
  enabled,
  origins,
}: {
  slug: string;
  enabled: boolean;
  origins: string[];
}) {
  const [state, action] = useActionState<WidgetFormState, FormData>(saveWidgetAction, {
    status: 'idle',
  });
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label="Widget settings"
      key={JSON.stringify(state.values ?? {})}
    >
      <input type="hidden" name="slug" value={slug} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}
      <TextArea
        name="origins"
        label="Your websites"
        help="One per line, for example https://www.yourcompany.ph. The widget only works on these."
        defaultValue={state.values?.origins ?? origins.join('\n')}
        error={state.errors?.origins}
        rows={3}
      />
      <Checkbox
        name="enabled"
        label="Widget is on"
        defaultChecked={state.values?.enabled ?? enabled}
      />
      <SubmitButton>Save</SubmitButton>
    </form>
  );
}
