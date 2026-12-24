import { quoteScore } from '@vserve/calc';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Block, NextStep, Numbers } from '@/components/home/parts';
import { AllTools, BestTools } from '@/components/site/tools-board';
import electrician from '@/images/electrician.webp';
import house from '@/images/house.webp';
import mounting from '@/images/mounting.webp';
import { usageEstimate } from '@/lib/front/estimates';
import { one, peso, years } from '@/lib/front/format';
import { START_LINKS } from '@/lib/front/start-links';
import { companyRoad, customerRoad, type Road, technicianRoad } from '@/lib/home/road';
import {
  JOB_STEPS,
  QUOTE_LINES,
  SAMPLE_JOBS,
  SAMPLE_LEADS,
  SAMPLE_PEOPLE,
  SAMPLE_QUOTES,
  SAMPLE_USE_KWH,
  type SampleJob,
} from '@/lib/sample/data';
import { getMarketService } from '@/lib/services/service';
import { type CalcSettings, loadCalcSettings } from '@/lib/settings';
import { PEOPLE, type Person } from '@/lib/tools';

type P = { params: Promise<{ person: string }> };
export const revalidate = 3600;
export const dynamicParams = false;
export const generateStaticParams = () => PEOPLE.map((person) => ({ person }));
const isPerson = (p: string): p is Person => (PEOPLE as readonly string[]).includes(p);

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { person } = await params;
  return isPerson(person)
    ? { title: `Sample account: ${SAMPLE_PEOPLE[person].name}`, robots: { index: false } }
    : {};
}

const day = (inDays: number) =>
  inDays === 0
    ? 'Today'
    : new Date(Date.now() + inDays * 86_400_000).toLocaleDateString('en-PH', {
        timeZone: 'Asia/Manila',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
/** The road of a real dashboard, with a button that stays on this page. */
const here = (r: Road, href: string): Road => ({ ...r, next: { ...r.next, href } });
const MAKE: Record<Person, string> = {
  customer: 'Get my own offers',
  technician: 'Apply as a technician',
  company: 'Set up my company',
};

export default async function SamplePage({ params }: P) {
  const { person } = await params;
  if (!isPerson(person)) notFound();
  const settings = await loadCalcSettings();
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy px-4 py-3 text-navy-ink">
          <p>
            <strong>Sample account.</strong> Made-up people and numbers. Nothing is saved.
          </p>
          <nav aria-label="Sample accounts" className="flex flex-wrap gap-x-4">
            {PEOPLE.map((p) => (
              <Link
                key={p}
                href={`/sample/${p}`}
                aria-current={p === person ? 'page' : undefined}
                className="inline-flex min-h-12 items-center underline underline-offset-4 aria-[current=page]:font-bold aria-[current=page]:no-underline"
              >
                {SAMPLE_PEOPLE[p].name}
              </Link>
            ))}
          </nav>
        </div>
        <div>
          <h1 className="font-display text-4xl">Kumusta, {SAMPLE_PEOPLE[person].name}!</h1>
          <p className="text-muted">{SAMPLE_PEOPLE[person].full}</p>
        </div>
        {person === 'customer' ? (
          <Customer s={settings} />
        ) : person === 'technician' ? (
          <Technician />
        ) : (
          <Company />
        )}
      </div>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-sun-soft p-5 sm:p-7">
        <h2 className="font-display text-3xl">Ready to make your own?</h2>
        <Link
          href={START_LINKS[person]}
          className="inline-flex min-h-14 items-center rounded-[14px] bg-sun px-6 text-lg font-bold text-sun-ink"
        >
          {MAKE[person]}
        </Link>
      </section>
      <BestTools
        person={person}
        title="Best tools for this account"
        note="These are the real tools. Most open without signing in."
      />
      <AllTools person={person} heading="All tools" />
    </div>
  );
}

const FLAG = {
  in_range: 'Usual price',
  below_range: 'Very low. Ask why',
  above_range: 'High',
} as const;
const CLAIM = {
  plausible: 'Realistic',
  too_high: 'Too high for this size',
  too_low: 'Lower than expected',
} as const;

function Customer({ s }: { s: CalcSettings }) {
  const e = usageEstimate(SAMPLE_USE_KWH, s);
  const offers = SAMPLE_QUOTES.map((q) => ({
    ...q,
    r: quoteScore(
      {
        totalPricePhp: q.price,
        kwp: q.kwp,
        batteryPricePhp: q.battery,
        claimedKwhMonth: q.claim,
        itemsInWriting: q.inWriting,
      },
      SAMPLE_USE_KWH,
      s.config,
    ),
  }));
  const say = (n: number) =>
    n >= 80 ? 'Looks good' : n >= 60 ? 'Ask questions first' : 'Be careful';
  const rows: [string, (o: (typeof offers)[number]) => string][] = [
    ['Type', (o) => `${o.type}, ${one(o.kwp)} kWp`],
    ['Price with VAT', (o) => peso(o.price)],
    ['Price for each kWp', (o) => `${peso((o.price - o.battery) / o.kwp)}. ${FLAG[o.r.priceFlag]}`],
    ['Power promised', (o) => `${o.claim} kWh a month. ${CLAIM[o.r.claimFlag]}`],
    ...QUOTE_LINES.map((l): [string, (o: (typeof offers)[number]) => string] => [
      l,
      (o) => o.lines[l] ?? 'Not in writing',
    ]),
    ['Payment', (o) => o.terms],
    ['Offer ends', (o) => `${o.validDays} days left`],
  ];
  return (
    <>
      <NextStep
        person="customer"
        road={here(
          customerRoad({ monthlyKwh: SAMPLE_USE_KWH, missing: [] }, [
            { id: 'sample', status: 'open', accepted: 3, invites: 3 },
          ]),
          '#offers',
        )}
        photo={house}
        alt="House with solar panels on the roof and a pool in front"
      />
      <Numbers
        items={[
          { value: peso(e.savings), label: 'she could save a month', href: '/calculators/savings' },
          {
            value: `${e.panels} panels`,
            label: `${one(e.kwp)} kWp, ${Math.round(e.roofM2)} m² of roof`,
            href: '/roof-check',
          },
          {
            value: `${years(e.yearsLow, e.yearsHigh, ' to ')} years`,
            label: 'to pay back',
            href: '/financing',
          },
          { value: '3', label: 'offers to compare', href: '#offers' },
        ]}
      />
      <div id="offers" className="scroll-mt-24 pt-6">
        <Block id="offers-h" title="Ana’s three offers">
          <ul className="grid gap-4 md:grid-cols-3">
            {offers.map((o) => (
              <li
                key={o.id}
                className={`rounded-3xl p-5 ${o.r.score >= 80 ? 'bg-good-soft' : o.r.score >= 60 ? 'bg-sun-soft' : 'bg-bad-soft'}`}
              >
                <h3 className="text-lg font-bold">
                  <Link href={`/companies/${o.slug}`} className="underline underline-offset-4">
                    {o.company}
                  </Link>
                </h3>
                <p className="font-display text-4xl leading-tight tabular-nums">{peso(o.price)}</p>
                <p>
                  <strong>{o.r.score} of 100.</strong> {say(o.r.score)}
                </p>
                <p className="text-sm">{o.inWriting} of 12 items in writing</p>
              </li>
            ))}
          </ul>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Offers side by side"
          >
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr>
                  <th scope="col" className="w-44 border-b-2 border-line py-2 pr-4">
                    Same items, same order
                  </th>
                  {offers.map((o) => (
                    <th key={o.id} scope="col" className="border-b-2 border-line py-2 pr-4">
                      {o.company}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([name, get]) => (
                  <tr key={name}>
                    <th scope="row" className="border-b border-line py-2 pr-4 align-top">
                      {name}
                    </th>
                    {offers.map((o) => (
                      <td key={o.id} className="border-b border-line py-2 pr-4 align-top">
                        {get(o)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            <strong>The cheapest one is the risky one.</strong> It promises more power than the sun
            gives, and most of it is not in writing.{' '}
            <Link
              href="/calculators/quote-checker"
              className="font-bold underline underline-offset-4"
            >
              Check a quote of your own
            </Link>
          </p>
        </Block>
      </div>
    </>
  );
}

async function Technician() {
  const tiers = (await getMarketService()?.priceTable()) ?? [];
  const pay = (j: SampleJob) =>
    j.pay ?? (tiers.find((t) => t.maxKwp >= (j.kwp ?? 0))?.techCentavos ?? 0) / 100;
  const of = (st: SampleJob['state']) => SAMPLE_JOBS.filter((j) => j.state === st);
  const earned = of('done').reduce((a, j) => a + pay(j), 0);
  const Job = ({ j, tone }: { j: SampleJob; tone?: string }) => (
    <li
      className={tone ? `rounded-3xl p-5 ${tone}` : 'flex flex-col gap-1 border-t border-line py-4'}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-lg font-bold">{j.what}</h3>
        <p className="font-display text-2xl tabular-nums">{pay(j) ? peso(pay(j)) : 'Your price'}</p>
      </div>
      <p>
        {day(j.inDays)}, {j.part.toLowerCase()}. {j.place}, {j.km} km away
      </p>
      <p className="text-muted">{j.note}</p>
    </li>
  );
  return (
    <>
      <NextStep
        person="technician"
        road={here(
          technicianRoad(
            {
              status: 'approved',
              statusReason: null,
              listing: { listed: true } as Parameters<typeof technicianRoad>[0]['listing'],
            },
            { open: of('open').length, asked: 1, mine: 3 },
          ),
          '#asked',
        )}
        photo={electrician}
        alt="Technician working on an electrical panel"
        position="55% 40%"
      />
      <Numbers
        items={[
          { value: '1', label: 'company picked him', href: '#asked' },
          { value: String(of('open').length), label: 'open jobs near him', href: '#open' },
          { value: '1', label: 'job today', href: '#today' },
          { value: peso(earned), label: 'earned this month', href: '#done' },
        ]}
      />
      <div className="grid gap-10 pt-6 lg:grid-cols-2">
        <div id="today" className="scroll-mt-24">
          <Block id="today-h" title="Today’s job">
            <ul>
              {of('today').map((j) => (
                <Job key={j.id} j={j} tone="bg-good-soft" />
              ))}
            </ul>
            <ol className="flex list-decimal flex-col gap-2 pl-6">
              {JOB_STEPS.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          </Block>
        </div>
        <div className="flex flex-col gap-10">
          <div id="asked" className="scroll-mt-24">
            <Block id="asked-h" title="They picked Jun">
              <ul>
                {of('asked').map((j) => (
                  <Job key={j.id} j={j} tone="bg-info-soft" />
                ))}
              </ul>
              <p className="text-muted">He has 24 hours to say yes or no.</p>
            </Block>
          </div>
          <div id="open" className="scroll-mt-24">
            <Block id="open-h" title="Open jobs near Jun">
              <ul>
                {of('open').map((j) => (
                  <Job key={j.id} j={j} />
                ))}
              </ul>
            </Block>
          </div>
          <div id="done" className="scroll-mt-24">
            <Block id="done-h" title="Finished and paid">
              <ul>
                {of('done').map((j) => (
                  <Job key={j.id} j={j} />
                ))}
              </ul>
            </Block>
          </div>
        </div>
      </div>
    </>
  );
}

function Company() {
  const sent = SAMPLE_QUOTES[0]!;
  const crew = SAMPLE_JOBS.find((j) => j.id === 'crew')!;
  return (
    <>
      <NextStep
        person="company"
        road={here(
          companyRoad('demo', {
            papers: true,
            leads: SAMPLE_LEADS.length,
            quotes: 1,
            team: 3,
            requests: 1,
            manages: true,
            sells: true,
          }),
          '#leads',
        )}
        photo={mounting}
        alt="Installers in harnesses fixing solar rails to a metal frame"
        position="45% 50%"
      />
      <Numbers
        items={[
          { value: '1', label: 'customer request waiting', href: '#leads' },
          { value: String(SAMPLE_LEADS.length), label: 'open leads', href: '/w/demo/pipeline' },
          { value: peso(sent.price), label: 'quoted, waiting for a yes', href: '#quote' },
          { value: '1', label: 'technician asked for a crew', href: '#crew' },
        ]}
      />
      <div id="leads" className="scroll-mt-24 pt-6">
        <Block id="leads-h" title="Who to call first">
          <ul>
            {SAMPLE_LEADS.map((l) => (
              <li
                key={l.name}
                className="grid gap-x-6 border-t border-line py-4 sm:grid-cols-[1fr_1.4fr_1fr]"
              >
                <span>
                  <strong className="block text-lg">{l.name}</strong>
                  <span className="text-muted">{l.place}</span>
                </span>
                <span>
                  <strong className="block">{l.stage}</strong>
                  {l.detail}
                </span>
                <strong className="self-center">{l.next}</strong>
              </li>
            ))}
          </ul>
          <Link
            href="/w/demo/pipeline"
            className="inline-flex min-h-12 items-center self-start rounded-[14px] border-2 border-navy-muted px-5 font-bold"
          >
            Open the sample pipeline
          </Link>
        </Block>
      </div>
      <div className="grid gap-10 pt-6 lg:grid-cols-2">
        <div id="quote" className="scroll-mt-24">
          <Block id="quote-h" title="The quote Ana is reading">
            <dl>
              <div className="flex justify-between gap-4 border-t border-line py-3">
                <dt className="text-muted">Price with VAT</dt>
                <dd className="font-display text-2xl tabular-nums">{peso(sent.price)}</dd>
              </div>
              {QUOTE_LINES.map((l) => (
                <div key={l} className="flex justify-between gap-4 border-t border-line py-3">
                  <dt className="text-muted">{l}</dt>
                  <dd className="text-right font-bold">{sent.lines[l]}</dd>
                </div>
              ))}
            </dl>
            <p>
              The quote maker fills these in from the roof design. Ana sees the same quote in{' '}
              <Link
                href="/sample/customer#offers"
                className="font-bold underline underline-offset-4"
              >
                her account
              </Link>
              .
            </p>
          </Block>
        </div>
        <div id="crew" className="scroll-mt-24">
          <Block id="crew-h" title="Crew for the next install">
            <div className="rounded-3xl bg-good-soft p-5">
              <h3 className="text-lg font-bold">Jun Castro</h3>
              <p>
                {crew.what}, {crew.place}. Starts {day(crew.inDays)}.
              </p>
              <p className="font-display text-2xl tabular-nums">{peso(crew.pay!)}</p>
              <p className="text-muted">Asked. He has 24 hours to answer.</p>
            </div>
          </Block>
        </div>
      </div>
    </>
  );
}
