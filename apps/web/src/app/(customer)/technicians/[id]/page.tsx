import { Card } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TechFacts } from '@/components/services/tech-card';
import { TechReviews } from '@/components/services/tech-reviews';
import { getAccountService } from '@/lib/auth';
import { getCompanyService } from '@/lib/companies';
import { getMarketService } from '@/lib/services/service';
import { HOME_SERVICES, SERVICES, type Service } from '@/lib/services/types';

// People, not companies: kept out of search engines.
export const metadata = { title: 'Technician', robots: { index: false } };
export const dynamic = 'force-dynamic';

const button =
  'inline-flex min-h-12 items-center justify-center rounded-[10px] px-4 text-center font-bold';

export default async function TechnicianPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ service?: string; company?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const svc = getMarketService();
  const t = (await svc?.directory({ id }))?.[0];
  if (!svc || !t) notFound();
  const reviews = await svc.publicReviews(id);
  const signedIn = await getAccountService()?.currentUserId();
  const companies = signedIn
    ? ((await getCompanyService()?.myCompanies()) ?? []).filter(
        (c) => (c.role === 'owner' || c.role === 'admin') && c.slug !== t.companySlug,
      )
    : [];
  const service = (SERVICES as readonly string[]).includes(sp.service ?? '')
    ? (sp.service as Service)
    : undefined;
  const book = (more: Record<string, string>) =>
    `/services/book?${new URLSearchParams({ technician: id, service: service ?? t.work[0]!, ...more })}`;
  const home = t.work.some((w) => HOME_SERVICES.includes(w));
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href="/technicians"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        All technicians
      </Link>
      <Card className="flex flex-col gap-3">
        <h1 className="font-display text-2xl font-extrabold">{t.name}</h1>
        <TechFacts t={t} />
        {t.bio ? <p className="whitespace-pre-line">{t.bio}</p> : null}
        {t.companySlug ? (
          <Link
            href={`/companies/${t.companySlug}`}
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            See the company
          </Link>
        ) : null}
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-bold">Ask {t.name}</h2>
        <p className="text-sm text-muted">
          They answer within 24 hours. Cleaning has fixed prices; for other work they give you a
          price. You pay only after they say yes.
        </p>
        {home && !sp.company ? (
          <Link href={book({})} className={`${button} bg-sun text-sun-ink`}>
            Ask for my home
          </Link>
        ) : null}
        {companies.map((c) => (
          <Link
            key={c.id}
            href={book({ company: c.slug })}
            className={`${button} ${sp.company === c.slug ? 'bg-sun text-sun-ink' : 'border border-sun'}`}
          >
            Hire for {c.name}
          </Link>
        ))}
        {!home && !companies.length ? (
          <p className="text-sm">
            {t.name} works for solar companies. Sign in as a company owner or admin to hire them.
          </p>
        ) : null}
      </Card>
      <TechReviews name={t.name} reviews={reviews} />
    </div>
  );
}
