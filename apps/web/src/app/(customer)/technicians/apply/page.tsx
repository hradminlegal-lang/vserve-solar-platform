import { Card, ErrorState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { ListingForm } from '@/components/services/listing-form';
import { TechnicianForm } from '@/components/services/technician-form';
import { requireSignedIn } from '@/lib/companies/guard';
import { getMarketService } from '@/lib/services/service';

export const metadata = { title: 'Apply as a technician', robots: { index: false } };

const STATUS: Record<string, { tone: 'warn' | 'bad' | 'good'; title: string }> = {
  not_submitted: {
    tone: 'warn',
    title: 'Not sent yet. Fill in everything, then press “Send for review”.',
  },
  pending_review: { tone: 'warn', title: 'Waiting for VServe to check your papers.' },
  approved: { tone: 'good', title: 'Approved. You can take jobs.' },
  rejected: { tone: 'bad', title: 'Not approved.' },
  suspended: { tone: 'bad', title: 'Suspended. Contact VServe.' },
};

export default async function ApplyPage() {
  const { account, companies } = await requireSignedIn('/technicians/apply');
  const svc = getMarketService();
  if (!svc) return <ErrorState body="Technician sign-up is not switched on yet." />;
  const t = await svc.myTechnician();
  const owned = (await companies.myCompanies()).filter(
    (c) => c.role === 'owner' || c.role === 'admin',
  );
  const st = t ? STATUS[t.status]! : null;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Take solar cleaning jobs</h1>
      <p className="text-sm text-muted">
        Apply on your own or for your company. VServe checks your ID and licence before you can
        accept jobs. You are paid after the customer approves the work.
      </p>
      {st ? (
        <WarningBanner tone={st.tone} title={st.title}>
          {t?.statusReason ? `Reason: ${t.statusReason}` : null}
        </WarningBanner>
      ) : null}
      {t?.status === 'approved' ? (
        <Link
          href="/technicians/jobs"
          className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
        >
          See open jobs
        </Link>
      ) : null}
      {t?.status === 'approved' &&
      (t.kind === 'individual' || owned.some((c) => c.id === t.companyId)) ? (
        <Card className="flex flex-col gap-2">
          <h2 className="font-bold">Your public profile</h2>
          <ListingForm listing={t.listing} />
        </Card>
      ) : null}

      <Card>
        <TechnicianForm
          companies={owned.map((c) => ({ id: c.id, name: c.name }))}
          defaults={{
            kind: t?.kind ?? 'individual',
            companyId: t?.companyId ?? '',
            name: t?.displayName ?? account.fullName ?? '',
            phone: t?.phone
              ? `0${t.phone.slice(3)}`
              : account.phone
                ? `0${account.phone.slice(3)}`
                : '',
            licenceType: t?.licenceType ?? 'TESDA',
            licenceNo: t?.licenceNo ?? '',
            licenceExpiry: t?.licenceExpiry ?? '',
            city: t?.baseCity ?? '',
            lat: t?.lat?.toString() ?? '',
            lng: t?.lng?.toString() ?? '',
            hasId: Boolean(t?.idDocumentPath),
            hasLicence: Boolean(t?.licenceDocumentPath),
          }}
        />
      </Card>
    </div>
  );
}
