import { Card, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { DetailsForm } from '@/components/company/details-form';
import { LicenceForm } from '@/components/company/licence-form';
import { SubmitButton } from '@/components/submit-button';
import { removeLicenceAction } from '@/lib/companies/actions';
import { requireCompany } from '@/lib/companies/guard';
import { can } from '@/lib/companies/rules';

export const metadata = { title: 'Company settings', robots: { index: false } };

const LEVEL_TEXT = {
  unverified: 'Not verified yet',
  basic: 'Registered business',
  verified: 'Verified',
  pro: 'Pro',
} as const;

function date(iso: string) {
  return new Date(`${iso}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    dateStyle: 'medium',
    timeZone: 'Asia/Manila',
  });
}

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { company: slug } = await params;
  const sp = await searchParams;
  const { svc, company } = await requireCompany(slug, `/w/${slug}/settings`);
  const licences = await svc.licences(company.id);
  const canEdit = can(company.myRole, 'manage_company');
  const steps = [
    { done: true, label: 'Company created' },
    {
      done: Boolean(company.dtiSecNo) && company.cities.length > 0,
      label: 'DTI or SEC number and service area added',
    },
    {
      done: licences.length > 0,
      label: 'At least one licensed engineer or master electrician added',
    },
    { done: false, label: 'Documents uploaded for review (coming next)' },
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Company settings</h1>
      {sp.welcome ? (
        <WarningBanner tone="good" title="Your company is created. You are the owner.">
          Add your details and licensed people below. Then{' '}
          <Link className="underline underline-offset-4" href={`/w/${slug}/team`}>
            invite your team
          </Link>
          .
        </WarningBanner>
      ) : null}
      {!canEdit ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change these details.
        </WarningBanner>
      ) : null}

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">
          Verification: <span data-testid="level">{LEVEL_TEXT[company.verificationLevel]}</span>
        </h2>
        <ol className="flex flex-col gap-1 text-sm">
          {steps.map((s) => (
            <li key={s.label} className="flex items-start gap-2">
              <span aria-hidden className="font-bold">
                {s.done ? '✓' : '○'}
              </span>
              <span>
                <span className="sr-only">{s.done ? 'Done: ' : 'To do: '}</span>
                {s.label}
              </span>
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted">
          VServe staff review your documents and set your level. You cannot change it yourself.
        </p>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Details</h2>
        <DetailsForm company={company} canEdit={canEdit} />
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Licensed engineers and electricians</h2>
        {licences.length === 0 ? (
          <p className="text-sm text-muted">None added yet. Verification needs at least one.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {licences.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-bold">{l.fullName}</p>
                  <p className="text-sm text-muted">
                    {l.licenceType} · No. {l.licenceNo}
                    {l.expiry ? ` · valid until ${date(l.expiry)}` : ''}
                  </p>
                </div>
                {canEdit ? (
                  <form action={removeLicenceAction}>
                    <input type="hidden" name="companyId" value={company.id} />
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="licenceId" value={l.id} />
                    <SubmitButton variant="ghost" aria-label={`Remove ${l.fullName}`}>
                      Remove
                    </SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit ? <LicenceForm companyId={company.id} slug={slug} /> : null}
      </Card>
    </div>
  );
}
