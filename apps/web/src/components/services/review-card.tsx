'use client';

import { Card, Select } from '@vserve/ui';
import { TextArea } from '@/components/crm/lead/text-area';
import { SubmitButton } from '@/components/submit-button';
import { REVIEW_STATUS_TEXT } from '@/lib/reviews';
import { submitTechReviewAction } from '@/lib/services/actions';
import type { BookingDetail } from '@/lib/services/types';
import { ActionForm } from './action-form';
import { Stars } from './tech-reviews';

/** On a finished job: write the review once, then see it. */
export function ReviewCard({
  id,
  name,
  review,
}: {
  id: string;
  name: string;
  review: BookingDetail['review'];
}) {
  if (review)
    return (
      <Card className="flex flex-col gap-1">
        <h2 className="font-bold">Your review</h2>
        <p>
          <Stars n={review.rating} /> · {REVIEW_STATUS_TEXT[review.status]}
        </p>
        <p className="whitespace-pre-line">{review.body}</p>
        {review.reply ? (
          <p className="rounded-lg bg-bg p-2 text-sm">
            Reply from {name}: {review.reply}
          </p>
        ) : null}
      </Card>
    );
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-bold">How was {name}?</h2>
      <p className="text-sm text-muted">
        Your review is public, with your first name and last initial, or your company’s name. You
        cannot change it later. Leave out phone numbers and links.
      </p>
      <ActionForm action={submitTechReviewAction} hidden={{ id }} label={`Review ${name}`}>
        {(v) => (
          <>
            <Select
              name="rating"
              label="Stars"
              defaultValue={v.rating ?? ''}
              options={[
                { value: '', label: 'Choose' },
                ...[5, 4, 3, 2, 1].map((n) => ({
                  value: String(n),
                  label: `${n} ${n === 1 ? 'star' : 'stars'}`,
                })),
              ]}
            />
            <TextArea
              name="body"
              label="Your review (20 to 2,000 characters)"
              defaultValue={v.body}
              minLength={20}
              maxLength={2000}
              required
            />
            <SubmitButton fullWidth>Post review</SubmitButton>
          </>
        )}
      </ActionForm>
    </Card>
  );
}
