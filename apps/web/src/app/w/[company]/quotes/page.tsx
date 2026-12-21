import { EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { dateManila, peso, STATUS_LABEL } from '@/lib/quotes/format';
import { getQuoteService } from '@/lib/quotes/service';

export const metadata = { title: 'Quotes', robots: { index: false } };

export default async function QuotesPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to send quotes." />;
  const { company } = await requireCompany(slug, `/w/${slug}/quotes`);
  const quotes = await getQuoteService()!.forCompany(company.id);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Quotes</h1>
      <p className="text-muted">
        Start a quote from a lead with a signed-off design. Costs are on the{' '}
        <Link href={`/w/${slug}/settings/quotes`} className="underline underline-offset-4">
          quote settings
        </Link>{' '}
        page and fill in as you quote.
      </p>
      {quotes.length === 0 ? (
        <EmptyState title="No quotes yet" body="Open a lead and choose “New quote”." />
      ) : (
        <ul className="flex flex-col gap-2">
          {quotes.map((q) => (
            <li key={q.id} className="rounded-[10px] border border-line p-3">
              <Link
                href={`/w/${slug}/quotes/${q.id}`}
                className="font-bold underline underline-offset-4"
              >
                {q.leadName}, version {q.version}
              </Link>
              <p className="text-sm text-muted">
                {STATUS_LABEL[q.status]} · {q.options} option{q.options === 1 ? '' : 's'}
                {q.options ? ` · from ${peso(q.totalCentavos)}` : ''} · valid until{' '}
                {dateManila(q.validUntil)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
