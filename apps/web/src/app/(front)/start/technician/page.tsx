import { redirect } from 'next/navigation';
import { TechnicianStart } from '@/components/start/technician-start';
import { getAccountService } from '@/lib/auth';
import { getCompanyService } from '@/lib/companies';
import { getMarketService } from '@/lib/services/service';
import { visitor } from '@/lib/start/visitor';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Take solar jobs',
  description: 'Apply as a solar technician in 4 short steps. See your pay before you accept.',
  alternates: { canonical: '/start/technician' },
};

const local = (e164: string | null | undefined) => (e164 ? `0${e164.slice(3)}` : '');

export default async function TechnicianStartPage() {
  const who = await visitor();
  const market = getMarketService();
  const [tiers, account, t, companies] = await Promise.all([
    market?.priceTable() ?? [],
    who.signedIn ? getAccountService()!.getAccount() : null,
    who.signedIn ? (market?.myTechnician() ?? null) : null,
    who.signedIn ? (getCompanyService()?.myCompanies() ?? []) : [],
  ]);
  if (t?.status === 'approved') redirect('/technicians/jobs');
  // A rejected or suspended application needs the reason, which the profile page shows.
  if (t?.status === 'rejected' || t?.status === 'suspended') redirect('/technicians/apply');
  const owned = companies.filter((c) => c.role === 'owner' || c.role === 'admin');
  return (
    <TechnicianStart
      visitor={who}
      companies={owned.map((c) => ({ id: c.id, name: c.name }))}
      tiers={tiers.map((x) => ({ maxKwp: x.maxKwp, techCentavos: x.techCentavos }))}
      hasId={Boolean(t?.idDocumentPath)}
      hasLicence={Boolean(t?.licenceDocumentPath)}
      sent={t?.status === 'pending_review'}
      initial={{
        kind: t?.kind ?? 'individual',
        companyId: t?.companyId ?? '',
        name: t?.displayName ?? account?.fullName ?? '',
        phone: local(t?.phone ?? account?.phone),
        licenceType: t?.licenceType ?? 'TESDA',
        licenceNo: t?.licenceNo ?? '',
        licenceExpiry: t?.licenceExpiry ?? '',
        city: t?.baseCity ?? '',
        lat: t?.lat?.toString() ?? '',
        lng: t?.lng?.toString() ?? '',
      }}
    />
  );
}
