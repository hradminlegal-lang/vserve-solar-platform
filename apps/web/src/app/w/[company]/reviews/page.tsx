import { Card, EmptyState } from '@vserve/ui';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { replyReviewAction } from '@/lib/requests/actions';
import { getRequestService } from '@/lib/requests/service';
import { REVIEW_STATUS_TEXT } from '@/lib/reviews';

export const metadata = { title: 'Reviews', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function ReviewsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to get reviews." />;
  const { company } = await requireCompany(slug, `/w/${slug}/reviews`);
  const list = await getRequestService()!.companyReviews(company.id);
  const canReply = ['owner', 'admin'].includes(company.myRole);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Customer reviews</h1>
      <p className="text-muted">
        Customers of completed jobs can review 14 to 180 days after you mark the lead Commissioned.
        Buyers can review a shop order after it arrives. You can reply once, publicly. Reviews
        cannot be edited or removed by you; VServe checks flagged ones.
      </p>
      {list.length === 0 ? (
        <EmptyState
          title="No reviews yet"
          body="Reviews from customers of completed jobs appear here."
        />
      ) : (
        list.map((v) => (
          <Card key={v.id} className="flex flex-col gap-2">
            <p className="font-bold">
              {'★'.repeat(v.rating)}
              <span className="sr-only">{v.rating} of 5 stars</span> ·{' '}
              {REVIEW_STATUS_TEXT[v.status]}
              {v.bought ? ' · Shop order' : ''}
            </p>
            <p>{v.body}</p>
            {v.reply ? (
              <p className="rounded-lg bg-surface p-2 text-sm">Your reply: {v.reply}</p>
            ) : canReply && v.status === 'published' ? (
              <ActionForm
                action={replyReviewAction}
                hidden={{ company: slug, reviewId: v.id }}
                label="Reply"
              >
                <TextArea name="reply" label="Public reply (once)" maxLength={1000} required />
                <SubmitButton variant="secondary">Post reply</SubmitButton>
              </ActionForm>
            ) : null}
          </Card>
        ))
      )}
    </div>
  );
}
