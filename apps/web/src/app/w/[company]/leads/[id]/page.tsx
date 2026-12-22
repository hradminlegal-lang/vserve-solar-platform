import { SalePanel } from '@/components/market/sale-panel';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { Card, Chip, EmptyState, formatCentavos, KeyValue, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BillReader } from '@/components/crm/lead/bill-reader';
import { MessageComposer } from '@/components/crm/lead/message-composer';
import { NoteForm } from '@/components/crm/lead/note-form';
import { OnboardingLink } from '@/components/crm/lead/onboarding-link';
import { TaskForm } from '@/components/crm/lead/task-form';
import { UploadForm } from '@/components/crm/lead/upload-form';
import { requireCompany } from '@/lib/companies/guard';
import { getCrmService, getLeadService } from '@/lib/crm';
import type { LeadEvent } from '@/lib/crm/detail-types';
import { completeTaskAction } from '@/lib/crm/lead-actions';
import { fillTemplate } from '@/lib/crm/lead-form';
import { band, BAND_LABELS, loadScoreSettings, scoreChecks } from '@/lib/crm/score';
import { getFinanceService } from '@/lib/financing/service';
import { requestMilestoneAction } from '@/lib/market/order-actions';
import { getDeliveryService } from '@/lib/delivery/service';
import { getOrderService } from '@/lib/market/orders';
import { LOAN_STATUS, PENDING } from '@/lib/financing/types';
import { getOnboardingService } from '@/lib/onboarding';
import { getSurveyService } from '@/lib/survey/service';
import { createDesignAction } from '@/lib/studio/actions';
import { getStudioService } from '@/lib/studio/service';
import { createQuoteAction } from '@/lib/quotes/actions';
import { peso, STATUS_LABEL } from '@/lib/quotes/format';
import { getQuoteService } from '@/lib/quotes/service';
import { ITEMS as SURVEY_ITEMS } from '@/lib/survey/checklist';
import { LOST_LABELS, SOURCE_LABELS, stageLabel } from '@/lib/crm/stages';

export const metadata = { title: 'Lead', robots: { index: false } };

const manila = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const when = (iso: string) => manila.format(new Date(iso));
const dash = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? '—' : String(v);
const money = (c: number | null) => (c === null ? '—' : formatCentavos(c));
const BAND_TONE = { hot: 'good', warm: 'sun', cold: 'neutral' } as const;
const MILESTONE_TEXT = {
  not_requested: 'not asked yet',
  requested: 'asked, not paid',
  paid: 'paid, held by VServe',
  confirmed: 'confirmed by the customer',
  released: 'paid out to you',
  cancelled: 'cancelled',
  disputed: 'in dispute',
  refunded: 'refunded',
} as const;
const CHANNEL: Record<string, string> = {
  sms: 'SMS',
  email: 'Email',
  viber: 'Viber',
  messenger: 'Messenger',
  call: 'Call',
};

function eventText(e: LeadEvent, stageLabels: Record<string, string>): string {
  const d = e.data as Record<string, string | null>;
  switch (e.kind) {
    case 'created':
      return `Lead created (${SOURCE_LABELS[d.source as keyof typeof SOURCE_LABELS] ?? 'manual'})`;
    case 'stage_changed':
      return `Moved to ${stageLabel(d.to as never, stageLabels)}${d.lost_reason ? ` (${LOST_LABELS[d.lost_reason as keyof typeof LOST_LABELS]})` : ''}`;
    case 'note':
      return 'Note';
    case 'call':
      return 'Call';
    case 'message':
      return `${CHANNEL[d.channel ?? ''] ?? 'Message'} message ${d.status === 'copied' ? 'copied' : (d.status ?? '')}`.trim();
    case 'file':
      return 'File uploaded';
    case 'task':
      return 'Task';
    case 'bill_read':
      return 'Bill read by AI';
    case 'onboarding':
      return 'Customer details';
    case 'assigned':
      return 'Assigned';
    default:
      return e.kind;
  }
}

/** Screen W2: one lead. Everything here is read and written as the signed-in member (RLS). */
export default async function LeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string; id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { company: slug, id } = await params;
  const sp = await searchParams;
  const { svc: companies, company } = await requireCompany(slug, `/w/${slug}/leads/${id}`);
  const leads = getLeadService()!;
  const lead = /^[0-9a-f-]{36}$/i.test(id) ? await leads.lead(id) : null;
  if (!lead || lead.companyId !== company.id) notFound();

  const [events, tasks, files, templates, team, scoreSettings, pipeline] = await Promise.all([
    leads.events(id),
    leads.tasks(id),
    leads.files(id),
    leads.templates(company.id),
    companies.team(company.id),
    loadScoreSettings(),
    getCrmService()!.settings(company.id),
  ]);
  const [link, survey, designs, quotes, signedVersions, loans] = await Promise.all([
    getOnboardingService()!.latest(id),
    getSurveyService()!.get(id),
    getStudioService()!.designsForLead(id),
    getQuoteService()!.forLead(id),
    getQuoteService()!.signedVersions(id),
    getFinanceService()?.leadLoans(id) ?? Promise.resolve([]),
  ]);
  const orderSvc = getOrderService();
  const contractId = (await orderSvc?.contractForLead(id)) ?? null;
  const projectId = contractId ? await getDeliveryService()?.forContract(contractId) : null;
  const plan = contractId && orderSvc ? await orderSvc.projectPayments(contractId) : [];
  const canDesign = ['owner', 'admin', 'sales', 'engineer'].includes(company.myRole);
  const surveyStarted =
    survey && (Object.keys(survey.values).length > 0 || survey.photos.length > 0);
  const surveyFacts = survey
    ? (
        [
          'roof_material',
          'roof_length_m',
          'roof_width_m',
          'main_panel_rating_a',
          'meter_type',
          'cable_route_m',
        ] as const
      )
        .filter((k) => survey.values[k] !== undefined)
        .map((k) => {
          const item = SURVEY_ITEMS.find((i) => i.key === k)!;
          const v = survey.values[k];
          const shown =
            item.options?.find((o) => o.value === v)?.label ??
            `${String(v)}${item.unit ? ` ${item.unit}` : ''}`;
          return { label: item.label, value: shown };
        })
    : [];
  const linkStatus = !link
    ? null
    : link.usedAt
      ? `The customer sent their details ${when(link.usedAt)}.`
      : link.revokedAt
        ? null
        : new Date(link.expiresAt) <= new Date()
          ? `The last link expired ${when(link.expiresAt)}.`
          : `A link was made ${when(link.createdAt)}. It works until ${when(link.expiresAt)}.`;
  const labels = pipeline.stageLabels;
  const names = new Map(team.map((m) => [m.profileId, m.fullName ?? m.email ?? 'Team member']));
  const editor = ['owner', 'admin', 'sales'].includes(company.myRole);
  const canNote = company.myRole !== 'viewer';
  const b = band(lead.score, scoreSettings);
  const checks = scoreChecks(lead);
  const openTasks = tasks.filter((t) => !t.doneAt);
  const doneTasks = tasks.filter((t) => t.doneAt);
  const assignable = team
    .filter((m) => ['owner', 'admin', 'sales'].includes(m.role))
    .map((m) => ({ id: m.profileId, name: names.get(m.profileId)! }));
  const place = [lead.barangay, lead.city, lead.province].filter(Boolean).join(', ');

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <nav aria-label="Breadcrumb">
        <Link
          href={`/w/${slug}/pipeline`}
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
        >
          ← Pipeline
        </Link>
      </nav>
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-extrabold">{lead.fullName}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={lead.stage === 'lost' ? 'bad' : 'neutral'}>
            {stageLabel(lead.stage, labels)}
            {lead.lostReason ? ` · ${LOST_LABELS[lead.lostReason]}` : ''}
          </Chip>
          {b ? (
            <Chip tone={BAND_TONE[b]}>
              {BAND_LABELS[b]} · score {lead.score}
            </Chip>
          ) : null}
          <Chip tone="neutral">{SOURCE_LABELS[lead.source]}</Chip>
        </div>
        <p className="text-sm text-muted">
          Added {when(lead.createdAt)}
          {lead.assignedTo
            ? ` · Assigned to ${names.get(lead.assignedTo) ?? 'a former member'}`
            : ' · Not assigned'}
        </p>
        {editor ? (
          <Link
            href={`/w/${slug}/leads/${id}/edit`}
            className="inline-flex min-h-12 w-fit items-center rounded-[10px] border border-line bg-surface px-4 font-bold"
          >
            Edit details
          </Link>
        ) : null}
      </header>
      {sp.saved ? <WarningBanner tone="good" title="Lead saved." /> : null}

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Contact</h2>
        <KeyValue
          items={[
            {
              label: 'Mobile',
              value: lead.phoneE164 ? (
                <a href={`tel:${lead.phoneE164}`} className="underline underline-offset-4">
                  {lead.phoneE164}
                </a>
              ) : (
                '—'
              ),
            },
            {
              label: 'Email',
              value: lead.email ? (
                <a href={`mailto:${lead.email}`} className="underline underline-offset-4">
                  {lead.email}
                </a>
              ) : (
                '—'
              ),
            },
            {
              label: 'Prefers',
              value: lead.preferredChannel ? CHANNEL[lead.preferredChannel] : '—',
            },
            {
              label: 'Consent',
              value: lead.consentAt ? `Given ${when(lead.consentAt)}` : 'Not recorded',
            },
          ]}
        />
      </Card>

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Property</h2>
        <KeyValue
          items={[
            { label: 'Address', value: dash([lead.address, place].filter(Boolean).join(', ')) },
            {
              label: 'Map pin',
              value:
                lead.lat !== null && lead.lng !== null
                  ? `${lead.lat.toFixed(5)}, ${lead.lng.toFixed(5)}`
                  : 'Not set',
            },
            { label: 'Type', value: dash(lead.propertyType) },
            {
              label: 'Lives there as',
              value:
                lead.occupancy === 'owner' ? 'Owner' : lead.occupancy === 'tenant' ? 'Tenant' : '—',
            },
            {
              label: 'Roof',
              value:
                [
                  lead.roofType,
                  lead.roofAgeYears !== null ? `${lead.roofAgeYears} years old` : null,
                ]
                  .filter(Boolean)
                  .join(', ') || '—',
            },
            {
              label: 'Roof suitable',
              value: lead.roofSuitable === null ? 'Not checked' : lead.roofSuitable ? 'Yes' : 'No',
            },
          ]}
        />
        <p className="mt-2 text-xs text-muted">The map view arrives with the design studio.</p>
      </Card>

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Energy and goals</h2>
        <KeyValue
          items={[
            { label: 'Utility', value: dash(lead.utility) },
            { label: 'Monthly bill', value: money(lead.monthlyBillCentavos) },
            {
              label: 'Monthly use',
              value: lead.monthlyKwh !== null ? `${lead.monthlyKwh} kWh` : '—',
            },
            {
              label: 'Daytime use',
              value: lead.daytimeSharePct !== null ? `${lead.daytimeSharePct}%` : '—',
            },
            { label: 'Appliances', value: dash(lead.appliances) },
            { label: 'Planned additions', value: dash(lead.plannedAdditions) },
            {
              label: 'Goal',
              value:
                lead.goal === 'save'
                  ? 'Save on bills'
                  : lead.goal === 'backup'
                    ? 'Backup power'
                    : lead.goal === 'both'
                      ? 'Both'
                      : '—',
            },
            { label: 'Budget', value: money(lead.budgetCentavos) },
            { label: 'Estimate (low end)', value: money(lead.estimateLowCentavos) },
            { label: 'Interested in financing', value: lead.financingInterest ? 'Yes' : 'No' },
            {
              label: 'Timeline',
              value: lead.timelineMonths !== null ? `${lead.timelineMonths} months` : '—',
            },
            { label: 'Deal value', value: money(lead.valueCentavos) },
          ]}
        />
      </Card>

      <Card as="section" className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">Site survey</h2>
        <p className="text-sm">
          {survey?.status === 'complete' && survey.completedAt
            ? `Completed ${when(survey.completedAt)}. ${survey.photos.length} photos.`
            : surveyStarted
              ? `In progress. ${survey!.photos.length} photos so far.`
              : 'Not started.'}
        </p>
        {surveyFacts.length ? <KeyValue items={surveyFacts} /> : null}
        {company.myRole !== 'viewer' || surveyStarted ? (
          // A full page load, so the phone keeps the survey for offline use.
          <a
            href={`/w/${slug}/survey/${id}`}
            className="inline-flex min-h-12 w-fit items-center rounded-[10px] border border-line bg-surface px-4 font-bold"
          >
            {surveyStarted ? 'Open site survey' : 'Start site survey'}
          </a>
        ) : null}
      </Card>

      {contractId && plan.length ? (
        <Card as="section" className="flex flex-col gap-2" aria-labelledby="pay-h">
          <h2 id="pay-h" className="text-lg font-bold">
            Project payments
          </h2>
          {projectId ? (
            <Link
              href={`/w/${slug}/projects/${projectId}`}
              className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
            >
              Open the project
            </Link>
          ) : null}
          <p className="text-sm text-muted">
            Ask the customer to pay a milestone online. VServe holds it and pays you when the
            customer confirms the stage is done, or 7 days after you mark it done if nobody reports
            a problem. No commission on project payments.
          </p>
          <ul className="flex flex-col gap-2">
            {plan.map((m) => (
              <li
                key={m.pos}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2"
              >
                <span>
                  {m.label} ({m.pct}%): {formatCentavos(m.amountCentavos)} ·{' '}
                  <span className="font-bold">{MILESTONE_TEXT[m.status]}</span>
                </span>
                {m.status === 'not_requested' ? (
                  <ActionForm
                    action={requestMilestoneAction}
                    hidden={{ contractId, pos: String(m.pos), back: `/w/${slug}/leads/${id}` }}
                    label={`Ask for the ${m.label} payment`}
                  >
                    <SubmitButton variant="secondary">Ask for payment</SubmitButton>
                  </ActionForm>
                ) : null}
                {m.milestoneId ? (
                  <div className="w-full">
                    <SalePanel
                      kind="milestone"
                      id={m.milestoneId}
                      back={`/w/${slug}/leads/${id}`}
                      title={`${m.label}: payment`}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {loans.length ? (
        <Card as="section" className="flex flex-col gap-2" aria-labelledby="loans-h">
          <h2 id="loans-h" className="text-lg font-bold">
            Financing
          </h2>
          <ul className="flex flex-col gap-1">
            {loans.map((l) => (
              <li key={l.id}>
                {l.lender}, {l.productName}:{' '}
                <span className="font-bold">{LOAN_STATUS[l.status]}</span>{' '}
                <span className="text-sm text-muted">since {when(l.statusChangedAt)}</span>
                {PENDING.includes(l.status) && l.proceedWithoutLoan ? (
                  <span className="text-sm"> · the customer chose to go ahead without waiting</span>
                ) : null}
              </li>
            ))}
          </ul>
          {loans.some((l) => PENDING.includes(l.status) && !l.proceedWithoutLoan) ? (
            <p className="text-sm text-muted">
              The lead cannot move to Contract while a loan is pending, unless the customer chooses
              to go ahead. The customer’s income and debts are not shared with you.
            </p>
          ) : null}
        </Card>
      ) : null}

      <Card as="section" className="flex flex-col gap-2" aria-labelledby="quotes-h">
        <h2 id="quotes-h" className="text-lg font-bold">
          Quotes
        </h2>
        {quotes.length ? (
          <ul className="flex flex-col gap-1">
            {quotes.map((q) => (
              <li key={q.id}>
                <Link
                  href={`/w/${slug}/quotes/${q.id}`}
                  className="font-bold underline underline-offset-4"
                >
                  Quote version {q.version}
                </Link>{' '}
                <span className="text-sm text-muted">
                  {STATUS_LABEL[q.status]}
                  {q.options ? ` · from ${peso(q.totalCentavos)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No quotes yet.</p>
        )}
        {editor ? (
          signedVersions.length ? (
            <form action={createQuoteAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="leadId" value={id} />
              <label className="flex flex-col gap-1 text-sm">
                Signed-off design
                <select
                  name="version"
                  className="min-h-12 rounded-lg border border-line bg-bg px-3 text-base"
                >
                  {signedVersions.map((v) => (
                    <option key={`${v.designId}|${v.version}`} value={`${v.designId}|${v.version}`}>
                      {v.designName}, version {v.version} ({v.kwp.toFixed(2)} kWp)
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
              >
                New quote
              </button>
            </form>
          ) : (
            <p className="text-sm text-muted">
              Quotes start from a design an engineer has signed off.
            </p>
          )
        ) : null}
      </Card>

      <Card as="section" className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">Designs</h2>
        {designs.length ? (
          <ul className="flex flex-col gap-1">
            {designs.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/w/${slug}/designs/${d.id}`}
                  className="font-bold underline underline-offset-4"
                >
                  {d.name}
                </Link>{' '}
                <span className="text-sm text-muted">
                  {d.currentVersion ? `version ${d.currentVersion}` : 'not saved yet'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No designs yet.</p>
        )}
        {canDesign ? (
          <form action={createDesignAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="leadId" value={id} />
            <label className="flex flex-col gap-1 text-sm">
              Design name
              <input
                name="name"
                defaultValue={`Option ${String.fromCharCode(65 + designs.length)}`}
                maxLength={120}
                className="min-h-12 rounded-lg border border-line bg-bg px-3 text-base"
              />
            </label>
            <button
              type="submit"
              className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
            >
              New design
            </button>
          </form>
        ) : null}
      </Card>

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Score</h2>
        <p className="mb-2 text-sm text-muted">
          {scoreSettings.pointsPerCheck} points for each check. Hot is {scoreSettings.hotMin} or
          more, Warm is {scoreSettings.warmMin} to {scoreSettings.hotMin - 1}.
        </p>
        <ul className="flex flex-col gap-1">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-2">
              <span aria-hidden="true" className={c.met ? 'text-good' : 'text-muted'}>
                {c.met ? '✓' : '○'}
              </span>
              <span>{c.label}</span>
              <span className="sr-only">{c.met ? 'met' : 'not met'}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Tasks</h2>
        {openTasks.length === 0 ? <p className="mb-3 text-sm text-muted">No open tasks.</p> : null}
        <ul className="mb-3 flex flex-col gap-2">
          {openTasks.map((t) => {
            const late = new Date(t.dueAt) < new Date();
            return (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line p-3"
              >
                <div>
                  <p className="font-bold">{t.title}</p>
                  <p className="text-sm text-muted">
                    Due {when(t.dueAt)}
                    {t.assignedTo ? ` · ${names.get(t.assignedTo) ?? 'Team member'}` : ''}
                  </p>
                  {late ? <Chip tone="bad">Overdue</Chip> : null}
                </div>
                {editor ? (
                  <form action={completeTaskAction}>
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="leadId" value={id} />
                    <input type="hidden" name="taskId" value={t.id} />
                    <button
                      type="submit"
                      className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
                      aria-label={`Mark done: ${t.title}`}
                    >
                      Done
                    </button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
        {doneTasks.length ? (
          <details className="mb-3">
            <summary className="min-h-12 cursor-pointer py-3 text-sm">
              Done ({doneTasks.length})
            </summary>
            <ul className="flex flex-col gap-1 text-sm text-muted">
              {doneTasks.map((t) => (
                <li key={t.id}>
                  {t.title} · done {when(t.doneAt!)}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {editor ? <TaskForm slug={slug} leadId={id} team={assignable} /> : null}
      </Card>

      {editor ? (
        <Card as="section">
          <h2 className="mb-2 text-lg font-bold">Customer details link</h2>
          <p className="mb-3 text-sm text-muted">
            The customer fills in their own details and sends their bills. Their answers fill this
            lead.
          </p>
          <OnboardingLink
            slug={slug}
            leadId={id}
            firstName={lead.fullName.split(/\s+/)[0] ?? lead.fullName}
            companyName={company.tradeName ?? company.legalName}
            status={linkStatus}
          />
        </Card>
      ) : null}

      {editor ? (
        <Card as="section">
          <h2 className="mb-2 text-lg font-bold">Message</h2>
          <MessageComposer
            slug={slug}
            leadId={id}
            phone={lead.phoneE164}
            email={lead.email}
            templates={templates.map((t) => ({ ...t, body: fillTemplate(t.body, lead.fullName) }))}
          />
        </Card>
      ) : null}

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Files</h2>
        {files.length === 0 ? (
          <EmptyState
            title="No files yet"
            body="Upload the customer’s electric bill to fill in their usage."
          />
        ) : (
          <ul className="mb-3 flex flex-col gap-3">
            {files.map((f) => (
              <li key={f.id} className="flex flex-col gap-2 rounded-[10px] border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  {f.url ? (
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold underline underline-offset-4"
                    >
                      {f.name}
                    </a>
                  ) : (
                    <span className="font-bold">{f.name}</span>
                  )}
                  <Chip tone="neutral">
                    {f.kind === 'bill'
                      ? 'Bill'
                      : f.kind === 'photo'
                        ? 'Photo'
                        : f.kind === 'document'
                          ? 'Document'
                          : 'Other'}
                  </Chip>
                </div>
                <p className="text-xs text-muted">
                  {(f.sizeBytes / 1024 / 1024).toFixed(1)} MB · {when(f.createdAt)}
                </p>
                {editor && f.kind === 'bill' ? (
                  <BillReader slug={slug} leadId={id} fileId={f.id} fileName={f.name} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {editor ? <UploadForm slug={slug} leadId={id} /> : null}
      </Card>

      <Card as="section">
        <h2 className="mb-2 text-lg font-bold">Timeline</h2>
        {canNote ? <NoteForm slug={slug} leadId={id} canCall={editor} /> : null}
        <ol className="mt-4 flex flex-col gap-3" aria-label="Timeline">
          {events.map((e) => (
            <li key={e.id} className="border-l-2 border-line pl-3">
              <p className="font-bold">{eventText(e, labels)}</p>
              {e.body ? <p className="whitespace-pre-wrap">{e.body}</p> : null}
              <p className="text-xs text-muted">
                {when(e.createdAt)}
                {e.actorId ? ` · ${names.get(e.actorId) ?? 'Team member'}` : ''}
              </p>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
