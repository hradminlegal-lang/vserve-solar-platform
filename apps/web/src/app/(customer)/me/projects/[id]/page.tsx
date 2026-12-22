import { Card, Chip } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PermitForm } from '@/components/delivery/forms';
import { FileList, PermitChip, PermitDates, TestRecord } from '@/components/delivery/views';
import { requireSignedIn } from '@/lib/companies/guard';
import { getDeliveryService } from '@/lib/delivery/service';
import { stageOf } from '@/lib/delivery/types';

export const metadata = { title: 'My project', robots: { index: false } };
export const dynamic = 'force-dynamic';

const link = 'inline-flex min-h-12 items-center underline underline-offset-4';

/** The customer's view of their installation, on the phone. */
export default async function MyProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const back = `/me/projects/${id}`;
  await requireSignedIn(back);
  const svc = getDeliveryService();
  const p = /^[0-9a-f-]{36}$/.test(id) ? await svc?.detail(id) : null;
  if (!svc || !p) notFound();
  const urls = await svc.fileUrls(p.files.map((f) => f.path));
  const doneCount = p.checklist.filter((c) => c.doneAt).length;
  const yours = p.permits.filter(
    (m) => m.owner === 'customer' && (m.status === 'not_started' || m.status === 'filed'),
  );
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link href="/me/projects" className={link}>
        ← My projects and payments
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">
          {p.name}, {p.kwp} kWp
        </h1>
        <Chip tone={p.commissionedAt ? 'good' : 'sun'}>{stageOf(p)}</Chip>
      </div>
      <p>Installed by {p.companyName}</p>
      {p.handedOverAt ? (
        <Link href={`${back}/handover`} className={`${link} font-bold`}>
          Open your handover pack
        </Link>
      ) : null}
      {p.handedOverAt ? (
        <Link href="/me/system" className={`${link} font-bold`}>
          Open your system record: warranties, papers and service
        </Link>
      ) : null}
      {yours.length ? (
        <p className="font-bold">
          {yours.length === 1 ? 'One step is' : `${yours.length} steps are`} waiting for you:{' '}
          {yours.map((m) => m.label).join('; ')}
        </p>
      ) : null}

      <Card as="section" aria-labelledby="p-h" className="flex flex-col gap-2">
        <h2 id="p-h" className="text-lg font-bold">
          Permits and net metering
        </h2>
        <ul className="flex flex-col">
          {p.permits.map((m) => (
            <li key={m.id} className="border-t border-line py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{m.label}</span>
                <PermitChip status={m.status} />
              </div>
              <p className="text-sm">{m.owner === 'customer' ? 'You do this' : p.companyName}</p>
              <PermitDates m={m} />
              {m.note ? <p className="text-sm">{m.note}</p> : null}
              <FileList files={p.files.filter((f) => f.permitId === m.id)} urls={urls} />
              {m.owner === 'customer' && p.side === 'customer' ? (
                <details>
                  <summary className="flex min-h-12 cursor-pointer items-center text-sm underline underline-offset-4">
                    Update: {m.label}
                  </summary>
                  <PermitForm permit={m} projectId={p.id} back={back} customer />
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section" aria-labelledby="c-h" className="flex flex-col gap-2">
        <h2 id="c-h" className="text-lg font-bold">
          Installation ({doneCount} of {p.checklist.length} done)
        </h2>
        <ul className="flex flex-col">
          {p.checklist.map((c) => (
            <li key={c.id} className="border-t border-line py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{c.label}</span>
                <Chip tone={c.doneAt ? 'good' : 'neutral'}>{c.doneAt ? 'Done' : 'To do'}</Chip>
              </div>
              <FileList files={p.files.filter((f) => f.checklistId === c.id)} urls={urls} />
            </li>
          ))}
        </ul>
      </Card>

      {p.commissioning ? (
        <Card as="section" aria-labelledby="t-h" className="flex flex-col gap-2">
          <h2 id="t-h" className="text-lg font-bold">
            Test results
          </h2>
          <TestRecord c={p.commissioning} />
        </Card>
      ) : null}
    </div>
  );
}
