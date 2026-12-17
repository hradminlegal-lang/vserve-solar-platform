'use client';

import { Input, WarningBanner } from '@vserve/ui';
import { useActionState } from 'react';
import {
  type AdsFormState,
  connectMetaAction,
  createGoogleKeyAction,
  saveFieldMapAction,
} from '@/lib/ads/actions';
import { TextArea } from '../crm/lead/text-area';
import { SubmitButton } from '../submit-button';

const Banner = ({ s }: { s: AdsFormState }) =>
  s.message ? (
    <WarningBanner tone={s.status === 'error' ? 'bad' : 'good'} title={s.message} />
  ) : null;

export function GoogleKeyForm({
  slug,
  connected,
  webhookUrl,
}: {
  slug: string;
  connected: boolean;
  webhookUrl: string;
}) {
  const [state, action] = useActionState<AdsFormState, FormData>(createGoogleKeyAction, {
    status: 'idle',
  });
  return (
    <form action={action} className="flex flex-col gap-3" aria-label="Google Ads key">
      <input type="hidden" name="slug" value={slug} />
      <Banner s={state} />
      {state.key ? (
        <>
          <Input label="Webhook URL (paste into Google Ads)" value={webhookUrl} readOnly />
          <Input label="Key (paste into Google Ads)" value={state.key} readOnly />
        </>
      ) : null}
      <SubmitButton variant="secondary">
        {connected ? 'Make a new key' : 'Make a webhook key'}
      </SubmitButton>
      {connected ? (
        <p className="text-sm text-muted">
          A new key stops the old one. Update it in Google Ads too.
        </p>
      ) : null}
    </form>
  );
}

export function MetaPageForm({ slug, pageId }: { slug: string; pageId: string | null }) {
  const [state, action] = useActionState<AdsFormState, FormData>(connectMetaAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label="Facebook Page"
      key={JSON.stringify(state.values ?? {})}
    >
      <input type="hidden" name="slug" value={slug} />
      <Banner s={state} />
      <Input
        name="pageId"
        label="Facebook Page ID"
        inputMode="numeric"
        defaultValue={state.values?.pageId ?? pageId ?? ''}
        error={e.pageId}
      />
      <Input
        name="token"
        type="password"
        autoComplete="off"
        label="Page access token"
        help="Leave blank to keep the saved one. It is stored on the server and never shown again."
        error={e.token}
      />
      <SubmitButton variant="secondary">Save Page</SubmitButton>
    </form>
  );
}

export function FieldMapForm({
  slug,
  provider,
  text,
  label,
}: {
  slug: string;
  provider: 'meta' | 'google';
  text: string;
  label: string;
}) {
  const [state, action] = useActionState<AdsFormState, FormData>(saveFieldMapAction, {
    status: 'idle',
  });
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label={label}
      key={JSON.stringify(state.values ?? {})}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="provider" value={provider} />
      <Banner s={state} />
      <TextArea
        name="map"
        label="Extra form questions"
        help="One per line: question name = full_name, phone, email, city, monthly_bill, note or ignore. Name, phone, email and city are matched already; anything else goes to a note."
        defaultValue={state.values?.map ?? text}
        error={state.errors?.map}
        rows={4}
      />
      <SubmitButton variant="secondary">Save mapping</SubmitButton>
    </form>
  );
}
