import { Card, EmptyState } from '@vserve/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LevelBadge } from '@/components/verification/level-badge';
import { TYPE_LABELS } from '@/lib/companies/rules';
import { getVerificationService } from '@/lib/verification';

const LICENCE_TEXT: Record<string, string> = {
  'PRC REE': 'PRC Registered Electrical Engineer',
  'PRC RME': 'PRC Registered Master Electrician',
  TESDA: 'TESDA-certified installer',
};

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await getVerificationService()?.publicCompany((await params).slug);
  if (!c) return { title: 'Company not found' };
  return {
    title: c.name,
    description: `${c.name}: ${TYPE_LABELS[c.type].toLowerCase()} serving ${c.cities.slice(0, 3).join(', ') || 'the Philippines'}. Checked by VServe.`,
    alternates: { canonical: `/companies/${c.slug}` },
  };
}

export default async function CompanyPage({ params }: Props) {
  const c = await getVerificationService()?.publicCompany((await params).slug);
  if (!c) notFound();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div className="flex items-center gap-3">
        {c.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- small logo from storage; size fixed
          <img
            src={c.logoUrl}
            alt={`${c.name} logo`}
            width={64}
            height={64}
            loading="lazy"
            className="size-16 rounded-lg border border-line object-contain"
          />
        ) : null}
        <div>
          <h1 className="font-display text-2xl font-extrabold">{c.name}</h1>
          <p className="text-sm text-muted">
            {TYPE_LABELS[c.type]}
            {c.name !== c.legalName ? ` · ${c.legalName}` : ''}
          </p>
        </div>
      </div>
      <LevelBadge level={c.level} />

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">Where they work</h2>
        <p>{c.cities.length ? c.cities.join(', ') : 'Not listed yet.'}</p>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">Licensed people on the team</h2>
        {c.licences.length === 0 ? (
          <p className="text-sm text-muted">None listed yet.</p>
        ) : (
          <ul className="list-disc pl-5">
            {c.licences.map((l) => (
              <li key={l.licenceType}>
                {LICENCE_TEXT[l.licenceType] ?? l.licenceType}
                {l.people > 1 ? ` × ${l.people}` : ''}
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted">
          VServe checked the licence numbers. Names are not shown here.
        </p>
      </Card>

      <section aria-labelledby="work-h" className="flex flex-col gap-2">
        <h2 id="work-h" className="font-bold">
          Completed work
        </h2>
        <EmptyState
          title="Portfolio coming soon"
          body="Photos of completed jobs and reviews from customers appear here from phase 3."
        />
      </section>

      <Link
        href="/calculators/quote-checker"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        Got a quote from this company? Check it with the quote checker.
      </Link>
    </div>
  );
}
