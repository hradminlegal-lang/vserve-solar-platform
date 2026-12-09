import { Card, KeyValue } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LevelForm, ReviewForm } from '@/components/verification/forms';
import { TYPE_LABELS } from '@/lib/companies/rules';
import { getVerificationService } from '@/lib/verification';
import { DOC_LABELS, LEVEL_LABELS } from '@/lib/verification/rules';

export const metadata = { title: 'Review company' };

function manila(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default async function ReviewPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  const data = await getVerificationService()?.forReview(companyId);
  if (!data) notFound();
  const { company: c, licences, documents, documentLevel } = data;

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/admin/verifications"
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        Back to the queue
      </Link>
      <h1 className="font-display text-2xl font-extrabold">{c.tradeName ?? c.legalName}</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-2">
          <h2 className="font-bold">What the company entered</h2>
          <KeyValue
            items={[
              { label: 'Registered name', value: c.legalName },
              { label: 'Type', value: TYPE_LABELS[c.type] },
              { label: 'DTI or SEC number', value: c.dtiSecNo ?? 'Not entered' },
              { label: 'Service area', value: c.cities.join(', ') || 'Not entered' },
              { label: 'VAT-registered', value: c.vatRegistered ? 'Yes' : 'No' },
              { label: 'Current level', value: LEVEL_LABELS[c.verificationLevel] },
              { label: 'Documents support', value: LEVEL_LABELS[documentLevel] },
            ]}
          />
          <h3 className="mt-2 font-bold">Licensed people</h3>
          {licences.length === 0 ? (
            <p className="text-sm text-muted">None entered.</p>
          ) : (
            <ul className="text-sm">
              {licences.map((l) => (
                <li key={l.id}>
                  {l.fullName} · {l.licenceType} No. {l.licenceNo}
                  {l.expiry ? ` · valid until ${l.expiry}` : ''}
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted">
            Check the licence number on the PRC online verification before approving.
          </p>
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">Set the level</h2>
          <p className="text-sm text-muted">
            Verified also needs 3 completed jobs with photos; Pro needs 20 platform jobs, a rating
            of 4.5 or more and replies within 24 hours (docs/trust.md). Check these before you raise
            the level.
          </p>
          <LevelForm companyId={c.id} current={c.verificationLevel} supported={documentLevel} />
        </Card>
      </div>

      <h2 className="font-display text-xl font-bold">Documents</h2>
      <ul className="flex flex-col gap-3">
        {documents.map((d) => (
          <li key={d.id}>
            <Card className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold">{DOC_LABELS[d.docType]}</h3>
                <span className="text-sm font-bold">{d.status}</span>
              </div>
              <p className="text-sm text-muted">
                Uploaded {manila(d.createdAt)}
                {d.expiresAt ? ` · valid until ${d.expiresAt}` : ''}
                {d.reason ? ` · reason: ${d.reason}` : ''}
              </p>
              {d.url ? (
                <a
                  href={d.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  Open {DOC_LABELS[d.docType]}
                </a>
              ) : null}
              {d.status === 'pending' ? (
                <ReviewForm docId={d.id} companyId={c.id} label={DOC_LABELS[d.docType]} />
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
