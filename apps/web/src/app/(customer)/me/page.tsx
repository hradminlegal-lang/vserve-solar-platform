import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SubmitButton } from '@/components/submit-button';
import { getAccountService } from '@/lib/auth';
import { getCompanyService } from '@/lib/companies';
import { signOutAction } from '@/lib/auth/actions';
import { ProfileForm } from '@/components/profile-form';
import { contentFor } from '@/lib/calculator-content';
import { CALCULATOR_PATHS, type CalculatorKind } from '@/lib/calculators';
import { SEED_SETTINGS } from '@/lib/settings';

export const metadata = { title: 'Me', robots: { index: false } };

function manila(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function localPhone(e164: string | null) {
  return e164 ? `0${e164.slice(3)}` : '';
}

export default async function MePage() {
  const svc = getAccountService();
  const account = await svc?.getAccount();

  if (!svc || !account) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Me</h1>
        <EmptyState
          title={svc ? 'Sign in to see your profile' : 'Accounts are not switched on yet'}
          body="Your saved results, energy profile and proposals live here."
          action={
            svc ? (
              <Link
                href="/sign-in?next=%2Fme"
                className="inline-flex min-h-12 items-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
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

  const saved = await svc.savedCalculations();
  const companies = (await getCompanyService()?.myCompanies()) ?? [];

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Me</h1>

      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Your details</h2>
        <p className="text-sm text-muted">
          Signed in as <strong className="text-ink">{account.email}</strong>
        </p>
        <ProfileForm fullName={account.fullName ?? ''} phone={localPhone(account.phone)} />
      </Card>

      <section aria-labelledby="saved-h" className="flex flex-col gap-2">
        <h2 id="saved-h" className="font-bold">
          Saved results
        </h2>
        {saved.length === 0 ? (
          <EmptyState
            title="Nothing saved yet"
            body="Use a calculator and press “Save to my profile” to keep the result here."
            action={
              <Link className="font-bold underline underline-offset-4" href="/calculators">
                Go to the calculators
              </Link>
            }
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {saved.map((r) => {
              const kind = r.kind as CalculatorKind;
              return (
                <li key={r.kind}>
                  <Card className="flex items-center justify-between gap-3">
                    <div>
                      <Link
                        href={CALCULATOR_PATHS[kind]}
                        className="font-bold underline underline-offset-4"
                      >
                        {contentFor(kind, SEED_SETTINGS).name}
                      </Link>
                      <p className="text-sm text-muted">Saved {manila(r.savedAt)}</p>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Card className="flex flex-col gap-1">
        <h2 className="font-bold">Get solar proposals</h2>
        <Link
          href="/me/requests"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          My proposal requests
        </Link>
        <Link
          href="/me/solar-profile"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          My solar profile
        </Link>
      </Card>

      <Card className="flex flex-col gap-1">
        <h2 className="font-bold">Paying for solar</h2>
        <Link
          href="/me/projects"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          My projects and payments
        </Link>
        <Link
          href="/me/referrals"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Refer a friend
        </Link>
        <Link
          href="/me/orders"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          My shop orders
        </Link>
        <Link
          href="/me/loans"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          My loan applications
        </Link>
        <Link
          href="/financing"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Compare loans
        </Link>
      </Card>

      <Card className="flex flex-col gap-1">
        <h2 className="font-bold">Panel cleaning and service</h2>
        <Link
          href="/me/system"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          My solar system
        </Link>
        <Link
          href="/me/bookings"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          My bookings
        </Link>
        <Link
          href="/services"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Book a service
        </Link>
        <Link
          href="/technicians/jobs"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Technician jobs
        </Link>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">For solar companies</h2>
        {companies.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {companies.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/w/${c.slug}`}
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  Open {c.name} workspace
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">
            Install solar? Register your company to get leads and use the design tools.
          </p>
        )}
        <Link
          href="/w/new"
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
        >
          Register a company
        </Link>
      </Card>

      <form action={signOutAction}>
        <SubmitButton variant="secondary">Sign out</SubmitButton>
      </form>
    </div>
  );
}
