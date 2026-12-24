import { Card, EmptyState, ErrorState } from '@vserve/ui';
import { ModerateForm } from '@/components/community/forms';
import { WriterLine } from '@/components/community/writer';
import { getCommunityService } from '@/lib/community/service';
import { TOPIC_LABEL } from '@/lib/community/types';

export const metadata = { title: 'Community' };
export const dynamic = 'force-dynamic';

/** Nothing shows in the community until someone here publishes it. */
export default async function CommunityAdminPage() {
  const svc = getCommunityService();
  if (!svc) return <ErrorState body="The community is not switched on." />;
  const queue = await svc.queue();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl">Community: {queue.length} to read</h1>
      <p className="max-w-prose text-muted">
        Publish what is polite and safe. Remove contact details, adverts, insults, and advice that
        could hurt someone, like opening live wiring.
      </p>
      {queue.length ? (
        queue.map((p) => (
          <Card key={p.id} className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              {p.question ? `Answer to: ${p.question}` : `Question. ${TOPIC_LABEL[p.topic!]}`}
            </p>
            {p.title ? <h2 className="text-lg font-bold">{p.title}</h2> : null}
            {p.body ? <p className="whitespace-pre-line">{p.body}</p> : null}
            <WriterLine by={p.by} at={p.createdAt} />
            {p.reports.length ? (
              <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm">
                <strong>Reported:</strong> {p.reports.join(' · ')}
              </p>
            ) : null}
            <ModerateForm
              post={p.id}
              label={`Check: ${p.title ?? p.body.slice(0, 60)}`}
              shown={p.status === 'published'}
            />
          </Card>
        ))
      ) : (
        <EmptyState title="Nothing to read" body="New questions, answers and reports show here." />
      )}
    </div>
  );
}
