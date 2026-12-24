import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/site/icon';
import type { Road } from '@/lib/home/road';
import { PERSON_LABEL, type Person } from '@/lib/tools';

const SOFT: Record<Person, string> = {
  customer: 'bg-sun-soft',
  technician: 'bg-good-soft',
  company: 'bg-info-soft',
};

/** The one thing to do next, with the road it belongs to. */
export function NextStep({
  person,
  road,
  photo,
  alt,
  position = 'center',
}: {
  person: Person;
  road: Road;
  photo: StaticImageData;
  alt: string;
  position?: string;
}) {
  const at = road.steps.findIndex((s) => !s.done);
  return (
    <section
      aria-labelledby="next-h"
      className={`grid overflow-hidden rounded-3xl md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] ${SOFT[person]}`}
    >
      <div className="flex flex-col items-start gap-4 p-5 sm:p-7">
        <ol className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {road.steps.map((s, i) => (
            <li key={s.name} className={i === at ? 'font-bold' : undefined}>
              <span aria-hidden="true">{s.done ? '✓ ' : i === at ? '● ' : '○ '}</span>
              {s.name}
              <span className="sr-only">{s.done ? ', done' : i === at ? ', next' : ', later'}</span>
            </li>
          ))}
        </ol>
        <h2 id="next-h" className="font-display text-3xl leading-tight sm:text-4xl">
          {road.next.title}
        </h2>
        <p className="max-w-[52ch] text-lg">{road.next.text}</p>
        <Link
          href={road.next.href}
          className="inline-flex min-h-14 items-center justify-center rounded-[14px] bg-sun px-6 text-lg font-bold text-sun-ink"
        >
          {road.next.button}
        </Link>
      </div>
      <div className="relative hidden min-h-56 md:block">
        <Image
          src={photo}
          alt={alt}
          fill
          sizes="(min-width: 768px) 40vw, 1px"
          className="object-cover"
          style={{ objectPosition: position }}
        />
      </div>
    </section>
  );
}

/** Big numbers in a row. Each opens the page behind it. */
export function Numbers({ items }: { items: { value: string; label: string; href: string }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-6 border-b border-line lg:grid-cols-4">
      {items.map((n) => (
        <li key={n.label}>
          <Link
            href={n.href}
            className="flex h-full min-h-12 flex-col border-t border-line py-3 hover:underline"
          >
            <span className="font-display text-2xl leading-tight tabular-nums sm:text-3xl">
              {n.value}
            </span>
            <span className="text-muted">{n.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Switch between dashboards, for people with more than one kind of account. */
export function DashboardTabs({ kinds, person }: { kinds: Person[]; person: Person }) {
  if (kinds.length < 2) return null;
  const NAME: Record<Person, string> = {
    customer: 'My home',
    technician: 'My jobs',
    company: 'My company',
  };
  return (
    <nav aria-label="Dashboards" className="flex flex-wrap gap-2">
      {kinds.map((k) => (
        <Link
          key={k}
          href={`/me?as=${k}`}
          aria-current={k === person ? 'page' : undefined}
          title={PERSON_LABEL[k]}
          className="inline-flex min-h-12 items-center rounded-full border-2 border-line px-4 font-bold aria-[current=page]:border-navy aria-[current=page]:bg-navy aria-[current=page]:text-navy-ink"
        >
          {NAME[k]}
        </Link>
      ))}
    </nav>
  );
}

export function LinkRows({
  items,
}: {
  items: { href: string; name: string; text: string; icon: IconName }[];
}) {
  return (
    <ul className="grid gap-x-8 sm:grid-cols-2">
      {items.map((i) => (
        <li key={i.href}>
          <Link
            href={i.href}
            className="group flex h-full items-center gap-3 border-t border-line py-3"
          >
            <span className="rounded-xl bg-sunken">
              <Icon name={i.icon} />
            </span>
            <span>
              <strong className="block leading-tight group-hover:underline">{i.name}</strong>
              <span className="text-sm text-muted">{i.text}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="font-display text-3xl">
        {title}
      </h2>
      {children}
    </section>
  );
}
