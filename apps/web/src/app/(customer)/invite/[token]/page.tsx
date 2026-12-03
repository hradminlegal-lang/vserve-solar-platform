import { Card, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { SubmitButton } from '@/components/submit-button';
import { getAccountService } from '@/lib/auth';
import { acceptInviteAction } from '@/lib/companies/actions';
import { FAIL_TEXT } from '@/lib/companies/messages';
import type { Fail } from '@/lib/companies/types';

export const metadata = { title: 'Join a company', robots: { index: false } };

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const error =
    typeof sp.error === 'string' && sp.error in FAIL_TEXT ? FAIL_TEXT[sp.error as Fail] : null;
  const account = await getAccountService()?.getAccount();
  const here = `/invite/${token}`;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Join your company on VServe Solar</h1>
      {error ? <WarningBanner tone="bad" title={error} /> : null}
      <Card className="flex flex-col gap-3">
        {account ? (
          <>
            <p>
              You are signed in as <strong>{account.email}</strong>. The invite must be for this
              email.
            </p>
            <form action={acceptInviteAction}>
              <input type="hidden" name="token" value={token} />
              <SubmitButton fullWidth>Accept invite</SubmitButton>
            </form>
          </>
        ) : (
          <>
            <p>Sign in with the email address the invite was sent to.</p>
            <Link
              href={`/sign-in?${new URLSearchParams({ next: here }).toString()}`}
              className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
            >
              Sign in to accept
            </Link>
          </>
        )}
      </Card>
    </div>
  );
}
