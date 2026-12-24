import { EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { WriterLine } from '@/components/community/writer';
import { Icon } from '@/components/site/icon';
import { getCommunityService, PAGE_SIZE } from '@/lib/community/service';
import { isTopic, TOPIC_LABEL, TOPICS } from '@/lib/community/types';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Community',
  description:
    'Ask about solar and get answers from technicians, solar companies and other homeowners in the Philippines.',
  alternates: { canonical: '/community' },
};

type SP = Record<string, string | string[] | undefined>;
const chip =
  'inline-flex min-h-12 items-center rounded-full border-2 border-line px-4 font-bold aria-[current=true]:border-navy aria-[current=true]:bg-navy aria-[current=true]:text-navy-ink';
const button =
  'inline-flex min-h-12 items-center rounded-[14px] bg-sun px-5 font-bold text-sun-ink';

const PLACES = [
  {
    href: '/technicians',
    icon: 'tool',
    name: 'Technicians',
    text: 'Licence checked. Book cleaning, repairs or crew',
  },
  {
    href: '/companies',
    icon: 'company',
    name: 'Solar companies',
    text: 'See who VServe checked, and their reviews',
  },
  { href: '/learn', icon: 'book', name: 'Guides', text: 'Short answers to common questions' },
] as const;

export default async function CommunityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const svc = getCommunityService();
  if (!svc) return <ErrorState body="The community is not switched on yet." />;
  const topic = isTopic(sp.topic) ? sp.topic : null;
  const page = Math.min(500, Math.max(0, Math.trunc(Number(sp.page)) || 0));
  const list = await svc.questions(topic, page);
  const at = (p: number) =>
    `/community?${new URLSearchParams({ ...(topic ? { topic } : {}), page: String(p) })}`;
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl">Community</h1>
          <p className="max-w-[56ch] pt-2 text-lg text-muted">
            Homeowners, technicians and companies, helping each other. VServe reads every post
            before it shows.
          </p>
        </div>
        <Link href={`/community/ask${topic ? `?topic=${topic}` : ''}`} className={button}>
          Ask a question
        </Link>
      </header>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-16">
        <section aria-labelledby="q-h" className="flex flex-col gap-4">
          <h2 id="q-h" className="sr-only">
            Questions
          </h2>
          <nav aria-label="Topics" className="flex flex-wrap gap-2">
            <Link href="/community" aria-current={topic ? undefined : 'true'} className={chip}>
              All
            </Link>
            {TOPICS.map((t) => (
              <Link
                key={t}
                href={`/community?topic=${t}`}
                aria-current={t === topic ? 'true' : undefined}
                className={chip}
              >
                {TOPIC_LABEL[t]}
              </Link>
            ))}
          </nav>
          {list.length ? (
            <ul>
              {list.map((q) => (
                <li key={q.id} className="flex flex-col gap-2 border-t border-line py-5">
                  <h3 className="font-display text-2xl leading-tight">
                    <Link href={`/community/${q.id}`} className="hover:underline">
                      {q.title}
                    </Link>
                  </h3>
                  {q.body ? <p className="line-clamp-2">{q.body}</p> : null}
                  <WriterLine by={q.by} at={q.createdAt} />
                  <Link
                    href={`/community/${q.id}`}
                    className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
                  >
                    {q.answers
                      ? `Read ${q.answers} ${q.answers === 1 ? 'answer' : 'answers'}`
                      : 'Be the first to answer'}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title={page ? 'No more questions' : 'No questions here yet'}
              body="Ask the first one. Technicians and companies can answer it."
              action={
                <Link href="/community/ask" className="font-bold underline underline-offset-4">
                  Ask a question
                </Link>
              }
            />
          )}
          <nav aria-label="Pages" className="flex justify-between gap-4 empty:hidden">
            {page ? (
              <Link href={at(page - 1)} className={chip}>
                Newer
              </Link>
            ) : null}
            {list.length === PAGE_SIZE ? (
              <Link href={at(page + 1)} className={`ml-auto ${chip}`}>
                Older
              </Link>
            ) : null}
          </nav>
        </section>
        <aside className="flex flex-col gap-6">
          <section aria-labelledby="meet-h">
            <h2 id="meet-h" className="pb-2 font-display text-2xl">
              Meet people
            </h2>
            <ul>
              {PLACES.map((p) => (
                <li key={p.href}>
                  <Link
                    href={p.href}
                    className="group flex items-center gap-3 border-t border-line py-3"
                  >
                    <span className="rounded-xl bg-sunken">
                      <Icon name={p.icon} />
                    </span>
                    <span>
                      <strong className="block group-hover:underline">{p.name}</strong>
                      <span className="text-sm text-muted">{p.text}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-3xl bg-good-soft p-5">
            <h2 className="font-display text-2xl">Do you know solar?</h2>
            <p className="pt-1">
              Answer a question. Your licence or company badge shows next to your name, so customers
              learn who you are.
            </p>
          </section>
          <Link
            href="/community/mine"
            className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
          >
            My posts
          </Link>
        </aside>
      </div>
    </div>
  );
}
