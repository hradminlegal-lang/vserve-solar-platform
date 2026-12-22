import { formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { AssetsForm, DocumentForm, ProductionForm, ShareForm } from '@/components/systems/forms';
import {
  AssetList,
  DocList,
  linkClass,
  More,
  ProductionTable,
  Section,
  SystemHeader,
  TicketList,
  WarrantyList,
} from '@/components/systems/views';
import { requireSignedIn } from '@/lib/companies/guard';
import { day } from '@/lib/delivery/types';
import { confirmAction, stopTechnicianAction, unshareAction } from '@/lib/systems/actions';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';
import { warrantyLines } from '@/lib/systems/warranty';
import { getVerificationService } from '@/lib/verification';

export const metadata = { title: 'My solar system', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function MySystemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const back = `/me/system/${id}`;
  await requireSignedIn(back);
  const svc = getSystemService();
  const s = isId(id) ? await svc?.detail(id) : null;
  if (!svc || !s || s.side !== 'owner') notFound();
  const [urls, companies] = await Promise.all([
    svc.urls(s.documents),
    getVerificationService()?.publicCompanies() ?? [],
  ]);
  const today = manilaToday();
  const watching = s.tickets.filter(
    (t) => t.shareWithTechnician && t.routedTo === 'technicians' && t.status !== 'closed',
  );
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link href="/me/system" className={linkClass}>
        ← My systems
      </Link>
      <SystemHeader s={s} />
      {s.confirmedAt ? null : (
        <WarningBanner tone="warn" title="Please check your record">
          <p>
            Compare the equipment and serial numbers below with the labels you can safely see. If
            something is wrong, tell your installer before you confirm.
          </p>
          <ActionForm action={confirmAction} hidden={{ id, back }} label="Confirm the record">
            <SubmitButton>It is correct</SubmitButton>
          </ActionForm>
        </WarningBanner>
      )}

      <Section id="s-h" title="Service">
        <TicketList tickets={s.tickets} />
        <Link
          href={`${back}/service`}
          className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
        >
          Report a problem or book service
        </Link>
      </Section>

      <Section id="e-h" title={`Equipment (${s.assets.filter((a) => !a.replacedAt).length})`}>
        <AssetList s={s} back={back} />
        <More label="Add equipment">
          <AssetsForm id={id} back={back} today={today} />
        </More>
      </Section>

      <Section id="w-h" title="Warranties">
        <p className="text-sm">
          {s.startedOn
            ? `Counted from ${day(s.startedOn)}, the day the system started.`
            : 'Counted from the date bought, because the start date is not on file.'}
        </p>
        <WarrantyList
          lines={warrantyLines(s, today)}
          performance={s.warranties.panel_performance}
        />
      </Section>

      <Section id="d-h" title={`Documents (${s.documents.length})`}>
        <DocList docs={s.documents} urls={urls} />
        {s.payments.length ? (
          <>
            <h3 className="font-bold">Payments through VServe</h3>
            <ul className="text-sm">
              {s.payments.map((p) => (
                <li key={p.label + p.paidAt}>
                  {p.label}: {formatCentavos(p.amountCentavos, true)}, {day(p.paidAt)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <More label="Add a document">
          <DocumentForm id={id} back={back} />
        </More>
      </Section>

      <Section id="p-h" title="Energy made">
        <ProductionTable s={s} />
        <More label="Add a month">
          <ProductionForm id={id} back={back} month={today.slice(0, 7)} />
        </More>
      </Section>

      <Section id="a-h" title="Who can see this record">
        {s.shares.length || watching.length ? (
          <ul className="flex flex-col">
            {s.shares.map((x) => (
              <li key={x.companyId} className="border-t border-line py-2">
                <p>
                  <strong>{x.name}</strong>
                  {x.installer ? ' (your installer)' : ''}:{' '}
                  {x.expiresAt ? `until ${day(x.expiresAt)}` : 'until you remove it'}
                </p>
                <ActionForm
                  action={unshareAction}
                  hidden={{ id, companyId: x.companyId, back }}
                  label={`Remove ${x.name}`}
                >
                  <SubmitButton variant="secondary">Remove access of {x.name}</SubmitButton>
                </ActionForm>
              </li>
            ))}
            {watching.map((t) => (
              <li key={t.id} className="border-t border-line py-2">
                <p>
                  The technician on your request of {day(t.createdAt)}: until the job is finished
                </p>
                <ActionForm
                  action={stopTechnicianAction}
                  hidden={{ id: t.id, back }}
                  label="Remove the technician"
                >
                  <SubmitButton variant="secondary">Remove access of the technician</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Only you.</p>
        )}
        <p className="text-sm text-muted">
          Removing access works at once. Your installer keeps its own project file.
        </p>
        <More label="Share with a company">
          <ShareForm
            id={id}
            back={back}
            companies={companies.map((c) => ({ slug: c.slug, name: c.name }))}
          />
        </More>
      </Section>

      <Section id="x-h" title="Take it with you">
        <a href={`${back}/print`} className={`${linkClass} font-bold`}>
          Open the record to print or save as PDF
        </a>
        <a href={`${back}/export`} download className={`${linkClass} font-bold`}>
          Download everything (ZIP)
        </a>
      </Section>
    </div>
  );
}
