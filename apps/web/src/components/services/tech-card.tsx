import { Card, Chip, formatCentavos } from '@vserve/ui';
import type { ReactNode } from 'react';
import { SERVICE_LABEL, type TechProfile } from '@/lib/services/types';

const LICENCE: Record<string, string> = {
  'PRC REE': 'PRC Registered Electrical Engineer',
  'PRC RME': 'PRC Registered Master Electrician',
  TESDA: 'TESDA certified (PV installation)',
};

/** Facts only: VServe checked the licence, the platform counted the jobs, the rest is the technician's own words. */
export function TechFacts({ t }: { t: TechProfile }) {
  return (
    <>
      <p className="text-sm text-muted">
        {t.kind === 'company' ? 'Company' : 'Individual'}
        {t.city ? ` · ${t.city}` : ''}
        {t.distanceKm !== null ? ` · about ${t.distanceKm} km away` : ''}
      </p>
      <p className="text-sm">
        <strong>Checked by VServe:</strong>{' '}
        {t.licenceType ? LICENCE[t.licenceType] : 'ID and licence'}
      </p>
      <p className="text-sm font-bold">
        {t.ratingAvg !== null && t.ratingCount
          ? `★ ${t.ratingAvg.toFixed(1)} out of 5 from ${t.ratingCount} ${t.ratingCount === 1 ? 'review' : 'reviews'}`
          : 'No reviews yet'}
      </p>
      <p className="text-sm">
        {t.jobsDone === 0
          ? 'New here: no finished jobs yet'
          : `${t.jobsDone} finished ${t.jobsDone === 1 ? 'job' : 'jobs'} here`}
        {t.dayRateCentavos ? ` · from ${formatCentavos(t.dayRateCentavos)} a day` : ''}
      </p>
      <ul className="flex flex-wrap gap-1" aria-label="Work they do">
        {t.work.map((w) => (
          <li key={w}>
            <Chip>{SERVICE_LABEL[w]}</Chip>
          </li>
        ))}
      </ul>
    </>
  );
}

export function TechCard({
  t,
  title,
  action,
}: {
  t: TechProfile;
  title: ReactNode;
  action: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-bold">{title}</h2>
      <TechFacts t={t} />
      {t.bio ? <p className="line-clamp-2 text-sm">{t.bio}</p> : null}
      {action}
    </Card>
  );
}
