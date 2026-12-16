'use client';

import { Button, Select, useToast } from '@vserve/ui';
import { useState, useTransition } from 'react';
import { logMessageAction } from '@/lib/crm/lead-actions';
import { TextArea } from './text-area';

type Channel = 'sms' | 'email' | 'viber' | 'messenger';
const LABEL: Record<Channel, string> = {
  sms: 'SMS',
  email: 'Email',
  viber: 'Viber',
  messenger: 'Messenger',
};

/**
 * Writes a message from a template. Sending through an SMS or email provider is not set up yet,
 * so every channel works the same way: copy the text (or open the phone's app) and it is logged.
 */
export function MessageComposer({
  slug,
  leadId,
  phone,
  email,
  templates,
}: {
  slug: string;
  leadId: string;
  phone: string | null;
  email: string | null;
  templates: { id: string; name: string; channel: Channel; body: string }[];
}) {
  const toast = useToast();
  const [channel, setChannel] = useState<Channel>(phone ? 'viber' : 'email');
  const [templateId, setTemplateId] = useState('');
  const [body, setBody] = useState('');
  const [pending, start] = useTransition();

  const log = () =>
    start(async () => {
      const res = await logMessageAction({
        slug,
        leadId,
        channel,
        body,
        templateId: templateId || null,
      });
      if (res.ok) toast('Message copied and logged.');
      else toast(res.message ?? 'Could not log the message.', 'bad');
    });

  const copy = async () => {
    if (!body.trim()) return toast('Write a message first.', 'bad');
    try {
      await navigator.clipboard.writeText(body);
    } catch {
      // Clipboard can be blocked; the text is still on screen to copy by hand.
    }
    log();
  };

  const openHref =
    channel === 'sms' && phone
      ? `sms:${phone}?&body=${encodeURIComponent(body)}`
      : channel === 'email' && email
        ? `mailto:${email}?body=${encodeURIComponent(body)}`
        : channel === 'viber' && phone
          ? `viber://chat?number=${encodeURIComponent(phone)}`
          : null;

  return (
    <div className="flex flex-col gap-3">
      <Select
        label="Template"
        value={templateId}
        onChange={(e) => {
          const t = templates.find((x) => x.id === e.target.value);
          setTemplateId(e.target.value);
          if (t) {
            setBody(t.body);
            setChannel(t.channel);
          }
        }}
        options={[
          { value: '', label: 'No template' },
          ...templates.map((t) => ({ value: t.id, label: `${t.name} (${LABEL[t.channel]})` })),
        ]}
      />
      <Select
        label="Channel"
        value={channel}
        onChange={(e) => setChannel(e.target.value as Channel)}
        options={(Object.keys(LABEL) as Channel[]).map((c) => ({ value: c, label: LABEL[c] }))}
      />
      <TextArea
        label="Message"
        value={body}
        maxLength={2000}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={copy} loading={pending}>
          Copy and log
        </Button>
        {openHref ? (
          <a
            href={openHref}
            onClick={() => body.trim() && log()}
            className="inline-flex min-h-12 items-center rounded-[10px] border border-line bg-surface px-4 font-bold"
          >
            Open {LABEL[channel]}
          </a>
        ) : null}
      </div>
    </div>
  );
}
