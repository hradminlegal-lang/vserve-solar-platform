import { Card, EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { Stars } from '@/components/services/tech-reviews';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { REVIEW_STATUS_TEXT } from '@/lib/reviews';
import { replyTechReviewAction } from '@/lib/services/actions';
import { getMarketService } from '@/lib/services/service';
import { SERVICE_LABEL } from '@/lib/services/types';

export const metadata = { title: 'Your reviews', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function MyReviewsPage() {
  await requireSignedIn('/technicians/reviews');
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Reviews are not switched on yet." />;
  const list = await svc.myReviews();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/technicians/jobs"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        Jobs
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Your reviews</h1>
      <p className="text-muted">
        Customers can review a job once it is completed. You can reply once, publicly. Reviews
        cannot be changed or removed by you; VServe checks flagged ones.
      </p>
      {list.length === 0 ? (
        <EmptyState title="No reviews yet" body="Reviews of your finished jobs appear here." />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((v) => (
            <li key={v.id}>
              <Card className="flex flex-col gap-2">
                <p className="font-bold">
                  <Stars n={v.rating} /> · {REVIEW_STATUS_TEXT[v.status]}
                </p>
                <p className="text-sm text-muted">{SERVICE_LABEL[v.service]}</p>
                <p className="whitespace-pre-line">{v.body}</p>
                {v.reply ? (
                  <p className="rounded-lg bg-bg p-2 text-sm">Your reply: {v.reply}</p>
                ) : v.status === 'published' ? (
                  <ActionForm
                    action={replyTechReviewAction}
                    hidden={{ reviewId: v.id }}
                    label="Reply"
                  >
                    <TextArea name="reply" label="Public reply (once)" maxLength={1000} required />
                    <SubmitButton variant="secondary">Post reply</SubmitButton>
                  </ActionForm>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
