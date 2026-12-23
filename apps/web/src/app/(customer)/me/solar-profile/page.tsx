import { Card, ErrorState, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { SolarProfileForm } from '@/components/requests/solar-profile-form';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireSignedIn } from '@/lib/companies/guard';
import { devRoofCheckAction } from '@/lib/requests/actions';
import { getRequestService } from '@/lib/requests/service';
import { MISSING_TEXT } from '@/lib/requests/types';

export const metadata = { title: 'Solar profile', robots: { index: false } };

export default async function SolarProfilePage() {
  await requireSignedIn('/me/solar-profile');
  const svc = getRequestService();
  if (!svc) return <ErrorState body="Proposal requests are not switched on yet." />;
  const p = await svc.solarProfile();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/me/requests"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Proposal requests
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Your solar profile</h1>
      <p className="text-muted">
        Companies quote from this. They see your barangay, city, usage and roof, never your name or
        contact details, until you get proposals from them.
      </p>
      {p?.missing.length ? (
        <WarningBanner title="Still needed before you can ask for proposals">
          {p.missing.map((m) => MISSING_TEXT[m] ?? m).join(', ')}.
        </WarningBanner>
      ) : p ? (
        <WarningBanner tone="good" title="Your profile is complete." />
      ) : null}

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">Roof check</h2>
        {p?.roofCheck ? (
          <KeyValue
            items={[
              { label: 'Fits about', value: `${p.roofCheck.maxPanels ?? '—'} panels` },
              {
                label: 'System size',
                value: p.roofCheck.estKwp ? `${p.roofCheck.estKwp} kWp` : '—',
              },
              {
                label: 'Yearly energy',
                value: p.roofCheck.estAnnualKwh
                  ? `${Math.round(p.roofCheck.estAnnualKwh).toLocaleString('en-PH')} kWh`
                  : '—',
              },
            ]}
          />
        ) : (
          <p className="text-sm">Companies need this before they can quote your roof.</p>
        )}
        {p?.roofCheck?.source === 'manual' ? (
          <p className="text-sm text-muted">Manual estimate from the size you typed.</p>
        ) : p?.roofCheck ? (
          <p className="text-sm text-muted">
            Source: Includes solar data from Google. We may keep it for 30 days, then you check
            again.
          </p>
        ) : null}
        <Link
          href="/roof-check"
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          {p?.roofCheck ? 'Check my roof again' : 'Check my roof'}
        </Link>
        {svc.devRoofCheck && p && !p.roofCheck ? (
          <ActionForm action={devRoofCheckAction}>
            <SubmitButton variant="secondary">Add a test roof check</SubmitButton>
          </ActionForm>
        ) : null}
      </Card>

      <Card>
        <SolarProfileForm profile={p} />
      </Card>
    </div>
  );
}
