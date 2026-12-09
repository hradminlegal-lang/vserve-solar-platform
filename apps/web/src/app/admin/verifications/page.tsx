import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { getVerificationService } from '@/lib/verification';
import { LEVEL_LABELS } from '@/lib/verification/rules';

export const metadata = { title: 'Verification queue' };

function manila(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default async function QueuePage() {
  const queue = (await getVerificationService()?.queue()) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Verification queue</h1>
      {queue.length === 0 ? (
        <EmptyState
          title="Nothing to review"
          body="New documents from companies appear here, oldest first."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {queue.map((q) => (
            <li key={q.companyId}>
              <Card className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Link
                    href={`/admin/verifications/${q.companyId}`}
                    className="font-bold underline underline-offset-4"
                  >
                    {q.name}
                  </Link>
                  <p className="text-sm text-muted">
                    {LEVEL_LABELS[q.level]} · waiting since {manila(q.oldestPendingAt)}
                  </p>
                </div>
                <span className="text-sm font-bold">
                  {q.pending} {q.pending === 1 ? 'document' : 'documents'}
                </span>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
