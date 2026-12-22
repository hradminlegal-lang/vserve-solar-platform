import { Chip, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import {
  AnswerForm,
  ApproveForm,
  SendInstallerForm,
  TicketPhotoForm,
  WorkForm,
} from '@/components/systems/forms';
import { DocList, linkClass, Section, WarrantyList } from '@/components/systems/views';
import { requireSignedIn } from '@/lib/companies/guard';
import { day } from '@/lib/delivery/types';
import { closeAction, takeBackAction } from '@/lib/systems/actions';
import { manilaTime } from '@/lib/services/format';
import { getSystemService } from '@/lib/systems/service';
import { isId, manilaToday } from '@/lib/systems/today';
import { type Category, CATEGORY, EVENT_TEXT, ticketStatus } from '@/lib/systems/types';
import { responsibleNote, warrantyLines } from '@/lib/systems/warranty';

export const metadata = { title: 'Service request', robots: { index: false } };
export const dynamic = 'force-dynamic';

const serviceFor = (c: Category) =>
  c === 'cleaning' || c === 'inspection' ? c : ('diagnostics' as const);

/** One request, for the owner, the installer it was sent to, or the technician on the job. */
export default async function RequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ photo?: string }>;
}) {
  const { id } = await params;
  const here = `/service-requests/${id}`;
  const { companies } = await requireSignedIn(here);
  const svc = getSystemService();
  const t = isId(id) ? await svc?.ticket(id) : null;
  if (!svc || !t) notFound();
  const s = t.canSeeRecord ? await svc.detail(t.recordId) : null;
  const urls = await svc.urls(t.documents);
  const owner = t.side === 'owner';
  const free = t.status === 'open' && t.routedTo === 'none';
  const late = t.respondBy !== null && t.respondBy < new Date().toISOString();
  const slug =
    t.side === 'installer'
      ? (await companies.myCompanies()).find((c) => c.name === t.companyName)?.slug
      : undefined;
  const lines = s ? warrantyLines(s, manilaToday()) : [];

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        href={
          owner
            ? `/me/system/${t.recordId}`
            : slug
              ? `/w/${slug}/service`
              : t.bookingId
                ? `/technicians/jobs/${t.bookingId}`
                : '/me'
        }
        className={linkClass}
      >
        ← {owner ? t.systemName : slug ? 'Service' : 'The job'}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">{CATEGORY[t.category]}</h1>
        <Chip tone={t.status === 'closed' ? 'neutral' : 'sun'}>{ticketStatus(t)}</Chip>
      </div>
      {(await searchParams).photo === 'failed' ? (
        <WarningBanner tone="warn" title="The photo was not saved. Add it again below." />
      ) : null}
      <p className="whitespace-pre-line [overflow-wrap:anywhere]">{t.description}</p>
      {t.errorCode ? <p>Error code: {t.errorCode}</p> : null}
      <p className="text-sm text-muted">
        {t.systemName}
        {t.kwp > 0 ? `, ${t.kwp} kWp` : ''}
        {t.city ? `, ${t.city}` : ''} · {day(t.createdAt)}
      </p>

      {t.contact ? (
        <Section id="c-h" title="Customer">
          <p className="[overflow-wrap:anywhere]">
            {[t.contact.name, t.contact.phone, t.contact.email, t.contact.address]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </Section>
      ) : null}

      {owner && t.routedTo === 'installer' && t.status === 'open' ? (
        <WarningBanner
          tone={late ? 'warn' : 'good'}
          title={
            late
              ? `${t.companyName} has not answered in time`
              : `${t.companyName} has until ${manilaTime(t.respondBy!)} to answer`
          }
        >
          {late ? (
            <p>You can keep waiting, or take the request back and book a verified technician.</p>
          ) : null}
        </WarningBanner>
      ) : null}

      {owner && t.status !== 'closed' && s ? (
        <Section id="w-h" title="Who is responsible, on paper">
          <p className="text-sm">{responsibleNote(t.category, lines)}</p>
          <WarrantyList lines={lines} />
        </Section>
      ) : null}

      {owner && free ? (
        <Section id="r-h" title="Who should do it?">
          {s?.installerOnPlatform ? (
            <>
              <h3 className="font-bold">Your installer</h3>
              <p className="text-sm">
                They have 48 hours to answer. If the work is not under warranty, you agree the price
                with them and pay them directly. VServe takes no fee.
              </p>
              <SendInstallerForm id={id} back={here} name={s.installer.name ?? 'the installer'} />
            </>
          ) : s?.installer.contact ? (
            <p className="text-sm">
              Your installer is not on VServe. Their contact: {s.installer.contact}
            </p>
          ) : null}
          <h3 className="font-bold">A verified technician</h3>
          <p className="text-sm">
            You book and pay through VServe. Work by someone else can affect a warranty, so check
            your papers first.
          </p>
          <Link
            href={`/services/book?service=${serviceFor(t.category)}&ticket=${id}`}
            className={`${linkClass} font-bold`}
          >
            Book a verified technician
          </Link>
          <ActionForm action={closeAction} hidden={{ id, back: here }} label="Close the request">
            <SubmitButton variant="ghost">I do not need this any more</SubmitButton>
          </ActionForm>
        </Section>
      ) : null}
      {owner && t.bookingId ? (
        <Link href={`/me/bookings/${t.bookingId}`} className={`${linkClass} font-bold`}>
          Open the booking
        </Link>
      ) : null}
      {owner && t.status === 'resolved' ? (
        <Section id="k-h" title="Check the work">
          <ApproveForm id={id} back={here} />
        </Section>
      ) : null}
      {owner && t.routedTo === 'installer' && ['open', 'assigned', 'visited'].includes(t.status) ? (
        <ActionForm action={takeBackAction} hidden={{ id, back: here }} label="Take it back">
          <SubmitButton variant="secondary">Take the request back</SubmitButton>
        </ActionForm>
      ) : null}

      {t.side === 'installer' && t.status === 'open' ? (
        <Section id="k-h" title="Your answer">
          <p className="text-sm">Please answer by {manilaTime(t.respondBy!)}.</p>
          <AnswerForm id={id} back={here} desk={slug ? `/w/${slug}/service` : ''} />
        </Section>
      ) : null}
      {!owner && (t.status === 'assigned' || t.status === 'visited') ? (
        <Section id="k-h" title="Record the work">
          <WorkForm id={id} back={here} />
        </Section>
      ) : null}
      {!owner && s ? (
        <Link href={`/systems/${t.recordId}`} className={`${linkClass} font-bold`}>
          Open the system record
        </Link>
      ) : null}

      <Section id="f-h" title="Photos">
        <DocList docs={t.documents} urls={urls} />
        {t.status !== 'closed' ? (
          <TicketPhotoForm id={t.recordId} ticketId={id} back={here} />
        ) : null}
      </Section>

      {t.parts.length ? (
        <Section id="q-h" title="Parts replaced">
          <ul className="text-sm [overflow-wrap:anywhere]">
            {t.parts.map((p) => (
              <li key={p.serial}>
                {p.old ? `${p.old} → ` : 'New: '}
                {p.item}, serial {p.serial}
                {p.applied ? '' : ' (added to the record once the owner approves)'}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {s ? (
        <Section id="z-h" title="Warranty claim packet">
          <p className="text-sm">
            Serial numbers, purchase details, test results and photos in one place, to send to the
            installer, seller or maker. They decide the claim.
          </p>
          <a href={`${here}/packet`} className={`${linkClass} font-bold`}>
            Open the packet to print or save as PDF
          </a>
          <a href={`${here}/export`} download className={`${linkClass} font-bold`}>
            Download the packet with its papers (ZIP)
          </a>
        </Section>
      ) : null}

      <Section id="h-h" title="History">
        <ol className="flex flex-col gap-2 text-sm">
          {t.events.map((e, i) => (
            <li key={i} className="border-l-2 border-line pl-3 [overflow-wrap:anywhere]">
              <p className="font-bold">{EVENT_TEXT[e.kind] ?? e.kind}</p>
              <p className="whitespace-pre-line text-muted">
                {manilaTime(e.at)}
                {e.note ? ` · ${e.note}` : ''}
              </p>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
