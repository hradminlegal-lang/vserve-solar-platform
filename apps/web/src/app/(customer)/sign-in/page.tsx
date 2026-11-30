import { Card, EmptyState, Input, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SubmitButton } from '@/components/submit-button';
import { getAccountService } from '@/lib/auth';
import { sendCodeAction, verifyCodeAction } from '@/lib/auth/actions';
import { pendingEmail } from '@/lib/auth/pending';
import { safeNext } from '@/lib/auth/validation';

export const metadata = { title: 'Sign in', robots: { index: false } };

const ERRORS: Record<string, string> = {
  email: 'Enter a valid email address.',
  code: 'That code is wrong or has expired. Check the latest email, or send a new code.',
  rate: 'Too many tries. Wait a minute, then try again.',
  send: 'We could not send the email. Please try again.',
  expired: 'Your sign-in took too long. Enter your email again.',
  unavailable: 'Sign-in is not available right now.',
};

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SignInPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const next = safeNext(one(sp.next));
  const error = ERRORS[one(sp.error) ?? ''];
  const svc = getAccountService();
  if (!svc) {
    return (
      <EmptyState
        title="Sign-in is not available yet"
        body="Accounts are not switched on for this site. The calculators work without one."
        action={
          <Link className="font-bold underline underline-offset-4" href="/calculators">
            Go to the calculators
          </Link>
        }
      />
    );
  }
  if (await svc.currentUserId()) redirect(next);

  const email = one(sp.step) === 'code' ? await pendingEmail() : null;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Sign in</h1>
      {error ? <WarningBanner tone="bad" title={error} /> : null}
      {email ? (
        <Card className="flex flex-col gap-3">
          <p>
            We sent a 6-digit code to <strong>{email}</strong>. It works for one hour.
          </p>
          <form action={verifyCodeAction} className="flex flex-col gap-3">
            <input type="hidden" name="next" value={next} />
            <Input
              name="code"
              label="Code from the email"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 -]{6,9}"
              maxLength={9}
              required
              autoFocus
            />
            <SubmitButton fullWidth>Sign in</SubmitButton>
          </form>
          <form action={sendCodeAction} className="flex flex-col gap-1">
            <input type="hidden" name="next" value={next} />
            <input type="hidden" name="email" value={email} />
            <SubmitButton variant="ghost">Send a new code</SubmitButton>
          </form>
          <Link
            href={`/sign-in?${new URLSearchParams({ next }).toString()}`}
            className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
          >
            Use a different email
          </Link>
        </Card>
      ) : (
        <Card className="flex flex-col gap-3">
          <p>Enter your email. We will send you a code to sign in. No password needed.</p>
          <form action={sendCodeAction} className="flex flex-col gap-3">
            <input type="hidden" name="next" value={next} />
            <Input
              name="email"
              type="email"
              label="Email"
              autoComplete="email"
              inputMode="email"
              required
              autoFocus
            />
            <SubmitButton fullWidth>Send code</SubmitButton>
          </form>
          <p className="text-sm text-muted">
            By signing in you agree to how we handle your data in our{' '}
            <Link href="/privacy" className="underline underline-offset-4">
              privacy notice
            </Link>
            .
          </p>
        </Card>
      )}
    </div>
  );
}
