'use client';

import { Checkbox, Input, NumberInput, WarningBanner } from '@vserve/ui';
import { useActionState, useEffect } from 'react';
import { submitWidgetLeadAction, type WidgetLeadState } from '@/lib/widget/actions';
import { SubmitButton } from '../submit-button';

/** Tells the page around the widget how tall it is, so it can size the frame. */
export function ReportHeight({ parentOrigin }: { parentOrigin: string }) {
  useEffect(() => {
    const send = () =>
      window.parent.postMessage(
        { type: 'vserve-widget-height', height: document.documentElement.scrollHeight },
        parentOrigin,
      );
    send();
    const ro = new ResizeObserver(send);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, [parentOrigin]);
  return null;
}

export function WidgetForm({
  slug,
  token,
  companyName,
  bill,
}: {
  slug: string;
  token: string;
  companyName: string;
  bill: string;
}) {
  const [state, action] = useActionState<WidgetLeadState, FormData>(submitWidgetLeadAction, {
    status: 'idle',
  });
  if (state.status === 'sent') {
    return (
      <WarningBanner
        tone="good"
        title={`Thank you. ${companyName} will contact you about your estimate.`}
      />
    );
  }
  const e = state.errors ?? {};
  const v = state.values ?? { bill };
  return (
    <form
      action={action}
      className="flex flex-col gap-3"
      aria-label="Get a free estimate"
      key={JSON.stringify(state.values ?? {})}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="token" value={token} />
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      {state.message ? <WarningBanner tone="bad" title={state.message} /> : null}
      <Input
        name="fullName"
        label="Your name"
        autoComplete="name"
        defaultValue={v.fullName}
        error={e.fullName}
      />
      <Input
        name="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        label="Mobile number"
        defaultValue={v.phone}
        error={e.phone}
      />
      <Input name="city" label="City or municipality" defaultValue={v.city} />
      <NumberInput
        name="bill"
        label="Monthly electric bill (optional)"
        unit="₱"
        step="any"
        min="0"
        defaultValue={v.bill}
        error={e.bill}
      />
      <Checkbox
        name="consent"
        label={`I agree that ${companyName} may contact me about solar and keep these details for that.`}
        defaultChecked={v.consent === 'on'}
        aria-invalid={e.consent ? true : undefined}
      />
      {e.consent ? <p className="text-xs font-bold text-bad">{e.consent}</p> : null}
      <SubmitButton fullWidth>Get my free estimate</SubmitButton>
    </form>
  );
}
