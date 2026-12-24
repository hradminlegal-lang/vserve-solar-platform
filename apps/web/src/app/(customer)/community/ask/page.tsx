import Link from 'next/link';
import { AskForm } from '@/components/community/forms';
import { requireSignedIn } from '@/lib/companies/guard';
import { isTopic } from '@/lib/community/types';
import { GUIDES } from '@/lib/learn/guides';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Ask a question', robots: { index: false } };

export default async function AskPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string | string[] }>;
}) {
  const { topic } = await searchParams;
  const { account } = await requireSignedIn(
    isTopic(topic) ? `/community/ask?topic=${topic}` : '/community/ask',
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-5">
        <Link
          href="/community"
          className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
        >
          Community
        </Link>
        <h1 className="font-display text-4xl">Ask a question</h1>
        <AskForm
          name={account.fullName?.split(/\s+/)[0] ?? ''}
          topic={isTopic(topic) ? topic : 'start'}
        />
      </div>
      <aside aria-labelledby="first-h" className="self-start rounded-3xl bg-sun-soft p-5">
        <h2 id="first-h" className="pb-2 font-display text-2xl">
          Maybe it is answered here
        </h2>
        <ul>
          {GUIDES.map((g) => (
            <li key={g.id}>
              <Link
                href={`/learn/${g.id}`}
                className="flex min-h-12 items-center border-t border-line py-2 font-bold hover:underline"
              >
                {g.title}
              </Link>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
