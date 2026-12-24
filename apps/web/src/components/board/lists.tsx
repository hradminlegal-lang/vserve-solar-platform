import { EmptyState, formatCentavos, formatNumber } from '@vserve/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  type CompanyCard,
  placeList,
  type PostCard,
  postDates,
  POST_LABEL,
  postTitle,
  starsText,
} from '@/lib/board/types';
import { isDemo } from '@/lib/demo';
import type { OpenCustomer } from '@/lib/requests/types';
import { SERVICE_LABEL, type TechProfile } from '@/lib/services/types';
import { Row } from './row';

const LEVEL = { basic: 'Registered business', verified: 'Verified', pro: 'Pro' } as const;
const LICENCE: Record<string, string> = {
  'PRC REE': 'PRC electrical engineer',
  'PRC RME': 'PRC master electrician',
  TESDA: 'TESDA certificate',
};
const WANTS: Record<string, string> = {
  save: 'a lower bill',
  backup: 'power in brownouts',
  both: 'a lower bill, and power in brownouts',
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const where = (start: string, cities: string[]) =>
  cities.length ? `${start}${placeList(cities)}.` : 'Cities not listed yet.';

export const servesText = (c: Pick<CompanyCard, 'serves'>) =>
  c.serves.length === 2
    ? 'Homes and businesses'
    : c.serves[0] === 'home'
      ? 'Homes'
      : c.serves[0] === 'business'
        ? 'Businesses'
        : null;

function List({ items, empty }: { items: ReactNode[]; empty: ReactNode }) {
  return items.length ? <ul className="border-b border-line">{items}</ul> : <>{empty}</>;
}

export function CompanyList({
  list,
  kind,
  empty,
}: {
  list: CompanyCard[];
  kind: 'installer' | 'supplier';
  empty: ReactNode;
}) {
  return (
    <List
      empty={empty}
      items={list.map((c) => {
        const work =
          kind === 'installer'
            ? c.finished
              ? `${c.finished} ${c.finished === 1 ? 'job' : 'jobs'} finished here`
              : 'New here'
            : c.items
              ? `${c.items} ${c.items === 1 ? 'item' : 'items'} in the shop`
              : 'Answers parts lists';
        return (
          <Row
            key={c.slug}
            title={c.name}
            text={
              kind === 'installer'
                ? where(servesText(c) ? `${servesText(c)} in ` : 'Works in ', c.cities)
                : `${c.brands.length ? `${c.brands.slice(0, 4).join(', ')}. ` : ''}${where('Delivers to ', c.cities)}`
            }
            chips={[
              { label: LEVEL[c.level], tint: 'good' },
              { label: work, tint: 'plain' },
            ]}
            {...starsText(c.ratingAvg, c.ratingCount)}
            href={`/companies/${c.slug}`}
            go="See profile"
            goLabel={`See profile of ${c.name}`}
            sample={isDemo(c.slug)}
          />
        );
      })}
    />
  );
}

export function TechnicianList({ list, empty }: { list: TechProfile[]; empty: ReactNode }) {
  return (
    <List
      empty={empty}
      items={list.map((t) => (
        <Row
          key={t.id}
          title={t.city ? `${t.name}, ${t.city}` : t.name}
          text={cap(t.work.map((w) => SERVICE_LABEL[w].toLowerCase()).join(', '))}
          chips={[
            {
              label: t.licenceType ? (LICENCE[t.licenceType] ?? 'Licence checked') : 'ID checked',
              tint: 'good',
            },
            {
              label: t.dayRateCentavos
                ? `From ${formatCentavos(t.dayRateCentavos)} a day`
                : t.jobsDone
                  ? `${t.jobsDone} finished ${t.jobsDone === 1 ? 'job' : 'jobs'}`
                  : 'New here',
              tint: 'plain',
            },
          ]}
          {...starsText(t.ratingAvg, t.ratingCount)}
          href={`/technicians/${t.id}`}
          go="See profile"
          goLabel={`See profile of ${t.name}`}
          sample={/\(Demo\)|^Demo /.test(t.name)}
        />
      ))}
    />
  );
}

export function PostList({ list, empty }: { list: PostCard[]; empty: ReactNode }) {
  return (
    <List
      empty={empty}
      items={list.map((p) => {
        const where = [p.barangay, p.city].filter(Boolean).join(', ');
        const pay =
          p.techDayCentavos !== null
            ? {
                big: formatCentavos(p.techDayCentavos),
                small: p.days > 1 ? 'you get, a day' : 'you get',
              }
            : p.answers
              ? {
                  big: `${p.answers} ${p.answers === 1 ? 'price' : 'prices'}`,
                  small: p.maxAnswers ? `of ${p.maxAnswers}, so far` : 'so far',
                }
              : { big: 'No price', small: 'yet' };
        return (
          <Row
            key={p.id}
            title={`${postTitle(p)} in ${p.city}`}
            text={
              p.details ??
              `${formatNumber(p.kwp, p.kwp % 1 ? 1 : 0)} kWp system. Checked technicians see the details.`
            }
            chips={[
              p.home
                ? { label: 'Homeowner', tint: 'sun' as const }
                : { label: p.company ?? 'Checked company', tint: 'info' as const },
              { label: postDates(p.startDate, p.days), tint: 'plain' as const },
              ...(p.distanceKm !== null
                ? [{ label: `about ${p.distanceKm} km from you`, tint: 'plain' as const }]
                : []),
            ]}
            {...pay}
            href={`/market/${p.id}`}
            go={
              p.mine
                ? 'See answers'
                : p.home || p.dayPriceCentavos === null
                  ? 'Give a price'
                  : 'See the job'
            }
            goLabel={`${POST_LABEL[p.service]} in ${where}: open`}
            sample={p.sample}
          />
        );
      })}
    />
  );
}

export const customerTitle = (c: OpenCustomer) =>
  `${c.card?.property_type === 'commercial' ? 'Business' : c.card ? 'Home' : 'Solar'} in ${c.city}${
    c.avgMonthlyKwh ? `, ${formatNumber(c.avgMonthlyKwh)} kWh a month` : ''
  }`;

export function CustomerList({
  list,
  company,
  empty,
}: {
  list: OpenCustomer[];
  /** The viewer's own company, so the page can show what that company may do. */
  company?: string;
  empty: ReactNode;
}) {
  return (
    <List
      empty={empty}
      items={list.map((c) => {
        const goal = WANTS[c.card?.goal ?? ''];
        return (
          <Row
            key={c.id}
            title={customerTitle(c)}
            text={
              c.budgetCentavos
                ? `Budget up to ${formatCentavos(c.budgetCentavos)}.${goal ? ` Wants ${goal}.` : ''}`
                : 'No budget set.'
            }
            chips={[
              { label: 'Wants solar', tint: 'sun' },
              ...(c.card?.roof?.est_kwp
                ? [{ label: `Roof fits about ${c.card.roof.est_kwp} kWp`, tint: 'plain' as const }]
                : []),
              ...(c.blocked === 'have' ? [{ label: 'Yours', tint: 'good' as const }] : []),
            ]}
            big={`${c.placesLeft} of 3`}
            small={c.placesLeft === 1 ? 'place left' : 'places left'}
            href={`/market/customers/${c.id}${company ? `?company=${company}` : ''}`}
            go="Send an offer"
            goLabel={`${customerTitle(c)}: open`}
            sample={c.sample}
          />
        );
      })}
    />
  );
}

export function NoPosts({
  title,
  body,
  href,
  go,
}: {
  title: string;
  body: string;
  href?: string;
  go?: string;
}) {
  return (
    <EmptyState
      title={title}
      body={body}
      action={
        href ? (
          <Link
            href={href}
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            {go}
          </Link>
        ) : undefined
      }
    />
  );
}
