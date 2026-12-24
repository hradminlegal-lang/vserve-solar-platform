import { Card, EmptyState } from '@vserve/ui';
import { SERVICE_LABEL, type PublicTechReviews } from '@/lib/services/types';

/** Stars that are also read out as words. */
export function Stars({ n }: { n: number }) {
  return (
    <>
      <span aria-hidden="true">
        {'★'.repeat(n)}
        {'☆'.repeat(5 - n)}
      </span>
      <span className="sr-only">{n} of 5 stars</span>
    </>
  );
}

export function TechReviews({ name, reviews }: { name: string; reviews: PublicTechReviews }) {
  return (
    <section aria-labelledby="reviews-h" className="flex flex-col gap-2">
      <h2 id="reviews-h" className="font-bold">
        Reviews
      </h2>
      {reviews.items.length === 0 ? (
        <EmptyState
          title="No reviews yet"
          body="Only people whose job was finished here can write one."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {reviews.items.map((r, i) => (
            <li key={i}>
              <Card className="flex flex-col gap-1">
                <p className="font-bold">
                  <Stars n={r.rating} /> · {r.reviewer}
                </p>
                <p className="whitespace-pre-line">{r.body}</p>
                <p className="text-xs text-muted">
                  {SERVICE_LABEL[r.service]} ·{' '}
                  {new Date(r.createdAt).toLocaleDateString('en-PH', {
                    timeZone: 'Asia/Manila',
                    dateStyle: 'medium',
                  })}
                </p>
                {r.reply ? (
                  <p className="rounded-lg bg-bg p-2 text-sm">
                    Reply from {name}: {r.reply}
                  </p>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {reviews.removed ? (
        <p className="text-xs text-muted">
          {reviews.removed} {reviews.removed === 1 ? 'review was' : 'reviews were'} removed for
          breaking review rules.
        </p>
      ) : null}
    </section>
  );
}
