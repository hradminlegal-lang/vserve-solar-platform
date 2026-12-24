import { Card, Checkbox, EmptyState, ErrorState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { getBoardService } from '@/lib/board/service';
import { requireSignedIn } from '@/lib/companies/guard';
import { createRequestAction } from '@/lib/requests/actions';
import { isDemo, isSamplePerson } from '@/lib/demo';
import { getRequestService } from '@/lib/requests/service';
import { MISSING_TEXT } from '@/lib/requests/types';

export const metadata = { title: 'Proposal requests', robots: { index: false } };
export const dynamic = 'force-dynamic';

const STATUS = { open: 'Open', accepted: 'You chose a proposal', cancelled: 'Closed' } as const;
const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string }>;
}) {
  const { company: raw } = await searchParams;
  const slug = /^[a-z0-9-]{1,80}$/.test(raw ?? '') ? raw : undefined;
  const { account } = await requireSignedIn(`/me/requests${slug ? `?company=${slug}` : ''}`);
  const svc = getRequestService();
  if (!svc) return <ErrorState body="Proposal requests are not switched on yet." />;
  if (slug && isDemo(slug) && !isSamplePerson(account.id))
    return (
      <EmptyState
        title="This is a sample company"
        body="It shows how a profile looks, so it cannot send you an offer. Ask the checked companies near you instead."
        action={
          <Link
            href="/me/requests"
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            Ask checked companies
          </Link>
        }
      />
    );
  const [profile, list, found] = await Promise.all([
    svc.solarProfile(),
    svc.myRequests(),
    slug ? getBoardService()?.companies({ slug, kind: 'installer' }) : undefined,
  ]);
  const company = found?.[0];
  const open = list.some((r) => r.status === 'open');
  const link = 'inline-flex min-h-12 items-center font-bold underline underline-offset-4';
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">
        {company ? `Ask ${company.name} for an offer` : 'Get solar proposals'}
      </h1>
      <p className="text-muted">
        {company
          ? 'Your request goes only to them. They answer within 24 hours. You can add more companies later, up to 3. It is free.'
          : 'One request goes to up to 3 checked companies that serve your area. You compare their proposals side by side and choose one, or none. It is free.'}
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
        ) : open && !company ? (
          <p>You have an open request. Its proposals are below.</p>
        ) : open && company ? (
          <ActionForm
            action={createRequestAction}
            hidden={{ company: company.slug }}
            label={`Ask ${company.name}`}
          >
            <p>We add {company.name} to the request you already have.</p>
            <SubmitButton fullWidth>Ask {company.name}</SubmitButton>
          </ActionForm>
        ) : (
          <ActionForm
            action={createRequestAction}
            hidden={company ? { company: company.slug } : {}}
            label={company ? `Ask ${company.name}` : 'Ask for proposals'}
          >
            <TextArea
              name="notes"
              label="Anything companies should know? (optional)"
              maxLength={1000}
            />
            <p className="text-xs text-muted">
              Companies see your barangay, city, usage, roof and budget. Your name and mobile number
              go only to the companies that accept your request, so they can call you about it.
            </p>
            {company ? null : (
              <div className="rounded-2xl bg-good-soft p-4">
                <Checkbox name="board" label="Show it in the marketplace" />
                <p className="text-sm">
                  Everyone sees your city, your use and your budget. Never your name, phone or
                  address. More checked companies can then take a free place.
                </p>
              </div>
            )}
            <SubmitButton fullWidth>
              {company ? `Ask ${company.name}` : 'Ask for proposals'}
            </SubmitButton>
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
