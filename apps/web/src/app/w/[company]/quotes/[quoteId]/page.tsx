import { Card } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { QuoteEditor } from '@/components/quotes/quote-editor';
import { requireCompany } from '@/lib/companies/guard';
import { getLeadService } from '@/lib/crm';
import { attachContractAction } from '@/lib/quotes/actions';
import { getQuoteService } from '@/lib/quotes/service';

export const metadata = { title: 'Quote', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Screen W3: quote maker. */
export default async function QuotePage({
  params,
}: {
  params: Promise<{ company: string; quoteId: string }>;
}) {
  const { company: slug, quoteId } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/quotes/${quoteId}`);
  const svc = getQuoteService()!;
  const quote = /^[0-9a-f-]{36}$/i.test(quoteId) ? await svc.get(quoteId) : null;
  if (!quote || quote.companyId !== company.id) notFound();
  const leads = getLeadService()!;
  const [lead, signed, siblings, files, settings] = await Promise.all([
    leads.lead(quote.leadId),
    svc.signedVersions(quote.leadId),
    svc.forLead(quote.leadId),
    leads.files(quote.leadId),
    svc.settings(company.id),
  ]);
  const editor = ['owner', 'admin', 'sales'].includes(company.myRole);
  const isLatest = !siblings.some((x) => x.version > quote.version);
  const contract = quote.proposal?.contract ?? null;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <Link
        href={`/w/${slug}/leads/${quote.leadId}`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Back to the lead
      </Link>
      <QuoteEditor
        slug={slug}
        initial={quote}
        leadName={lead?.fullName ?? 'Lead'}
        signed={signed}
        isLatest={isLatest}
        canEdit={editor}
      />
      {contract ? (
        <Card as="section" aria-labelledby="contract" className="flex flex-col gap-2">
          <h2 id="contract" className="font-bold">
            Contract
          </h2>
          <p className="text-sm">
            {contract.status === 'signed'
              ? 'Signed copy attached.'
              : 'Waiting for the signed copy. Until e-signature is chosen, print the contract, have it signed, upload it to the lead’s files and attach it here.'}
          </p>
          <details className="text-sm">
            <summary className="min-h-12 cursor-pointer py-3">Contract terms</summary>
            <p className="whitespace-pre-wrap">
              {settings.contractTerms ?? 'No contract terms yet. Add them in Quote settings.'}
            </p>
          </details>
          {editor && contract.status !== 'signed' ? (
            files.filter((f) => f.kind === 'document').length ? (
              <form action={attachContractAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="quoteId" value={quote.id} />
                <input type="hidden" name="contractId" value={contract.id} />
                <label className="flex flex-col gap-1 text-sm">
                  Signed contract file
                  <select
                    name="fileId"
                    className="min-h-12 rounded-lg border border-line bg-bg px-3 text-base"
                  >
                    {files
                      .filter((f) => f.kind === 'document')
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
                >
                  Attach signed contract
                </button>
              </form>
            ) : (
              <p className="text-sm text-muted">
                Upload the signed contract to the lead as a document first.
              </p>
            )
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
