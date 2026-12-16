import { EmptyState, formatCentavos, KpiGrid, ResultCard, Select, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { accountDriver } from '@/lib/auth';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { can } from '@/lib/companies/rules';
import { getCrmService } from '@/lib/crm';
import { OPEN_STAGES } from '@/lib/crm/dashboard';
import { seedFakeLeads } from '@/lib/crm/fake-service';
import { band, BAND_LABELS, loadScoreSettings } from '@/lib/crm/score';
import {
  slaState,
  SOURCE_LABELS,
  SOURCES,
  type Source,
  stageLabel,
  STAGES,
} from '@/lib/crm/stages';
import { type CardData, LiveBoard } from './live-board';
import { PipelineBoard } from './pipeline-board';

export const metadata = { title: 'Pipeline' };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const BAND_TONE = { hot: 'good', warm: 'sun', cold: 'neutral' } as const;

/** Screen W1: the lead pipeline. `/w/demo` keeps the sample board. */
export default async function PipelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<SP>;
}) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG) return <PipelineBoard />;
  const sp = await searchParams;
  const { svc: companies, company } = await requireCompany(slug, `/w/${slug}/pipeline`);
  const crm = getCrmService()!;

  // Local browser tests only (never on a deployment): ?seed=500 adds sample leads.
  const seed = Number(one(sp.seed));
  if (accountDriver() === 'fake' && seed > 0 && seed <= 2000) seedFakeLeads(company.id, seed);

  const filters = {
    assignee: one(sp.assignee) || undefined,
    source: SOURCES.includes(one(sp.source) as Source) ? (one(sp.source) as Source) : undefined,
  };
  const bandFilter = one(sp.band);
  const [leads, settings, team, scoreSettings] = await Promise.all([
    crm.board(company.id, filters),
    crm.settings(company.id),
    companies.team(company.id),
    loadScoreSettings(),
  ]);
  const names = new Map(team.map((m) => [m.profileId, m.fullName ?? m.email ?? 'Team member']));
  const now = new Date();

  const visible = leads.filter((l) => {
    if (!bandFilter) return true;
    const b = band(l.score, scoreSettings);
    return bandFilter === 'none' ? b === null : b === bandFilter;
  });
  const cards: CardData[] = visible.map((l) => {
    const sla = slaState(
      l.stage,
      new Date(l.stageChangedAt),
      now,
      settings.slaHours,
      settings.workingHours,
    );
    const b = band(l.score, scoreSettings);
    return {
      id: l.id,
      stage: l.stage,
      name: l.fullName,
      place: l.city,
      detail:
        l.monthlyBillCentavos !== null ? `Bill ${formatCentavos(l.monthlyBillCentavos)}` : null,
      band: b ? { text: BAND_LABELS[b], tone: BAND_TONE[b] } : null,
      overdueText: sla.overdue
        ? `Overdue ${sla.lateHours > 0 ? `${sla.lateHours} h` : ''}`.trim()
        : null,
      source: SOURCE_LABELS[l.source],
      assignee: l.assignedTo ? (names.get(l.assignedTo) ?? null) : null,
    };
  });
  const overdue = cards.filter((c) => c.overdueText).length;
  const open = visible.filter((l) => OPEN_STAGES.includes(l.stage));
  const pipelineValue = open.reduce((a, l) => a + (l.valueCentavos ?? 0), 0);
  const editor = ['owner', 'admin', 'sales'].includes(company.myRole);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold">Pipeline</h1>
        {editor ? (
          <Link
            href={`/w/${slug}/leads/new`}
            className="inline-flex min-h-12 items-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
          >
            Add lead
          </Link>
        ) : null}
      </div>
      {one(sp.added) ? <WarningBanner tone="good" title="Lead added." /> : null}

      <KpiGrid>
        <ResultCard value={String(open.length)} label="Open leads" />
        <ResultCard value={String(overdue)} label="Overdue" />
        <ResultCard value={formatCentavos(pipelineValue)} label="Pipeline value" />
      </KpiGrid>

      <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Filter leads">
        <Select
          name="assignee"
          label="Assigned to"
          defaultValue={filters.assignee ?? ''}
          options={[
            { value: '', label: 'Anyone' },
            { value: 'none', label: 'Not assigned' },
            ...team.map((m) => ({ value: m.profileId, label: names.get(m.profileId)! })),
          ]}
        />
        <Select
          name="source"
          label="Source"
          defaultValue={filters.source ?? ''}
          options={[
            { value: '', label: 'All sources' },
            ...SOURCES.map((s) => ({ value: s, label: SOURCE_LABELS[s] })),
          ]}
        />
        <Select
          name="band"
          label="Score"
          defaultValue={bandFilter ?? ''}
          options={[
            { value: '', label: 'Any score' },
            { value: 'hot', label: 'Hot' },
            { value: 'warm', label: 'Warm' },
            { value: 'cold', label: 'Cold' },
            { value: 'none', label: 'Not scored yet' },
          ]}
        />
        <button
          type="submit"
          className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
        >
          Filter
        </button>
      </form>

      {leads.length === 0 && !filters.assignee && !filters.source ? (
        <EmptyState
          title="No leads yet"
          body="Add your first lead, or connect your landing page and ads (next update)."
          action={
            editor ? (
              <Link
                href={`/w/${slug}/leads/new`}
                className="font-bold underline underline-offset-4"
              >
                Add a lead
              </Link>
            ) : undefined
          }
        />
      ) : (
        <LiveBoard
          slug={slug}
          canMove={can(company.myRole, 'view') && editor}
          columns={STAGES.map((s) => ({ id: s, title: stageLabel(s, settings.stageLabels) }))}
          leads={cards}
        />
      )}
    </div>
  );
}
