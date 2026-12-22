import { Card, Chip, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  AddItemForm,
  ChecklistForm,
  CommissionForm,
  HandoverForm,
  PermitForm,
  SerialsForm,
} from '@/components/delivery/forms';
import {
  FileList,
  PermitChip,
  PermitDates,
  SerialList,
  TestRecord,
} from '@/components/delivery/views';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { requireCompany } from '@/lib/companies/guard';
import { removeSerialAction, visibleAction } from '@/lib/delivery/actions';
import { getDeliveryService } from '@/lib/delivery/service';
import { day, stageOf } from '@/lib/delivery/types';
import { getOrderService } from '@/lib/market/orders';
import { getReferralService } from '@/lib/referrals/service';
import { REFERRAL_STATUS } from '@/lib/referrals/types';
import { getStudioService } from '@/lib/studio/service';

export const metadata = { title: 'Project', robots: { index: false } };
export const dynamic = 'force-dynamic';

const link = 'inline-flex min-h-12 items-center underline underline-offset-4';

/** One installation for the company: checklist, tests, serials, permits and handover. */
export default async function ProjectPage({
  params,
}: {
  params: Promise<{ company: string; id: string }>;
}) {
  const { company: slug, id } = await params;
  const back = `/w/${slug}/projects/${id}`;
  const { svc: companies, company } = await requireCompany(slug, back);
  const svc = getDeliveryService();
  const p = /^[0-9a-f-]{36}$/.test(id) ? await svc?.detail(id) : null;
  if (!svc || !p || p.companyId !== company.id || p.side === 'customer') notFound();
  const [urls, licences, design, plan, referral] = await Promise.all([
    svc.fileUrls(p.files.map((f) => f.path)),
    companies.licences(company.id),
    p.designId ? getStudioService()!.get(p.designId, 0.02) : null,
    getOrderService()?.projectPayments(p.contractId) ?? [],
    getReferralService()?.forProject(p.id) ?? null,
  ]);
  const team = p.side === 'company';
  const building = team && !p.commissionedAt;
  const open = team && !p.handedOverAt;
  const doneCount = p.checklist.filter((c) => c.doneAt).length;
  const allDone = doneCount === p.checklist.length;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const paid = plan.filter((m) => ['paid', 'confirmed', 'released'].includes(m.status)).length;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href={`/w/${slug}/projects`} className={link}>
        ← Projects
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">
          {p.name}, {p.kwp} kWp
        </h1>
        <Chip tone={p.commissionedAt ? 'good' : 'sun'}>{stageOf(p)}</Chip>
      </div>
      <p className="text-sm">
        Payments: {paid} of {plan.length} stages paid online.{' '}
        <Link href={`/w/${slug}/leads/${p.leadId}`} className={link}>
          Open the lead and its payments
        </Link>
      </p>
      {referral ? (
        <p className="text-sm">
          <strong>Referral reward:</strong>{' '}
          {referral.amountCentavos
            ? formatCentavos(referral.amountCentavos, true)
            : `up to ${formatCentavos(referral.maxCentavos)}, taken from the last stage payment`}{' '}
          ({REFERRAL_STATUS[referral.status].toLowerCase()})
        </p>
      ) : null}

      <Card as="section" aria-labelledby="c-h" className="flex flex-col gap-2">
        <h2 id="c-h" className="text-lg font-bold">
          Install checklist ({doneCount} of {p.checklist.length})
        </h2>
        <ul className="flex flex-col">
          {p.checklist.map((c) => {
            const files = p.files.filter((f) => f.checklistId === c.id);
            return (
              <li key={c.id} className="border-t border-line py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">{c.label}</span>
                  <Chip tone={c.doneAt ? 'good' : 'neutral'}>{c.doneAt ? 'Done' : 'To do'}</Chip>
                </div>
                <FileList files={files} urls={urls} />
                {files.map((f) =>
                  team ? (
                    <ActionForm
                      key={f.id}
                      action={visibleAction}
                      hidden={{ id: f.id, visible: f.customerVisible ? 'no' : 'yes', back }}
                      label={`Sharing of ${f.name}`}
                    >
                      <SubmitButton variant="ghost">
                        {f.customerVisible
                          ? `Hide ${f.name} from the customer`
                          : `Show ${f.name} to the customer`}
                      </SubmitButton>
                    </ActionForm>
                  ) : null,
                )}
                {building ? (
                  <details>
                    <summary className="flex min-h-12 cursor-pointer items-center text-sm underline underline-offset-4">
                      Update: {c.label}
                    </summary>
                    <ChecklistForm
                      item={c}
                      projectId={p.id}
                      back={back}
                      hasPhoto={files.length > 0}
                    />
                  </details>
                ) : c.note ? (
                  <p className="text-sm text-muted">{c.note}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {building ? <AddItemForm projectId={p.id} back={back} /> : null}
      </Card>

      <Card as="section" aria-labelledby="s-h" className="flex flex-col gap-2">
        <h2 id="s-h" className="text-lg font-bold">
          Serial numbers ({p.serials.length})
        </h2>
        {p.serials.length ? (
          <SerialList serials={p.serials} />
        ) : (
          <p className="text-sm text-muted">
            None yet. Serials from confirmed parts deliveries for this lead show here by themselves.
          </p>
        )}
        {open ? (
          <>
            {p.serials.some((s) => s.id) ? (
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center text-sm underline underline-offset-4">
                  Remove a serial number
                </summary>
                {p.serials
                  .filter((s) => s.id)
                  .map((s) => (
                    <ActionForm
                      key={s.id}
                      action={removeSerialAction}
                      hidden={{ id: s.id!, back }}
                      label={`Remove ${s.serial}`}
                    >
                      <SubmitButton variant="ghost">Remove {s.serial}</SubmitButton>
                    </ActionForm>
                  ))}
              </details>
            ) : null}
            <SerialsForm projectId={p.id} back={back} />
          </>
        ) : null}
      </Card>

      <Card as="section" aria-labelledby="t-h" className="flex flex-col gap-2">
        <h2 id="t-h" className="text-lg font-bold">
          Commissioning tests
        </h2>
        {p.commissioning ? (
          <TestRecord c={p.commissioning} />
        ) : !allDone ? (
          <p className="text-sm text-muted">Finish the install checklist first.</p>
        ) : team ? (
          <CommissionForm
            projectId={p.id}
            back={back}
            offGrid={p.systemType === 'off_grid'}
            today={today}
            licences={licences
              .filter((l) => l.licenceType !== 'TESDA' && (!l.expiry || l.expiry >= today))
              .map((l) => ({ id: l.id, label: `${l.fullName}, ${l.licenceType} ${l.licenceNo}` }))}
          />
        ) : null}
      </Card>

      <Card as="section" aria-labelledby="p-h" className="flex flex-col gap-2">
        <h2 id="p-h" className="text-lg font-bold">
          Permits and net metering
        </h2>
        <p className="text-sm text-muted">
          Reminders come on the date you set, then every 7 days. Working days skip weekends, not
          holidays.
        </p>
        <ul className="flex flex-col">
          {p.permits.map((m) => (
            <li key={m.id} className="border-t border-line py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{m.label}</span>
                <PermitChip status={m.status} />
              </div>
              <p className="text-sm">{m.owner === 'customer' ? 'The customer' : 'Our team'}</p>
              <PermitDates m={m} />
              {m.note ? <p className="text-sm">{m.note}</p> : null}
              <FileList files={p.files.filter((f) => f.permitId === m.id)} urls={urls} />
              {team ? (
                <details>
                  <summary className="flex min-h-12 cursor-pointer items-center text-sm underline underline-offset-4">
                    Update: {m.label}
                  </summary>
                  <PermitForm permit={m} projectId={p.id} back={back} customer={false} />
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section" aria-labelledby="h-h" className="flex flex-col gap-2">
        <h2 id="h-h" className="text-lg font-bold">
          Handover
        </h2>
        {p.handedOverAt ? (
          <p>
            Handed over {day(p.handedOverAt)}.{' '}
            <Link href={`${back}/handover`} className={link}>
              Open the handover pack
            </Link>
          </p>
        ) : !p.commissionedAt ? (
          <p className="text-sm text-muted">Record the commissioning tests first.</p>
        ) : team ? (
          <HandoverForm
            projectId={p.id}
            back={back}
            versions={design?.versions.map((v) => v.version).sort((a, b) => b - a) ?? []}
            current={p.designVersion}
          />
        ) : null}
      </Card>
    </div>
  );
}
