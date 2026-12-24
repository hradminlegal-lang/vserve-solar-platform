import { WarningBanner } from '@vserve/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '@/components/site/icon';
import { PersonLabels } from '@/components/site/tools-board';
import { type GuideBlock, guide, GUIDES } from '@/lib/learn/guides';
import { promoDay } from '@/lib/learn/promos';
import { toolHref, TOOLS } from '@/lib/tools';

type P = { params: Promise<{ guide: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => GUIDES.map((g) => ({ guide: g.id }));

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const g = guide((await params).guide);
  if (!g) return {};
  return {
    title: g.title,
    description: g.answer,
    alternates: { canonical: `/learn/${g.id}` },
    // Only guides a VServe expert has read go to search engines.
    ...(g.checked ? {} : { robots: { index: false } }),
  };
}

export default async function GuidePage({ params }: P) {
  const g = guide((await params).guide);
  if (!g) notFound();
  const others = GUIDES.filter((x) => x.id !== g.id && x.who.some((w) => g.who.includes(w)));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <article className="flex flex-col gap-5">
        <Link
          href="/learn"
          className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
        >
          All guides
        </Link>
        <h1 className="font-display text-4xl leading-tight sm:text-5xl">{g.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
          <PersonLabels who={g.who} />
          <span>{g.minutes} minutes</span>
          {g.checked ? (
            <span>
              Checked by {g.checked.by}, {promoDay(g.checked.on)}
            </span>
          ) : null}
        </div>
        {g.checked ? null : (
          <WarningBanner title="Draft guide">
            A VServe expert still has to check this. Ask a licensed person before you act on it.
          </WarningBanner>
        )}
        <p className="max-w-[60ch] text-xl font-bold leading-relaxed">{g.answer}</p>
        <div className="flex max-w-[68ch] flex-col gap-4 text-lg">
          {g.body.map((b, i) => (
            <Block key={i} b={b} />
          ))}
        </div>
        {g.sources ? (
          <p className="text-sm text-muted">
            Sources:{' '}
            {g.sources.map((s, i) => (
              <span key={s.url}>
                {i ? ', ' : ''}
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener"
                  className="underline underline-offset-4"
                >
                  {s.name}
                </a>
              </span>
            ))}
          </p>
        ) : null}
      </article>
      <aside className="flex flex-col gap-6">
        <section className="flex flex-col gap-3 rounded-3xl bg-sun-soft p-5">
          <h2 className="font-display text-2xl">Try it with your numbers</h2>
          {g.tools
            .map((id) => TOOLS.find((t) => t.id === id)!)
            .map((t) => (
              <Link
                key={t.id}
                href={toolHref(t)}
                className="flex min-h-12 items-center gap-3 rounded-xl bg-surface pr-4 font-bold hover:underline"
              >
                <Icon name={t.icon} />
                {t.name}
              </Link>
            ))}
        </section>
        <section className="flex flex-col">
          <h2 className="pb-2 font-display text-2xl">Read next</h2>
          {others.slice(0, 3).map((o) => (
            <Link
              key={o.id}
              href={`/learn/${o.id}`}
              className="border-t border-line py-3 font-bold hover:underline"
            >
              {o.title}
            </Link>
          ))}
        </section>
        <p>
          Still not sure?{' '}
          <Link href="/community/ask" className="font-bold underline underline-offset-4">
            Ask the community
          </Link>
          , or call VServe Solar:{' '}
          <a href="tel:+639175001691" className="font-bold underline underline-offset-4">
            0917 500 1691
          </a>
        </p>
      </aside>
    </div>
  );
}

function Block({ b }: { b: GuideBlock }) {
  if ('h' in b) return <h2 className="pt-3 font-display text-3xl">{b.h}</h2>;
  if ('p' in b) return <p>{b.p}</p>;
  if ('table' in b)
    return (
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison">
        <table className="w-full min-w-[520px] text-left text-base">
          <thead>
            <tr>
              {b.table.head.map((h, i) => (
                <th key={i} scope="col" className="border-b-2 border-line py-2 pr-4">
                  {h || <span className="sr-only">What</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.table.rows.map((r) => (
              <tr key={r[0]}>
                {r.map((c, i) =>
                  i ? (
                    <td key={i} className="border-b border-line py-2 pr-4">
                      {c}
                    </td>
                  ) : (
                    <th key={i} scope="row" className="border-b border-line py-2 pr-4">
                      {c}
                    </th>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  const items = 'ol' in b ? b.ol : b.ul;
  const List = 'ol' in b ? 'ol' : 'ul';
  return (
    <List className={`flex flex-col gap-2 pl-6 ${'ol' in b ? 'list-decimal' : 'list-disc'}`}>
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </List>
  );
}
