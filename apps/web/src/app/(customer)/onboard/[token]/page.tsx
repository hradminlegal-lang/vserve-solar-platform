import { Card, EmptyState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { OnboardingForm } from '@/components/onboarding/onboarding-form';
import { getAccountService } from '@/lib/auth';
import { getOnboardingService } from '@/lib/onboarding';

export const metadata = { title: 'Your solar details', robots: { index: false } };
export const dynamic = 'force-dynamic';

const CLOSED = {
  used: 'These details were already sent.',
  expired: 'This link has expired.',
  revoked: 'This link was replaced by a newer one.',
} as const;

/** Customer onboarding link (docs/sales-pipeline.md). */
export default async function OnboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const svc = getOnboardingService();
  const info = svc && /^[0-9a-f]{48}$/.test(token) ? await svc.info(token) : null;

  if (!info) {
    return (
      <div className="mx-auto max-w-md">
        <EmptyState
          title="Link not found"
          body="Check the link in your message, or ask the company to send it again."
        />
      </div>
    );
  }

  if (sp.done) {
    const failed = Number(sp.failed ?? 0);
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Thank you</h1>
        <WarningBanner tone="good" title={`Your details were sent to ${info.companyName}.`}>
          They will contact you about your solar offer.
        </WarningBanner>
        {failed > 0 ? (
          <WarningBanner
            tone="warn"
            title={`${failed} bill${failed === 1 ? '' : 's'} could not be sent.`}
          >
            You can send them to the company by message instead.
          </WarningBanner>
        ) : null}
        <Link
          href="/calculators"
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Try the solar calculators
        </Link>
      </div>
    );
  }

  const account = await getAccountService()?.getAccount();
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">
        Your solar details for {info.companyName}
      </h1>
      {info.status !== 'open' ? (
        <WarningBanner tone="warn" title={CLOSED[info.status]}>
          Ask {info.companyName} for a new link if you need to change something.
        </WarningBanner>
      ) : !account ? (
        <Card className="flex flex-col gap-3">
          <p>
            {info.companyName} asked for a few details so they can prepare a solar offer for you. It
            takes about 5 minutes. Have a recent electric bill ready.
          </p>
          <p>First, sign in with your email. We send you a code; no password needed.</p>
          <Link
            href={`/sign-in?${new URLSearchParams({ next: `/onboard/${token}` }).toString()}`}
            className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
          >
            Sign in to continue
          </Link>
        </Card>
      ) : (
        <Card>
          <p className="mb-4 text-sm text-muted">
            Signed in as {account.email}. Only your name and mobile number are required.
          </p>
          <OnboardingForm
            token={token}
            companyName={info.companyName}
            name={account.fullName ?? ''}
          />
        </Card>
      )}
    </div>
  );
}
