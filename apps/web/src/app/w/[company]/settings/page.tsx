import { Card, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { DetailsForm } from '@/components/company/details-form';
import { LicenceForm } from '@/components/company/licence-form';
import { ActionForm } from '@/components/services/action-form';
import { companyReferralsAction } from '@/lib/referrals/actions';
import { getReferralService } from '@/lib/referrals/service';
import { SubmitButton } from '@/components/submit-button';
import { removeLicenceAction } from '@/lib/companies/actions';
import { requireCompany } from '@/lib/companies/guard';
import { can } from '@/lib/companies/rules';
import { DocumentUploadForm, LogoForm } from '@/components/verification/forms';
import { getVerificationService } from '@/lib/verification';
import { DOC_LABELS, LEVEL_DOCS } from '@/lib/verification/rules';

export const metadata = { title: 'Company settings', robots: { index: false } };

const LEVEL_TEXT = {
  unverified: 'Not verified yet',
  basic: 'Registered business',
  verified: 'Verified',
  pro: 'Pro',
} as const;

const STATUS_TEXT = {
  pending: 'Waiting for review',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
} as const;

function manila(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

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
  const verification = getVerificationService();
  const [licences, documents, notices, team] = await Promise.all([
    svc.licences(company.id),
    verification?.documents(company.id) ?? [],
    verification?.notices(company.id) ?? [],
    svc.team(company.id),
  ]);
  const referrals = getReferralService();
  const [referralsOn, rates] = await Promise.all([
    referrals?.companyEnabled(company.id) ?? false,
    referrals?.rates() ?? null,
  ]);
  const memberName = new Map(team.map((m) => [m.memberId, m.fullName || m.email || 'Team member']));
  const submitted = new Set(documents.filter((d) => d.status !== 'rejected').map((d) => d.docType));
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
    {
      done: LEVEL_DOCS.verified.every((t) => submitted.has(t)),
      label: `Documents uploaded: ${LEVEL_DOCS.verified.map((t) => DOC_LABELS[t]).join(', ')}`,
    },
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Company settings</h1>
      <nav aria-label="More settings">
        <Link
          href={`/w/${slug}/settings/profile`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Public profile and photos
        </Link>{' '}
        ·{' '}
        <Link
          href={`/w/${slug}/settings/templates`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Message templates
        </Link>{' '}
        ·{' '}
        <Link
          href={`/w/${slug}/settings/widget`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Website widget
        </Link>{' '}
        ·{' '}
        <Link
          href={`/w/${slug}/settings/ads`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Ad lead forms
        </Link>{' '}
        ·{' '}
        <Link
          href={`/w/${slug}/settings/parts`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Parts rules
        </Link>{' '}
        ·{' '}
        <Link
          href={`/w/${slug}/settings/quotes`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Quote settings
        </Link>{' '}
        ·{' '}
        <Link
          href={`/w/${slug}/settings/supplier`}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          Selling parts
        </Link>
      </nav>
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

      {notices.length > 0 ? (
        <Card className="flex flex-col gap-2">
          <h2 className="font-bold">Messages from VServe</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {notices.map((n) => (
              <li key={n.id}>
                <span className="text-muted">{manila(n.createdAt)}</span> · {n.message}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Verification documents</h2>
        {documents.length === 0 ? (
          <p className="text-sm text-muted">
            Nothing uploaded yet. Start with your ID and DTI or SEC registration for the Registered
            business level.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-col gap-1 py-2">
                <p className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold">{DOC_LABELS[d.docType]}</span>
                  <span className="text-sm font-bold" data-testid="doc-status">
                    {STATUS_TEXT[d.status]}
                  </span>
                </p>
                <p className="text-sm text-muted">
                  Uploaded {manila(d.createdAt)}
                  {d.expiresAt ? ` · valid until ${date(d.expiresAt)}` : ''}
                </p>
                {d.reason ? <p className="text-sm">Reason: {d.reason}</p> : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit ? <DocumentUploadForm companyId={company.id} slug={slug} /> : null}
      </Card>

      {canEdit ? (
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">Logo</h2>
          <LogoForm companyId={company.id} slug={slug} />
        </Card>
      ) : null}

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
                    {l.memberId && memberName.has(l.memberId)
                      ? ` · team member: ${memberName.get(l.memberId)}`
                      : ''}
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
        {canEdit ? (
          <LicenceForm
            companyId={company.id}
            slug={slug}
            members={team.map((m) => ({
              memberId: m.memberId,
              label: `${m.fullName || m.email || 'Team member'} (${m.role})`,
            }))}
          />
        ) : null}
      </Card>

      {rates ? (
        <Card as="section" aria-labelledby="ref-h" className="flex flex-col gap-2">
          <h2 id="ref-h" className="text-lg font-bold">
            Referral programme
          </h2>
          <p>
            {referralsOn ? 'You are in the programme.' : 'You are not in the programme.'} When a
            referred customer’s job is finished and fully paid through VServe, the referrer’s reward
            is taken from your last stage payment: {rates.tier1}% of the price without the battery,
            or {rates.tier2}% to {rates.tier3}% for people who refer often.
          </p>
          <p className="text-sm text-muted">
            It applies to proposals accepted after you join, and never to customers you already had.
            Leaving does not change jobs already accepted.
          </p>
          {canEdit ? (
            <ActionForm
              action={companyReferralsAction}
              hidden={{ companyId: company.id, slug, on: referralsOn ? 'no' : 'yes' }}
              label="Referral programme"
            >
              <SubmitButton variant="secondary">
                {referralsOn ? 'Leave the programme' : 'Join the programme'}
              </SubmitButton>
            </ActionForm>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
