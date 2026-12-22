import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { DemoBanner, DemoChip } from '@/components/demo-banner';
import { LevelBadge } from '@/components/verification/level-badge';
import { isDemo } from '@/lib/demo';
import { getVerificationService } from '@/lib/verification';

/** The list changes whenever VServe approves a company. */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Solar companies',
  description:
    'Solar installers in the Philippines checked by VServe: registered businesses, licensed engineers, verified work.',
  alternates: { canonical: '/companies' },
};

export default async function CompaniesPage() {
  const list = (await getVerificationService()?.publicCompanies()) ?? [];
  const hasDemo = list.some((c) => isDemo(c.slug));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Solar companies</h1>
      <p className="text-muted">
        Every company here{hasDemo ? ', except the demo ones,' : ''} showed VServe its documents.{' '}
        <Link href="/trust/levels" className="underline underline-offset-4">
          What the levels mean
        </Link>
        .
      </p>
      {hasDemo ? <DemoBanner what="Companies" /> : null}
      {list.length === 0 ? (
        <EmptyState
          title="No companies listed yet"
          body="Companies appear here once VServe has checked their documents."
        />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.map((c) => (
            <li key={c.slug}>
              <Card className="flex h-full flex-col gap-1">
                <Link
                  href={`/companies/${c.slug}`}
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  {c.name}
                </Link>
                {isDemo(c.slug) ? <DemoChip /> : <LevelBadge level={c.level} />}
                <p className="text-sm text-muted">
                  {c.cities.slice(0, 5).join(', ') || 'Service area not listed'}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
