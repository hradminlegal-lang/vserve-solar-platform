import { Card, Checkbox, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SubmitButton } from '@/components/submit-button';
import { getAccountService } from '@/lib/auth';
import { consentAction } from '@/lib/auth/actions';
import { safeNext } from '@/lib/auth/validation';

export const metadata = { title: 'Your data', robots: { index: false } };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ConsentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const next = safeNext(one(sp.next));
  const svc = getAccountService();
  const account = await svc?.getAccount();
  if (!account) redirect(`/sign-in?${new URLSearchParams({ next }).toString()}`);
  if (account.privacyConsentAt) redirect(next);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Before you continue</h1>
      {one(sp.error) === 'agree' ? (
        <WarningBanner tone="bad" title="Tick the box to continue." />
      ) : null}
      <Card className="flex flex-col gap-3">
        <p>We keep the details you give us so we can:</p>
        <ul className="list-disc pl-5 text-sm">
          <li>save your calculations and energy profile;</li>
          <li>share your profile with a solar company, only when you choose to;</li>
          <li>contact you about your requests.</li>
        </ul>
        <p className="text-sm">
          You can see, correct or delete your data at any time. Read the full{' '}
          <Link href="/privacy" className="underline underline-offset-4">
            privacy notice
          </Link>
          .
        </p>
        <form action={consentAction} className="flex flex-col gap-3">
          <input type="hidden" name="next" value={next} />
          <Checkbox
            name="agree"
            label="I agree to VServe Solar processing my data as described, under the Data Privacy Act of 2012."
          />
          <SubmitButton fullWidth>Continue</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
