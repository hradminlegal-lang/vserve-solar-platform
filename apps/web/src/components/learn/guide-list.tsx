'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/site/icon';
import { PersonLabels } from '@/components/site/tools-board';
import { PEOPLE, PERSON_LABEL, type Person } from '@/lib/tools';

export function GuideList({
  guides,
}: {
  guides: { id: string; title: string; text: string; who: Person[]; minutes: number }[];
}) {
  const [show, setShow] = useState<Person | 'all'>('all');
  const list = guides.filter((g) => show === 'all' || g.who.includes(show));
  return (
    <section aria-labelledby="guides-h" className="flex flex-col gap-4">
      <h2 id="guides-h" className="font-display text-3xl">
        Guides
      </h2>
      <div role="group" aria-label="Show guides for" className="flex flex-wrap gap-2">
        {(['all', ...PEOPLE] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={show === p}
            onClick={() => setShow(p)}
            className="min-h-12 rounded-full border-2 border-line px-4 font-bold aria-pressed:border-navy aria-pressed:bg-navy aria-pressed:text-navy-ink"
          >
            {p === 'all' ? 'All' : PERSON_LABEL[p]}
          </button>
        ))}
      </div>
      <ul className="grid gap-x-10 md:grid-cols-2">
        {list.map((g) => (
          <li key={g.id}>
            <Link
              href={`/learn/${g.id}`}
              className="group flex h-full gap-4 border-t border-line py-4"
            >
              <span className="self-start rounded-xl bg-sun-soft">
                <Icon name="book" />
              </span>
              <span className="flex flex-col gap-1">
                <strong className="text-lg leading-tight group-hover:underline">{g.title}</strong>
                <span className="text-muted">
                  {g.text}. {g.minutes} minutes
                </span>
                <PersonLabels who={g.who} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
