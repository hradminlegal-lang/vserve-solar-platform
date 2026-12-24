import { EmptyState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Block, DashboardTabs, LinkRows, NextStep, Numbers } from '@/components/home/parts';
import { ProfileForm } from '@/components/profile-form';
import { AllTools, BestTools } from '@/components/site/tools-board';
import { SubmitButton } from '@/components/submit-button';
import electrician from '@/images/electrician.webp';
import house from '@/images/house.webp';
import { getAccountService } from '@/lib/auth';
import { signOutAction } from '@/lib/auth/actions';
import { contentFor } from '@/lib/calculator-content';
import { CALCULATOR_PATHS, type CalculatorKind } from '@/lib/calculators';
import { getCompanyService } from '@/lib/companies';
import { ROLE_LABELS } from '@/lib/companies/rules';
import { usageEstimate } from '@/lib/front/estimates';
import { one, peso, years } from '@/lib/front/format';
import { customerRoad, dashboardFor, technicianRoad } from '@/lib/home/road';
import { GUIDES } from '@/lib/learn/guides';
import { getRequestService } from '@/lib/requests/service';
import { getMarketService } from '@/lib/services/service';
import { loadCalcSettings } from '@/lib/settings';

export const metadata = { title: 'My dashboard', robots: { index: false } };

type SP = Record<string, string | string[] | undefined>;

function manila(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
const localPhone = (e164: string | null) => (e164 ? `0${e164.slice(3)}` : '');
const strong = 'font-bold underline underline-offset-4';

/** One dashboard per kind of account; every tool stays open to everyone. */
export default async function MePage({ searchParams }: { searchParams: Promise<SP> }) {
  const svc = getAccountService();
  const account = await svc?.getAccount();

  if (!svc || !account) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-3xl">Me</h1>
        <EmptyState
          title={svc ? 'Sign in to see your profile' : 'Accounts are not switched on yet'}
          body="Your saved results, energy profile and proposals live here."
          action={
            svc ? (
              <Link
                href="/sign-in?next=%2Fme"
                className="inline-flex min-h-12 items-center rounded-[14px] bg-sun px-4 font-bold text-sun-ink"
              >
                Sign in
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }
  if (!account.privacyConsentAt) redirect('/sign-in/consent?next=%2Fme');

  const sp = await searchParams;
  const requests = getRequestService();
  const market = getMarketService();
  const [saved, companies, profile, tech, settings] = await Promise.all([
    svc.savedCalculations(),
    getCompanyService()?.myCompanies() ?? [],
    requests?.solarProfile() ?? null,
    market?.myTechnician() ?? null,
    loadCalcSettings(),
  ]);
  const { person, kinds } = dashboardFor(typeof sp.as === 'string' ? sp.as : undefined, {
    technician: Boolean(tech),
    company: companies.length > 0,
    profile: Boolean(profile),
  });
  const known = account.fullName ?? (tech?.kind === 'individual' ? tech.displayName : null);
  const first = known?.trim().split(/\s+/)[0];

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-4xl">Kumusta{first ? `, ${first}` : ''}!</h1>
          <DashboardTabs kinds={kinds} person={person} />
        </div>
        {sp.welcome ? (
          <WarningBanner tone="good" title="Saved. This is your dashboard.">
            Your next step is always at the top.
          </WarningBanner>
        ) : null}
        {person === 'customer' ? (
          <CustomerTop
            road={customerRoad(profile, (await requests?.myRequests()) ?? [])}
            estimate={profile?.monthlyKwh ? usageEstimate(profile.monthlyKwh, settings) : null}
          />
        ) : null}
        {person === 'technician' && tech ? <TechnicianTop tech={tech} /> : null}
        {person === 'company' ? <Companies list={companies} /> : null}
      </div>

      <BestTools
        person={person}
        company={companies[0]?.slug}
        title="Best tools for you"
        note={
          person === 'customer'
            ? 'Picked for homes and businesses that want solar.'
            : person === 'technician'
              ? 'Picked for people who clean, check and repair solar.'
              : 'Picked for solar companies.'
        }
      />

      <Block id="mine-h" title="My things">
        <LinkRows
          items={[
            {
              href: '/me/requests',
              name: 'My proposal requests',
              text: 'Offers from companies, side by side',
              icon: 'check',
            },
            {
              href: '/me/solar-profile',
              name: 'My solar profile',
              text: 'Address, roof and monthly use',
              icon: 'home',
            },
            {
              href: '/me/projects',
              name: 'My projects and payments',
              text: 'Progress, papers and stage payments',
              icon: 'job',
            },
            {
              href: '/me/system',
              name: 'My solar system',
              text: 'Serials, warranties and service',
              icon: 'panel',
            },
            {
              href: '/me/bookings',
              name: 'My bookings',
              text: 'Cleaning, checks and repairs',
              icon: 'tool',
            },
            {
              href: '/me/orders',
              name: 'My shop orders',
              text: 'Payments, delivery and returns',
              icon: 'shop',
            },
            {
              href: '/me/loans',
              name: 'My loan applications',
              text: 'Status and papers to send',
              icon: 'loan',
            },
            {
              href: '/me/referrals',
              name: 'Refer a friend',
              text: 'Your link and your rewards',
              icon: 'gift',
            },
          ]}
        />
      </Block>

      <div className="grid gap-10 md:grid-cols-2">
        <Block id="saved-h" title="Saved results">
          {saved.length === 0 ? (
            <EmptyState
              title="Nothing saved yet"
              body="Use a calculator and press “Save to my profile” to keep the result here."
              action={
                <Link className={strong} href="/calculators">
                  Go to the calculators
                </Link>
              }
            />
          ) : (
            <ul>
              {saved.map((r) => {
                const kind = r.kind as CalculatorKind;
                return (
                  <li key={r.kind} className="border-t border-line py-1">
                    <Link
                      href={CALCULATOR_PATHS[kind]}
                      className={`inline-flex min-h-12 items-center ${strong}`}
                    >
                      {contentFor(kind, settings).name}
                    </Link>
                    <p className="text-sm text-muted">Saved {manila(r.savedAt)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Block>
        <Block id="details-h" title="Your details">
          <p className="text-muted">
            Signed in as <strong className="text-ink">{account.email}</strong>
          </p>
          <ProfileForm fullName={account.fullName ?? ''} phone={localPhone(account.phone)} />
          <form action={signOutAction}>
            <SubmitButton variant="secondary">Sign out</SubmitButton>
          </form>
        </Block>
      </div>

      {person !== 'company' && companies.length > 0 ? <Companies list={companies} /> : null}
      {!tech || !companies.length ? (
        <Block id="more-h" title="Do more with this account">
          <LinkRows
            items={[
              ...(tech
                ? []
                : [
                    {
                      href: '/start/technician',
                      name: 'Take solar jobs',
                      text: 'Apply with your licence, 4 steps',
                      icon: 'tool' as const,
                    },
                  ]),
              ...(companies.length
                ? []
                : [
                    {
                      href: '/start/company',
                      name: 'Run a solar company',
                      text: 'Leads, designs and quotes, 4 steps',
                      icon: 'company' as const,
                    },
                  ]),
            ]}
          />
        </Block>
      ) : null}

      <Block id="read-h" title="Read next">
        <LinkRows
          items={[
            ...GUIDES.filter((g) => g.who.includes(person))
              .slice(0, 3)
              .map((g) => ({
                href: `/learn/${g.id}`,
                name: g.title,
                text: g.text,
                icon: 'book' as const,
              })),
            {
              href: '/promos',
              name: 'Promos, loans and rules',
              text: 'Each with its source',
              icon: 'tag',
            },
          ]}
        />
      </Block>

      <AllTools person={person} company={companies[0]?.slug} heading="All tools" />
    </div>
  );
}

function CustomerTop({
  road,
  estimate: e,
}: {
  road: ReturnType<typeof customerRoad>;
  estimate: ReturnType<typeof usageEstimate> | null;
}) {
  return (
    <>
      <NextStep
        person="customer"
        road={road}
        photo={house}
        alt="House with solar panels on the roof and a pool in front"
      />
      {e ? (
        <div>
          <Numbers
            items={[
              {
                value: peso(e.savings),
                label: 'you could save a month',
                href: '/calculators/savings',
              },
              {
                value: `${e.panels} panels`,
                label: `${one(e.kwp)} kWp, ${Math.round(e.roofM2)} m² of roof`,
                href: '/roof-check',
              },
              {
                value: `${peso(e.priceLow)} to ${peso(e.priceHigh)}`,
                label: 'likely price, no battery',
                href: '/me/requests',
              },
              {
                value: `${years(e.yearsLow, e.yearsHigh, ' to ')} years`,
                label: 'to pay back',
                href: '/financing',
              },
            ]}
          />
          <p className="pt-2 text-sm text-muted">
            Estimate only, from about {Math.round(e.usageKwh).toLocaleString('en-PH')} kWh a month.
            A company confirms it on site.
          </p>
        </div>
      ) : null}
    </>
  );
}

async function TechnicianTop({
  tech,
}: {
  tech: NonNullable<
    Awaited<ReturnType<NonNullable<ReturnType<typeof getMarketService>>['myTechnician']>>
  >;
}) {
  const market = getMarketService()!;
  const [open, mine, asked] =
    tech.status === 'approved'
      ? await Promise.all([market.openJobs(), market.myJobs(), market.requests()])
      : [[], [], []];
  const active = mine.filter((j) => !['completed', 'cancelled'].includes(j.status)).length;
  const done = mine.filter((j) => j.status === 'completed').length;
  return (
    <>
      <NextStep
        person="technician"
        road={technicianRoad(tech, { open: open.length, asked: asked.length, mine: mine.length })}
        photo={electrician}
        alt="Technician working on an electrical panel"
        position="55% 40%"
      />
      {tech.status === 'approved' ? (
        <Numbers
          items={[
            { value: String(asked.length), label: 'picked you', href: '/technicians/jobs' },
            { value: String(open.length), label: 'open jobs near you', href: '/technicians/jobs' },
            { value: String(active), label: 'jobs in progress', href: '/technicians/jobs' },
            { value: String(done), label: 'jobs finished', href: '/technicians/jobs' },
          ]}
        />
      ) : null}
    </>
  );
}

function Companies({
  list,
}: {
  list: { id: string; slug: string; name: string; role: keyof typeof ROLE_LABELS }[];
}) {
  return (
    <section aria-label="My companies" className="rounded-3xl bg-info-soft p-5 sm:p-7">
      <h2 className="pb-2 font-display text-3xl">My companies</h2>
      <ul>
        {list.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3"
          >
            <span>
              <strong className="block text-lg">{c.name}</strong>
              {ROLE_LABELS[c.role]}
            </span>
            <Link
              href={`/w/${c.slug}`}
              className="inline-flex min-h-12 items-center rounded-[14px] bg-sun px-5 py-2 font-bold text-sun-ink"
            >
              Open {c.name} workspace
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
