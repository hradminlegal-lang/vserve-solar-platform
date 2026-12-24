'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  bestFor,
  needsSignIn,
  PEOPLE,
  PERSON_LABEL,
  type Person,
  sortedFor,
  type Tool,
  toolHref,
} from '@/lib/tools';
import { Icon } from './icon';

const PILL: Record<Person, string> = {
  customer: 'bg-sun-soft text-sun-text',
  technician: 'bg-good-soft text-good',
  company: 'bg-info-soft text-info',
};
const SOFT: Record<Person, string> = {
  customer: 'bg-sun-soft',
  technician: 'bg-good-soft',
  company: 'bg-info-soft',
};

export function PersonLabels({ who }: { who: Person[] }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {who.map((p) => (
        <span key={p} className={`rounded-full px-2 py-0.5 text-xs font-bold ${PILL[p]}`}>
          {PERSON_LABEL[p]}
        </span>
      ))}
    </span>
  );
}

/** The tools picked for one kind of person, big and highlighted. */
export function BestTools({
  person,
  company,
  title,
  note,
  tools = bestFor(person),
}: {
  person: Person;
  company?: string | null;
  tools?: Tool[];
  title: string;
  note: string;
}) {
  return (
    <section aria-labelledby="best-tools" className="flex flex-col gap-4">
      <div>
        <h2 id="best-tools" className="font-display text-3xl">
          {title}
        </h2>
        <p className="text-muted">{note}</p>
      </div>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tools.map((t) => (
          <li key={t.id}>
            <Link
              href={toolHref(t, company)}
              className={`flex h-full flex-col gap-2 rounded-2xl p-4 hover:underline ${SOFT[person]}`}
            >
              <span className="self-start rounded-xl bg-surface">
                <Icon name={t.icon} />
              </span>
              <strong className="font-display text-xl leading-tight font-normal">{t.name}</strong>
              <span className="hidden text-sm sm:block">{t.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every tool, with labels and a filter. */
export function AllTools({
  person = null,
  company,
  heading,
}: {
  person?: Person | null;
  company?: string | null;
  heading?: string;
}) {
  const [show, setShow] = useState<Person | 'all'>('all');
  const [open, setOpen] = useState(false);
  const list = sortedFor(person).filter((t) => show === 'all' || t.who.includes(show));
  return (
    <section aria-label={heading ?? 'All tools'} className="flex flex-col gap-4">
      {heading ? (
        <div>
          <h2 className="font-display text-3xl">{heading}</h2>
          <p className="text-muted">
            Everyone can open every tool. The labels show who uses each one most.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show tools for">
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
      <ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((t, i) => (
          <li key={t.id} className={!open && i >= 8 ? 'max-sm:hidden' : undefined}>
            <Link
              href={toolHref(t, company)}
              className="group flex h-full gap-3 border-t border-line py-3"
            >
              <span
                className={`self-start rounded-xl ${person && t.who.includes(person) ? SOFT[person] : 'bg-sunken'}`}
              >
                <Icon name={t.icon} />
              </span>
              <span className="flex flex-col gap-1">
                <strong className="leading-tight group-hover:underline">{t.name}</strong>
                <span className="text-sm text-muted">
                  {t.text}
                  {needsSignIn(t) && !person ? '. Sign in first' : ''}
                </span>
                <PersonLabels who={t.who} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!open && list.length > 8 ? (
        <button
          type="button"
          className="min-h-12 rounded-[14px] border-2 border-navy-muted px-4 font-bold sm:hidden"
          onClick={() => setOpen(true)}
        >
          Show all {list.length} tools
        </button>
      ) : null}
    </section>
  );
}
