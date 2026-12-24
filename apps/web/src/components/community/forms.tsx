'use client';

import { Input, Select } from '@vserve/ui';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import {
  answerAction,
  askAction,
  moderatePostAction,
  removePostAction,
  reportAction,
} from '@/lib/community/actions';
import { TOPIC_LABEL, TOPICS } from '@/lib/community/types';

const RULE =
  'Everyone can read this. Leave phone numbers, emails and links out. If you work in a checked company, its name shows next to yours.';

export function AskForm({ name, topic }: { name: string; topic: string }) {
  return (
    <ActionForm action={askAction} label="Ask a question" className="flex flex-col gap-4">
      {(v) => (
        <>
          <Input
            name="title"
            label="Your question"
            help="Example: Is my old roof strong enough for panels?"
            defaultValue={v.title}
            maxLength={140}
            required
          />
          <TextArea
            name="body"
            label="Details (optional)"
            help="Your roof, your bill, your town. The more you say, the better the answer."
            defaultValue={v.body}
            maxLength={2000}
            rows={5}
          />
          <Select
            name="topic"
            label="Topic"
            defaultValue={v.topic ?? topic}
            options={TOPICS.map((t) => ({ value: t, label: TOPIC_LABEL[t] }))}
          />
          <Input
            name="name"
            label="Name to show"
            help="A first name is enough."
            defaultValue={v.name ?? name}
            maxLength={40}
            required
          />
          <p className="text-sm text-muted">{RULE}</p>
          <SubmitButton fullWidth>Send my question</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function AnswerForm({ question, name }: { question: string; name: string }) {
  return (
    <ActionForm
      action={answerAction}
      hidden={{ question }}
      label="Write an answer"
      className="flex flex-col gap-4"
    >
      {(v) => (
        <>
          <TextArea
            name="body"
            label="Your answer"
            defaultValue={v.body}
            maxLength={2000}
            rows={5}
            required
          />
          <Input
            name="name"
            label="Name to show"
            defaultValue={v.name ?? name}
            maxLength={40}
            required
          />
          <p className="text-sm text-muted">{RULE}</p>
          <SubmitButton>Send my answer</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function ReportForm({ post }: { post: string }) {
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-12 cursor-pointer items-center text-muted underline underline-offset-4">
        Report
      </summary>
      <ActionForm action={reportAction} hidden={{ post }} label="Report this post">
        {(v) => (
          <>
            <Input
              name="reason"
              label="What is wrong?"
              defaultValue={v.reason}
              maxLength={300}
              required
            />
            <SubmitButton variant="secondary">Send report</SubmitButton>
          </>
        )}
      </ActionForm>
    </details>
  );
}

export function RemoveButton({ post }: { post: string }) {
  return (
    <ActionForm action={removePostAction} hidden={{ post }} label="Take this post back">
      <SubmitButton variant="secondary">Take it back</SubmitButton>
    </ActionForm>
  );
}

/** Staff: publish a post, or hide it with a reason the writer sees. */
export function ModerateForm({
  post,
  label,
  shown,
}: {
  post: string;
  label: string;
  /** Already public, and reported. */
  shown: boolean;
}) {
  return (
    <ActionForm action={moderatePostAction} hidden={{ post }} label={label}>
      {(v) => (
        <>
          <Select
            name="decision"
            label="Decision"
            options={[
              { value: 'publish', label: shown ? 'Keep it' : 'Publish' },
              { value: 'hide', label: 'Do not show it' },
            ]}
          />
          <TextArea
            name="note"
            label="Reason (needed when you do not show it; the writer sees it)"
            defaultValue={v.note}
            maxLength={500}
          />
          <SubmitButton>Save</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
