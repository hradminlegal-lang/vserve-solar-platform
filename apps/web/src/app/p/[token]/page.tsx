import { Button, Input } from '@vserve/ui';
import { cookies } from 'next/headers';
import { ProposalView } from '@/components/quotes/proposal-view';
import { currentLenderOffers } from '@/lib/quotes/lenders';
import { submitPinAction } from '@/lib/quotes/pin';
import { pinCookie } from '@/lib/quotes/pin-cookie';
import { getProposalPublic } from '@/lib/quotes/service';

export const metadata = { title: 'Your solar proposal', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Screen C5: the customer's proposal (no sign-in; the link is the key, with an optional PIN). */
export default async function ProposalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const svc = getProposalPublic();
  const valid = /^[0-9a-f]{48}$/.test(token);
  const pin = valid ? ((await cookies()).get(pinCookie(token))?.value ?? null) : null;
  const p = valid && svc ? await svc.get(token, pin) : { state: 'not_found' as const };
  if (p.state === 'not_found')
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <h1 className="font-display text-2xl font-extrabold">This link does not work</h1>
        <p className="mt-2">Check the link, or ask the company to send it again.</p>
      </main>
    );
  if (p.state === 'pin_required')
    return (
      <main className="mx-auto flex max-w-sm flex-col gap-4 px-4 py-12">
        <h1 className="font-display text-2xl font-extrabold">Enter the PIN</h1>
        <p>The company gave you a PIN with this proposal.</p>
        <form action={submitPinAction} className="flex flex-col gap-3">
          <input type="hidden" name="token" value={token} />
          <Input
            name="pin"
            label="PIN"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            error={
              p.wrong ? 'That PIN is wrong, or there were too many tries. Wait an hour.' : undefined
            }
          />
          <Button type="submit">Open proposal</Button>
        </form>
      </main>
    );
  const offers = await currentLenderOffers();
  return (
    <main>
      <ProposalView
        token={token}
        snapshot={p.snapshot}
        status={p.status}
        expiresAt={p.expiresAt}
        accepted={p.accepted}
        offers={offers}
      />
    </main>
  );
}
