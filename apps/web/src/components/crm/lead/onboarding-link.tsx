'use client';

import { Button, Input, useToast, WarningBanner } from '@vserve/ui';
import { useState, useTransition } from 'react';
import { createOnboardingLinkAction } from '@/lib/onboarding/actions';

/** Makes a link the customer opens to fill in their own details and send their bills. */
export function OnboardingLink({
  slug,
  leadId,
  firstName,
  companyName,
  status,
}: {
  slug: string;
  leadId: string;
  firstName: string;
  companyName: string;
  status: string | null;
}) {
  const toast = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const message = url
    ? `Hi ${firstName}, this is ${companyName}. To prepare your solar offer, please fill in your details and send a photo of your electric bill here: ${url}`
    : '';

  const create = () =>
    start(async () => {
      setError(null);
      const res = await createOnboardingLinkAction({ slug, leadId });
      if (res.ok) setUrl(res.url);
      else setError(res.message);
    });

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied.`);
    } catch {
      toast('Copy did not work. Select the text and copy it.', 'bad');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {status ? <p className="text-sm text-muted">{status}</p> : null}
      {error ? <WarningBanner tone="bad" title={error} /> : null}
      {url ? (
        <>
          <Input label="Link for the customer (works once, for 14 days)" value={url} readOnly />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => copy(message, 'Message')}>Copy message with link</Button>
            <Button variant="secondary" onClick={() => copy(url, 'Link')}>
              Copy link only
            </Button>
          </div>
        </>
      ) : (
        <Button variant="secondary" onClick={create} loading={pending}>
          {status ? 'Make a new link' : 'Make a link'}
        </Button>
      )}
    </div>
  );
}
