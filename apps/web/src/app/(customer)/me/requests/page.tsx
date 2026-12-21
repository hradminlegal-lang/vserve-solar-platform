import { Card, EmptyState, ErrorState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { createRequestAction } from '@/lib/requests/actions';
import { getRequestService } from '@/lib/requests/service';
import { MISSING_TEXT } from '@/lib/requests/types';

export const metadata = { title: 'Proposal requests', robots: { index: false } };
export const dynamic = 'force-dynamic';

const STATUS = { open: 'Open', accepted: 'You chose a proposal', cancelled: 'Closed' } as const;
const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });

export default async function RequestsPage() {
  await requireSignedIn('/me/requests');
  const svc = getRequestService();
  if (!svc) return <ErrorState body="Proposal requests are not switched on yet." />;
  const [profile, list] = await Promise.all([svc.solarProfile(), svc.myRequests()]);
  const open = list.some((r) => r.status === 'open');
  const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Get solar proposals</h1>
      <p className="text-muted">
        One request goes to up to 3 checked companies that serve your area. You compare their
        proposals side by side and choose one, or none. It is free.
      </p>
      <Card className="flex flex-col gap-3">
        {!profile || profile.missing.length ? (
          <>
            <WarningBanner title="First, complete your solar profile">
              {profile
                ? `Still needed: ${profile.missing.map((m) => MISSING_TEXT[m] ?? m).join(', ')}.`
                : 'Your address, roof and usage.'}
            </WarningBanner>
            <Link href="/me/solar-profile" className={link}>
              {profile ? 'Finish your profile' : 'Start your profile'}
            </Link>
          </>
        ) : open ? (
          <p>You have an open request. Its proposals are below.</p>
        ) : (
          <ActionForm action={createRequestAction} label="Ask for proposals">
            <TextArea
              name="notes"
              label="Anything companies should know? (optional)"
              maxLength={1000}
            />
            <p className="text-xs text-muted">
              Companies see your barangay, city, usage, roof and budget. Your name and mobile number
              go only to the companies that accept your request, so they can call you about it.
            </p>
            <SubmitButton fullWidth>Ask for proposals</SubmitButton>
          </ActionForm>
        )}
        {profile && !profile.missing.length ? (
          <Link
            href="/me/solar-profile"
            className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
          >
            Edit your solar profile
          </Link>
        ) : null}
      </Card>
      {list.length === 0 ? (
        <EmptyState
          title="No requests yet"
          body="Your requests and their proposals will show here."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-col gap-1">
                <Link href={`/me/requests/${r.id}`} className={link}>
                  Request of {when(r.createdAt)} · {r.city}
                </Link>
                <p className="text-sm text-muted">
                  {STATUS[r.status]} · {r.accepted} of {r.invites} companies are preparing proposals
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
