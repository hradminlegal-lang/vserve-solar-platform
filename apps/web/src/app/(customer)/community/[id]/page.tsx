import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AnswerForm, ReportForm } from '@/components/community/forms';
import { WriterLine } from '@/components/community/writer';
import { getAccountService } from '@/lib/auth';
import { getCommunityService } from '@/lib/community/service';
import { TOPIC_LABEL } from '@/lib/community/types';

type P = { params: Promise<{ id: string }> };
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { id } = await params;
  const t = await getCommunityService()?.thread(id);
  return t
    ? {
        title: t.question.title,
        description: (t.answers[0]?.body ?? t.question.body).slice(0, 155) || undefined,
        alternates: { canonical: `/community/${id}` },
        // Made-up questions stay out of search engines.
        ...(t.question.by.sample ? { robots: { index: false } } : {}),
      }
    : {};
}

export default async function QuestionPage({ params }: P) {
  const { id } = await params;
  const [t, account] = await Promise.all([
    getCommunityService()?.thread(id) ?? null,
    getAccountService()?.getAccount() ?? null,
  ]);
  if (!t) notFound();
  const q = t.question;
  const member = Boolean(account?.privacyConsentAt);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <article className="flex flex-col gap-4">
        <Link
          href={`/community?topic=${q.topic}`}
          className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
        >
          {TOPIC_LABEL[q.topic]}
        </Link>
        <h1 className="font-display text-4xl leading-tight">{q.title}</h1>
        {q.body ? <p className="text-lg whitespace-pre-line">{q.body}</p> : null}
        <WriterLine by={q.by} at={q.createdAt} />
        {member ? <ReportForm post={q.id} /> : null}
      </article>
      <section aria-labelledby="a-h" className="flex flex-col">
        <h2 id="a-h" className="pb-3 font-display text-3xl">
          {t.answers.length
            ? `${t.answers.length} ${t.answers.length === 1 ? 'answer' : 'answers'}`
            : 'No answers yet'}
        </h2>
        <ul>
          {t.answers.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 border-t border-line py-5">
              <p className="text-lg whitespace-pre-line">{a.body}</p>
              <WriterLine by={a.by} at={a.createdAt} />
              {member ? <ReportForm post={a.id} /> : null}
            </li>
          ))}
        </ul>
        <p className="border-t border-line pt-3 text-sm text-muted">
          Answers are from members, not from VServe, unless the badge says so. For wiring and roof
          work, ask a licensed person to look first.
        </p>
      </section>
      <section aria-labelledby="w-h" className="rounded-3xl bg-sun-soft p-5 sm:p-7">
        <h2 id="w-h" className="pb-3 font-display text-3xl">
          Can you help?
        </h2>
        {member ? (
          <AnswerForm question={q.id} name={account?.fullName?.split(/\s+/)[0] ?? ''} />
        ) : (
          <Link
            href={`/sign-in?${new URLSearchParams({ next: `/community/${q.id}` })}`}
            className="inline-flex min-h-12 items-center rounded-[14px] bg-sun px-5 font-bold text-sun-ink"
          >
            Sign in to answer
          </Link>
        )}
      </section>
    </div>
  );
}
