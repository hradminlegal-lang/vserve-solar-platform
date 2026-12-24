import { Input, Select } from '@vserve/ui';
import Image from 'next/image';
import Link from 'next/link';
import {
  CompanyList,
  CustomerList,
  NoPosts,
  PostList,
  TechnicianList,
} from '@/components/board/lists';
import { SubmitButton } from '@/components/submit-button';
import house from '@/images/house.webp';
import { getAccountService } from '@/lib/auth';
import { getBoardService, PAGE_SIZE } from '@/lib/board/service';
import { getCompanyService } from '@/lib/companies';
import { getRequestService } from '@/lib/requests/service';
import { getMarketService } from '@/lib/services/service';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Marketplace',
  description:
    'Get solar installed, find a checked technician or supplier, and see solar jobs and customers in the Philippines.',
  alternates: { canonical: '/market' },
};

const NEED = { installers: 'Installers', technicians: 'Technicians', suppliers: 'Suppliers' };
const OFFER = { jobs: 'Jobs', customers: 'Customers', repairs: 'Repairs' };
type Show = keyof typeof NEED | keyof typeof OFFER;
const TITLE: Record<Show, string> = {
  installers: 'Companies that install solar',
  technicians: 'Technicians who clean and repair',
  suppliers: 'Suppliers of panels and parts',
  jobs: 'Companies looking for people',
  customers: 'Customers who want solar',
  repairs: 'Homeowners who need a repair',
};
const TRUST = {
  title: 'Reviews you can trust',
  steps: [
    'VServe checks the papers before anyone is listed.',
    'Only a customer of a finished job or a delivered order can review.',
    'They can reply once. They cannot remove a review.',
  ],
  money: 'Nobody can pay to be higher on the list.',
  tint: 'bg-info-soft',
};
const HOW: Record<Show, typeof TRUST> = {
  installers: TRUST,
  technicians: TRUST,
  suppliers: TRUST,
  jobs: {
    title: 'How you get the job',
    steps: [
      'Say you can do it. The company sees your profile and stars.',
      'They pick you and pay VServe.',
      'You see the address and phone number. You are paid after the work is approved.',
    ],
    money: 'Free to answer. VServe keeps 5% of the price.',
    tint: 'bg-good-soft',
  },
  customers: {
    title: 'How you win a customer',
    steps: [
      'Take one of the 3 places. You see the name and phone number.',
      'Visit, design and send your quote from your workspace.',
      'The customer compares the offers and your stars.',
    ],
    money: '1 credit for each customer.',
    tint: 'bg-info-soft',
  },
  repairs: {
    title: 'How a repair works',
    steps: [
      'The owner says what is wrong.',
      'Up to 5 checked technicians send a price.',
      'The owner picks one and pays. Then the technician sees the address.',
    ],
    money: 'Free to answer. VServe keeps 5% of the price.',
    tint: 'bg-good-soft',
  },
};
const chip =
  'inline-flex min-h-12 items-center rounded-full border-2 border-line px-5 font-bold aria-[current=true]:border-navy aria-[current=true]:bg-navy aria-[current=true]:text-navy-ink';
const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';

type SP = Record<string, string | string[] | undefined>;

export default async function MarketPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const show: Show =
    typeof sp.show === 'string' && (sp.show in NEED || sp.show in OFFER)
      ? (sp.show as Show)
      : 'installers';
  const need = show in NEED;
  const city = typeof sp.city === 'string' ? sp.city.slice(0, 80) : '';
  const serves = sp.serves === 'home' || sp.serves === 'business' ? sp.serves : undefined;
  const page = Math.min(100, Math.max(0, Math.trunc(Number(sp.page)) || 0));
  const at = (p: number) =>
    `/market?${new URLSearchParams({ show, ...(city ? { city } : {}), ...(serves ? { serves } : {}), ...(p ? { page: String(p) } : {}) })}#list`;
  const board = getBoardService();
  const how = HOW[show];

  let body: React.ReactNode;
  let more = false;
  const nobody = (title: string) => (
    <NoPosts
      title={title}
      body={
        city
          ? `Nothing in “${city}” now. Try another city or leave it empty.`
          : need
            ? 'New ones show here as soon as VServe has checked them.'
            : 'New ones show here at once. Come back soon.'
      }
    />
  );
  if (show === 'installers' || show === 'suppliers') {
    const kind = show === 'installers' ? 'installer' : 'supplier';
    const list = (await board?.companies({ kind, city, serves })) ?? [];
    body = <CompanyList list={list} kind={kind} empty={nobody(`No ${show} found`)} />;
  } else if (show === 'technicians') {
    const list = (await getMarketService()?.directory({ city })) ?? [];
    body = <TechnicianList list={list} empty={nobody('No technicians found')} />;
  } else if (show === 'customers') {
    const signedIn = await getAccountService()?.currentUserId();
    const mine = signedIn ? ((await getCompanyService()?.myCompanies()) ?? []) : [];
    const company = mine.find((c) => c.slug === sp.company) ?? mine[0];
    const list =
      (await getRequestService()?.openCustomers({ companyId: company?.id, city, page })) ?? [];
    more = list.length === PAGE_SIZE;
    body = <CustomerList list={list} company={company?.slug} empty={nobody('No customers now')} />;
  } else {
    const list = (await board?.posts({ home: show === 'repairs', city, page })) ?? [];
    more = list.length === PAGE_SIZE;
    body = (
      <PostList
        list={list}
        empty={nobody(show === 'jobs' ? 'No open jobs now' : 'No open repairs now')}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl">Marketplace</h1>
          <p className="pt-2 text-lg text-muted">Get solar, get help, or find work near you.</p>
        </div>
        <nav
          aria-label="What brings you here"
          className="grid w-full grid-cols-2 gap-1.5 rounded-2xl bg-sunken p-1.5 md:w-auto"
        >
          {(
            [
              ['/market', 'I need solar or help', need],
              ['/market?show=jobs', 'I offer solar work', !need],
            ] as const
          ).map(([href, label, on]) => (
            <Link
              key={href}
              href={href}
              aria-current={on ? 'true' : undefined}
              className="flex min-h-12 items-center justify-center rounded-xl px-4 text-center font-bold leading-tight aria-[current=true]:bg-navy aria-[current=true]:text-navy-ink"
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>

      {need ? (
        <section
          aria-label="Ask for what you need"
          className="grid gap-5 lg:grid-cols-[1.75fr_1fr]"
        >
          <div className="grid overflow-hidden rounded-3xl bg-navy text-navy-ink sm:grid-cols-[1fr_1.2fr]">
            <div className="relative min-h-44 lg:min-h-80">
              <Image
                src={house}
                alt="House with solar panels on its roof"
                fill
                priority
                sizes="(min-width: 1024px) 320px, 100vw"
                className="object-cover"
              />
            </div>
            <div className="flex flex-col justify-center gap-4 p-6 lg:p-8">
              <h2 className="font-display text-3xl leading-tight lg:text-4xl">
                Get solar installed
              </h2>
              <p className="text-lg text-navy-muted">
                For a home or a business. Up to 3 checked companies send an offer. Compare them side
                by side.
              </p>
              <Link
                href="/me/requests"
                className="flex min-h-14 items-center justify-center rounded-2xl bg-sun px-6 text-lg font-bold text-sun-ink"
              >
                Ask for offers
              </Link>
            </div>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
            <div className="flex flex-col justify-center gap-1 rounded-3xl bg-good-soft p-6">
              <h2 className="font-display text-2xl">Repair or cleaning</h2>
              <p>Say what is wrong. Technicians send you a price. Cleaning has fixed prices.</p>
              <p className="flex flex-wrap gap-x-5">
                <Link href="/market/post" className={link}>
                  Ask technicians
                </Link>
                <Link href="/services" className={link}>
                  Book cleaning
                </Link>
              </p>
            </div>
            <div className="flex flex-col justify-center gap-1 rounded-3xl bg-sun-soft p-6">
              <h2 className="font-display text-2xl">Panels, batteries and parts</h2>
              <p>Buy in the shop. Companies can also send suppliers a parts list.</p>
              <Link href="/shop" className={link}>
                Find parts
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-14">
        <section id="list" aria-labelledby="list-h" className="flex scroll-mt-24 flex-col gap-4">
          <h2 id="list-h" className="font-display text-3xl leading-tight">
            {need ? 'Or choose someone yourself' : 'Work and customers near you'}
          </h2>
          <nav aria-label="Lists" className="flex flex-wrap gap-2">
            {Object.entries(need ? NEED : OFFER).map(([k, label]) => (
              <Link
                key={k}
                href={`/market?${new URLSearchParams({ show: k, ...(city ? { city } : {}) })}#list`}
                aria-current={k === show ? 'true' : undefined}
                className={chip}
              >
                {label}
              </Link>
            ))}
          </nav>
          <form
            method="get"
            action="/market#list"
            aria-label={`Search ${TITLE[show].toLowerCase()}`}
            className="grid grid-cols-[1fr_auto] items-end gap-3 *:data-[wide=yes]:col-span-2 sm:grid-cols-[1fr_auto_auto] sm:*:data-[wide=yes]:col-span-1"
          >
            <input type="hidden" name="show" value={show} />
            <div data-wide={show === 'installers' ? 'yes' : 'no'}>
              <Input name="city" label="City or town" defaultValue={city} maxLength={80} />
            </div>
            {show === 'installers' ? (
              <Select
                name="serves"
                label="For"
                defaultValue={serves ?? ''}
                options={[
                  { value: '', label: 'Homes and businesses' },
                  { value: 'home', label: 'A home' },
                  { value: 'business', label: 'A business' },
                ]}
              />
            ) : (
              <span className="hidden sm:block" />
            )}
            <SubmitButton variant="secondary">Search</SubmitButton>
          </form>
          <h3 className="sr-only">{TITLE[show]}</h3>
          {body}
          <nav aria-label="Pages" className="flex justify-between gap-4 empty:hidden">
            {page ? (
              <Link href={at(page - 1)} className={chip}>
                Newer
              </Link>
            ) : null}
            {more ? (
              <Link href={at(page + 1)} className={`ml-auto ${chip}`}>
                Older
              </Link>
            ) : null}
          </nav>
        </section>
        <aside className="flex flex-col gap-5">
          <div className={`flex flex-col gap-3 rounded-3xl p-6 ${how.tint}`}>
            <h2 className="font-display text-2xl">{how.title}</h2>
            <ol className="flex list-decimal flex-col gap-2 pl-5">
              {how.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="font-bold">{how.money}</p>
          </div>
          <div className="flex flex-col gap-1 px-1">
            {need ? (
              <Link href="/trust/levels" className={link}>
                What VServe checks
              </Link>
            ) : (
              <>
                <h2 className="font-display text-2xl">Not here yet?</h2>
                <Link href="/start/technician" className={link}>
                  Join as a technician
                </Link>
                <Link href="/start/company" className={link}>
                  Join as a company
                </Link>
                <p className="pt-2">
                  <strong>Need people?</strong> Post a job from Hire in your workspace.
                </p>
                <Link href="/w" className={link}>
                  Open my workspace
                </Link>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
