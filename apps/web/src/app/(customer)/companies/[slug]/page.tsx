import { EmptyState } from '@vserve/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { servesText } from '@/components/board/lists';
import { DemoBanner } from '@/components/demo-banner';
import { Stars } from '@/components/services/tech-reviews';
import { LevelBadge } from '@/components/verification/level-badge';
import { getBoardService } from '@/lib/board/service';
import { placeList } from '@/lib/board/types';
import { TYPE_LABELS } from '@/lib/companies/rules';
import { isDemo } from '@/lib/demo';
import { getRequestService } from '@/lib/requests/service';
import { getVerificationService } from '@/lib/verification';

const LICENCE_TEXT: Record<string, string> = {
  'PRC REE': 'PRC Registered Electrical Engineer',
  'PRC RME': 'PRC Registered Master Electrician',
  TESDA: 'TESDA-certified installer',
};
const h2 = 'font-display text-2xl';
const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await getVerificationService()?.publicCompany((await params).slug);
  if (!c) return { title: 'Company not found' };
  return {
    title: c.name,
    robots: isDemo(c.slug) ? { index: false } : undefined,
    description: `${c.name}: ${TYPE_LABELS[c.type].toLowerCase()} serving ${c.cities.slice(0, 3).join(', ') || 'the Philippines'}. Checked by VServe.`,
    alternates: { canonical: `/companies/${c.slug}` },
  };
}

export default async function CompanyPage({ params }: Props) {
  const { slug } = await params;
  const [c, found, reviews] = await Promise.all([
    getVerificationService()?.publicCompany(slug),
    getBoardService()?.companies({ slug }),
    getRequestService()?.publicReviews(slug),
  ]);
  if (!c) notFound();
  const more = found?.[0];
  const items = reviews?.items ?? [];
  const removed = reviews?.removed ?? 0;
  const avg = items.length ? items.reduce((a, r) => a + r.rating, 0) / items.length : null;
  const installs = c.type !== 'distributor';
  const serves = more ? servesText(more) : null;
  const ask = installs ? (
    <div className="flex flex-col gap-3 rounded-3xl bg-sun-soft p-6">
      <h2 className={h2}>Want solar from them?</h2>
      {more?.takesCustomers === false ? (
        <p>They take no new customers now. Ask another company.</p>
      ) : (
        <>
          <p>They see your roof and your use, and answer within 24 hours. It is free.</p>
          <Link
            href={`/me/requests?company=${c.slug}`}
            className="inline-flex min-h-14 items-center justify-center rounded-2xl bg-sun px-6 text-lg font-bold text-sun-ink"
          >
            Ask for an offer
          </Link>
        </>
      )}
    </div>
  ) : null;
  return (
    <div className="flex flex-col gap-6">
      <Link href={`/market?show=${installs ? 'installers' : 'suppliers'}`} className={link}>
        Back to the marketplace
      </Link>
      <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-8">
          <header className="flex flex-col gap-3">
            <div className="flex items-center gap-4">
              {c.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- small logo from storage; size fixed
                <img
                  src={c.logoUrl}
                  alt={`${c.name} logo`}
                  width={72}
                  height={72}
                  loading="lazy"
                  className="size-18 rounded-xl border border-line object-contain"
                />
              ) : null}
              <div>
                <h1 className="font-display text-4xl leading-tight">{c.name}</h1>
                <p className="text-muted">
                  {TYPE_LABELS[c.type]}
                  {c.name !== c.legalName ? ` · ${c.legalName}` : ''}
                </p>
              </div>
            </div>
            {isDemo(c.slug) ? <DemoBanner what="Companies" /> : <LevelBadge level={c.level} />}
            {more?.about ? (
              <p className="max-w-prose whitespace-pre-line text-lg">{more.about}</p>
            ) : null}
            {/* Phones: right under the name. Wide screens: beside it. */}
            <div className="lg:hidden">{ask}</div>
          </header>

          {more?.photos.length ? (
            <section aria-labelledby="photos-h" className="flex flex-col gap-3">
              <h2 id="photos-h" className={h2}>
                Finished work
              </h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {more.photos.map((f) => (
                  <li key={f.url}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- uploaded by the company */}
                    <img
                      src={f.url}
                      alt={f.caption}
                      loading="lazy"
                      className="aspect-[4/3] w-full rounded-2xl object-cover"
                    />
                    <p className="pt-1 text-sm text-muted">{f.caption}</p>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">Photos from the company.</p>
            </section>
          ) : null}

          <section aria-labelledby="work-h" className="flex flex-col gap-3">
            <h2 id="work-h" className={h2}>
              Customer reviews
            </h2>
            {items.length === 0 ? (
              <EmptyState
                title="No reviews yet"
                body={
                  installs
                    ? 'Only customers of completed jobs booked through VServe Solar can review, two weeks after their system is commissioned.'
                    : 'Only buyers can review, after their order from the shop arrives.'
                }
              />
            ) : (
              <>
                <div className="flex items-center gap-6">
                  <p>
                    <strong className="block font-display text-5xl leading-none">
                      {avg!.toFixed(1)}
                    </strong>
                    <span className="text-sm text-muted">
                      {items.length} {items.length === 1 ? 'review' : 'reviews'}
                    </span>
                  </p>
                  <ul className="flex max-w-xs flex-1 flex-col gap-1 text-sm">
                    {[5, 4, 3, 2, 1].map((n) => {
                      const k = items.filter((r) => r.rating === n).length;
                      return (
                        <li
                          key={n}
                          className="grid grid-cols-[3.6rem_1fr_1.2rem] items-center gap-2"
                        >
                          <span>
                            {n} {n === 1 ? 'star' : 'stars'}
                          </span>
                          <span className="h-2.5 overflow-hidden rounded-full bg-sunken">
                            <span
                              className="block h-full bg-sun"
                              style={{ width: `${(k / items.length) * 100}%` }}
                            />
                          </span>
                          <span className="text-right tabular-nums">{k}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <ul className="border-b border-line">
                  {items.map((r, i) => (
                    <li key={i} className="flex flex-col gap-1 border-t border-line py-4">
                      <p className="font-bold">
                        <Stars n={r.rating} /> {r.reviewer}
                      </p>
                      <p>{r.body}</p>
                      <p className="text-sm text-muted">
                        {[
                          r.bought
                            ? 'Bought parts'
                            : r.systemKwp
                              ? `${r.systemKwp} kWp system`
                              : null,
                          new Date(r.createdAt).toLocaleDateString('en-PH', {
                            timeZone: 'Asia/Manila',
                            dateStyle: 'medium',
                          }),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                      {r.reply ? (
                        <p className="rounded-xl bg-sunken px-4 py-2">
                          <strong>Reply from {c.name}:</strong> {r.reply}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {removed ? (
              <p className="text-sm text-muted">
                {removed} {removed === 1 ? 'review was' : 'reviews were'} removed for breaking
                review rules.
              </p>
            ) : null}
          </section>
        </div>

        <aside className="flex flex-col gap-6">
          <div className="hidden lg:block">{ask}</div>
          {more?.items ? (
            <div className="flex flex-col gap-1 rounded-3xl bg-good-soft p-6">
              <h2 className={h2}>
                {more.items} {more.items === 1 ? 'item' : 'items'} in the shop
              </h2>
              {more.brands.length ? <p>{more.brands.join(', ')}</p> : null}
              <Link href="/shop" className={link}>
                Open the shop
              </Link>
            </div>
          ) : null}
          <section aria-labelledby="where-h" className="flex flex-col gap-1">
            <h2 id="where-h" className={h2}>
              {installs ? 'Where they work' : 'Where they deliver'}
            </h2>
            <p>
              {serves ? `${serves} in ` : ''}
              {c.cities.length ? placeList(c.cities, 50) : 'Not listed yet.'}
            </p>
            {more?.finished ? (
              <p>
                {more.finished}{' '}
                {installs
                  ? `${more.finished === 1 ? 'job' : 'jobs'} finished here`
                  : `${more.finished === 1 ? 'order' : 'orders'} delivered here`}
              </p>
            ) : null}
          </section>
          <section aria-labelledby="lic-h" className="flex flex-col gap-1">
            <h2 id="lic-h" className={h2}>
              Licensed people on the team
            </h2>
            {c.licences.length === 0 ? (
              <p className="text-muted">None listed yet.</p>
            ) : (
              <>
                <ul className="list-disc pl-5">
                  {c.licences.map((l) => (
                    <li key={l.licenceType}>
                      {LICENCE_TEXT[l.licenceType] ?? l.licenceType}
                      {l.people > 1 ? ` × ${l.people}` : ''}
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-muted">
                  VServe checked the licence numbers. Names are not shown here.
                </p>
              </>
            )}
          </section>
          <Link href="/calculators/quote-checker" className={link}>
            Got a quote from them? Check it here.
          </Link>
        </aside>
      </div>
    </div>
  );
}
