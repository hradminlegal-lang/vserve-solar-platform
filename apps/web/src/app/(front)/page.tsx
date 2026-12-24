import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import { HeroEstimate } from '@/components/front/hero-estimate';
import { SolarExplainer } from '@/components/front/solar-explainer';
import { SiteFooter } from '@/components/site/site-footer';
import { Icon } from '@/components/site/icon';
import { PersonLabels } from '@/components/site/tools-board';
import crew from '@/images/crew.webp';
import electrician from '@/images/electrician.webp';
import house from '@/images/house.webp';
import mounting from '@/images/mounting.webp';
import panels from '@/images/panels.webp';
import redroof from '@/images/redroof.webp';
import sunset from '@/images/sunset.webp';
import { assumptionsLine, billEstimates } from '@/lib/front/estimates';
import { START_LINKS } from '@/lib/front/start-links';
import { GUIDES } from '@/lib/learn/guides';
import { promoDay, PROMOS } from '@/lib/learn/promos';
import { loadCalcSettings } from '@/lib/settings';
import { toolHref, TOOLS } from '@/lib/tools';

const DOORS: {
  href: string;
  photo: StaticImageData;
  alt: string;
  title: string;
  text: string;
  go: string;
  tone: string;
}[] = [
  {
    href: START_LINKS.customer,
    photo: house,
    alt: 'House with a pool and solar panels on its roof',
    title: 'I want solar',
    text: 'Check your roof, compare up to 3 offers side by side, and look after your system.',
    go: 'Start with your bill, 4 steps',
    tone: 'bg-sun-soft',
  },
  {
    href: START_LINKS.technician,
    photo: electrician,
    alt: 'Technician working on an electrical panel',
    title: 'I clean and repair solar',
    text: 'See paid jobs near you, with your pay shown before you accept.',
    go: 'Apply with your licence, 4 steps',
    tone: 'bg-good-soft',
  },
  {
    href: START_LINKS.company,
    photo: mounting,
    alt: 'Installers in harnesses fixing solar rails to a metal frame',
    title: 'I run a solar company',
    text: 'Leads, roof designs, quotes and projects in one place.',
    go: 'Set up your workspace, 4 steps',
    tone: 'bg-info-soft',
  },
];

const STEPS = [
  ['The customer asks', 'One request goes to up to 3 companies that VServe checked.'],
  ['Companies quote', 'Every quote uses the same format, so it is easy to compare.'],
  ['Technicians join in', 'Companies hire crew. Everyone sees the pay before saying yes.'],
  ['The system stays healthy', 'Cleaning, repairs and warranties stay on one record.'],
] as const;

const WORKS: [StaticImageData, string, string][] = [
  [house, 'Cabuyao', '10.9 kWp'],
  [sunset, 'Parañaque', '10.92 kWp'],
  [redroof, 'The Sonoma, Santa Rosa', '5.45 kWp, hybrid'],
  [panels, 'BF International Village', '10.22 kWp'],
];

const RULES = PROMOS.filter((p) => p.group === 'rule').slice(0, 3);
const PICKS = ['quote-check', 'battery', 'loans', 'run', 'roof', 'service'];
const more =
  'inline-flex min-h-12 items-center self-start rounded-[14px] border-2 border-navy-muted px-5 font-bold';
const wrap = 'mx-auto max-w-[1320px] px-4 lg:px-8';

export default async function HomePage() {
  const settings = await loadCalcSettings();
  return (
    <>
      <section className="grid bg-navy text-navy-ink lg:grid-cols-[1.12fr_1fr]">
        <div className="flex flex-col justify-center gap-5 px-4 py-9 lg:py-16 lg:pr-12 lg:pl-[max(2rem,calc((100vw-1320px)/2+2rem))]">
          <h1 className="font-display text-[clamp(2.1rem,4.4vw,3.6rem)] leading-[1.04]">
            See what solar saves you, before anyone sells to you
          </h1>
          <p className="text-lg text-navy-muted">
            Slide to your usual electric bill. No sign-up, no phone number.
          </p>
          <HeroEstimate
            rows={billEstimates(settings)}
            assumptions={assumptionsLine(settings)}
            href={START_LINKS.customer}
          />
        </div>
        <figure className="relative min-h-64">
          <Image
            src={crew}
            alt="VServe Solar crew in harnesses beside panels they installed on a roof"
            fill
            priority
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover object-[50%_60%]"
          />
          <figcaption className="absolute bottom-0 left-0 bg-navy px-3 py-2 text-sm text-navy-muted">
            VServe crew in Pansol, Calamba. 16.37 kWp.
          </figcaption>
        </figure>
      </section>

      <section aria-labelledby="doors" className={`${wrap} flex flex-col gap-8 py-12 lg:py-20`}>
        <div>
          <h2 id="doors" className="font-display text-4xl">
            Welcome! What brings you here?
          </h2>
          <p className="mt-2 text-lg text-muted">
            Pick one. We set up the right tools and show you the first step.
          </p>
        </div>
        <ul className="grid gap-4 lg:grid-cols-3 lg:gap-6">
          {DOORS.map((d) => (
            <li key={d.title}>
              <Link
                href={d.href}
                className={`group flex h-full overflow-hidden rounded-2xl lg:flex-col ${d.tone}`}
              >
                <Image
                  src={d.photo}
                  alt={d.alt}
                  sizes="(min-width: 1024px) 420px, 120px"
                  className="w-28 shrink-0 object-cover object-[64%_40%] lg:h-52 lg:w-full lg:object-center"
                />
                <span className="flex flex-1 flex-col gap-2 p-4 lg:p-6">
                  <span className="font-display text-2xl leading-tight lg:text-3xl">{d.title}</span>
                  <span>{d.text}</span>
                  <strong className="mt-auto pt-2 group-hover:underline">
                    {d.go} <span aria-hidden>→</span>
                  </strong>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-lg">
          Want to look around first?{' '}
          <Link
            href="/sample"
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            Open a sample account
          </Link>
        </p>
      </section>

      <section aria-labelledby="how" className="bg-sunken py-12 lg:py-20">
        <div className={`${wrap} flex flex-col gap-6`}>
          <div>
            <h2 id="how" className="font-display text-4xl">
              How solar works, in ten seconds
            </h2>
            <p className="mt-2 text-lg text-muted">
              Tap a kind of solar, then see what happens at noon, at night and in a brownout.
            </p>
          </div>
          <SolarExplainer />
        </div>
      </section>

      <section aria-labelledby="tools" className={`${wrap} flex flex-col gap-6 py-12 lg:py-20`}>
        <div>
          <h2 id="tools" className="font-display text-4xl">
            Tools that do the hard part
          </h2>
          <p className="mt-2 text-lg text-muted">Free for everyone. Most need no account.</p>
        </div>
        <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
          {PICKS.map((id) => TOOLS.find((t) => t.id === id)!).map((t) => (
            <li key={t.id}>
              <Link href={toolHref(t)} className="group flex gap-4 border-t border-line py-4">
                <span className="self-start rounded-xl bg-sun-soft">
                  <Icon name={t.icon} />
                </span>
                <span className="flex flex-col gap-1">
                  <strong className="text-lg leading-tight group-hover:underline">{t.name}</strong>
                  <span className="text-muted">{t.text}</span>
                  <PersonLabels who={t.who} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link
          href="/tools"
          className="inline-flex min-h-12 items-center self-start rounded-[14px] border-2 border-navy-muted px-5 font-bold"
        >
          See all {TOOLS.length} tools
        </Link>
      </section>

      <section aria-label="Learn and save" className="bg-sunken py-12 lg:py-20">
        <div className={`${wrap} grid gap-12 lg:grid-cols-2 lg:gap-20`}>
          <div className="flex flex-col gap-4">
            <h2 className="font-display text-4xl">Good to know before you buy</h2>
            <ul>
              {GUIDES.slice(0, 4).map((g) => (
                <li key={g.id}>
                  <Link href={`/learn/${g.id}`} className="group block border-t border-line py-4">
                    <strong className="block text-lg leading-tight group-hover:underline">
                      {g.title}
                    </strong>
                    <span className="text-muted">{g.text}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/learn" className={more}>
              All guides and solar words
            </Link>
          </div>
          <div className="flex flex-col gap-4">
            <h2 className="font-display text-4xl">Loans and rules that help you</h2>
            <ul>
              {RULES.map((p) => (
                <li key={p.title} className="border-t border-line py-4">
                  <strong className="block text-lg leading-tight">{p.title}</strong>
                  <span className="text-muted">
                    {p.source.name}. Checked {promoDay(p.checkedOn)}
                  </span>
                </li>
              ))}
            </ul>
            <Link href="/promos" className={more}>
              See promos, loans and rules
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="community" className="bg-sun-soft py-12 lg:py-20">
        <div className={`${wrap} flex flex-col gap-8`}>
          <h2 id="community" className="max-w-3xl font-display text-4xl">
            One place for customers, companies and technicians
          </h2>
          <ol className="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <h3 className="font-display text-2xl">
                  {i + 1}. {title}
                </h3>
                <p className="mt-1">{text}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/community"
              className="inline-flex min-h-12 items-center rounded-[14px] bg-navy px-5 font-bold text-navy-ink"
            >
              Ask the community
            </Link>
            <Link href="/shop" className={more}>
              Open the solar shop
            </Link>
            <Link href="/companies" className={more}>
              Find a solar company
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="works" className={`${wrap} flex flex-col gap-6 py-12 lg:py-20`}>
        <h2 id="works" className="font-display text-4xl">
          Roofs by VServe Solar
        </h2>
        <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {WORKS.map(([photo, place, size]) => (
            <li key={place}>
              <Image
                src={photo}
                alt={`Solar panels on a roof, ${place}`}
                sizes="(min-width: 1024px) 300px, 45vw"
                className="aspect-4/3 w-full rounded-xl object-cover"
              />
              <p className="pt-2 leading-snug">
                <strong>{place}</strong>
                <br />
                {size}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <SiteFooter />
    </>
  );
}
