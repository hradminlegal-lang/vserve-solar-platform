import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { RemoveButton } from '@/components/community/forms';
import { postDay } from '@/components/community/writer';
import { requireSignedIn } from '@/lib/companies/guard';
import { getCommunityService } from '@/lib/community/service';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'My posts', robots: { index: false } };

const STATUS = {
  pending: 'Waiting for VServe to read it',
  published: 'Everyone can see it',
  hidden: 'Not shown',
} as const;

export default async function MyPostsPage() {
  await requireSignedIn('/community/mine');
  const list = (await getCommunityService()?.mine()) ?? [];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        href="/community"
        className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
      >
        Community
      </Link>
      <h1 className="font-display text-4xl">My posts</h1>
      {list.length ? (
        <ul>
          {list.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 border-t border-line py-5">
              <h2 className="text-lg font-bold">{p.title ?? 'An answer'}</h2>
              {p.body ? <p className="line-clamp-3">{p.body}</p> : null}
              <p className="text-sm">
                <strong>{STATUS[p.status]}.</strong> {p.status === 'hidden' ? p.note : ''}{' '}
                {postDay(p.createdAt)}
              </p>
              {p.status === 'published' ? (
                <Link
                  href={`/community/${p.questionId}`}
                  className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
                >
                  Open it
                </Link>
              ) : null}
              {p.status === 'hidden' ? null : <RemoveButton post={p.id} />}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="You have not posted yet"
          body="Your questions and answers show here, with what happened to them."
          action={
            <Link href="/community/ask" className="font-bold underline underline-offset-4">
              Ask a question
            </Link>
          }
        />
      )}
    </div>
  );
}
