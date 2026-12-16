import { EmptyState, formatCentavos, KpiGrid, ResultCard, Select } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getCampaignService, getCrmService } from '@/lib/crm';
import { type AttrRow, buildAttribution, periodMonths } from '@/lib/crm/attribution';
import { buildDashboard, type Period, PERIODS, periodStart } from '@/lib/crm/dashboard';
import { SOURCE_LABELS, stageLabel } from '@/lib/crm/stages';

export const metadata = { title: 'Reports', robots: { index: false } };

const PERIOD_LABEL: Record<Period, string> = {
  '30': 'Last 30 days',
  '90': 'Last 90 days',
  '365': 'Last 12 months',
  all: 'All time',
};
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const money = (v: number | null) => (v === null ? '—' : formatCentavos(v));

function CostTable({
  id,
  title,
  first,
  rows,
}: {
  id: string;
  title: string;
  first: string;
  rows: AttrRow[];
}) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby={id}>
      <h2 id={id} className="text-lg font-bold">
        {title}
      </h2>
      {/* Wide table: focusable so keyboard users can scroll it on phones. */}
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="group"
        aria-label={`${title} (scrolls sideways)`}
      >
        <table className="w-full min-w-[36rem] text-left tabular-nums">
          <thead>
            <tr className="border-b border-line text-sm text-muted">
              <th scope="col" className="py-2">
                {first}
              </th>
              <th scope="col" className="py-2 text-right">
                Spent
              </th>
              <th scope="col" className="py-2 text-right">
                Leads
              </th>
              <th scope="col" className="py-2 text-right">
                Per lead
              </th>
              <th scope="col" className="py-2 text-right">
                Surveys
              </th>
              <th scope="col" className="py-2 text-right">
                Per survey
              </th>
              <th scope="col" className="py-2 text-right">
                Won
              </th>
              <th scope="col" className="py-2 text-right">
                Per won
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line">
                <th scope="row" className="py-2 font-normal">
                  {r.label}
                </th>
                <td className="py-2 text-right">{money(r.spendCentavos)}</td>
                <td className="py-2 text-right">{r.leads}</td>
                <td className="py-2 text-right">{money(r.perLead)}</td>
                <td className="py-2 text-right">{r.surveys}</td>
                <td className="py-2 text-right">{money(r.perSurvey)}</td>
                <td className="py-2 text-right">{r.won}</td>
                <td className="py-2 text-right">{money(r.perWon)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** CRM dashboard: leads by source, stage conversion, days per stage, pipeline value. */
export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Reports</h1>
        <EmptyState
          title="Sample workspace"
          body="Reports use your own company's leads. Create a company to see them."
        />
      </div>
    );
  }
  const sp = await searchParams;
  const period: Period = sp.period && sp.period in PERIODS ? (sp.period as Period) : '90';
  const { company } = await requireCompany(slug, `/w/${slug}/reports`);
  const crm = getCrmService()!;
  const now = new Date();
  const since = periodStart(period, now);
  const [data, settings, campaigns] = await Promise.all([
    crm.dashboardData(company.id, since),
    crm.settings(company.id),
    getCampaignService()!.list(company.id),
  ]);
  const d = buildDashboard(data.leads, data.moves);
  const attr = buildAttribution(
    data.leads,
    data.moves,
    campaigns,
    periodMonths(since, now),
    (s) => SOURCE_LABELS[s],
  );
  const label = (s: Parameters<typeof stageLabel>[0]) => stageLabel(s, settings.stageLabels);
  const maxSource = Math.max(1, ...d.bySource.map((s) => s.count));

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Reports</h1>
      <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Choose a period">
        <Select
          name="period"
          label="Leads added in"
          defaultValue={period}
          options={(Object.keys(PERIODS) as Period[]).map((p) => ({
            value: p,
            label: PERIOD_LABEL[p],
          }))}
        />
        <button
          type="submit"
          className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
        >
          Show
        </button>
      </form>

      {d.total === 0 && attr.byCampaign.length === 0 ? (
        <EmptyState
          title="No leads in this period"
          body="Reports fill in as leads come in and move through the pipeline."
          action={
            <Link href={`/w/${slug}/pipeline`} className="font-bold underline underline-offset-4">
              Go to the pipeline
            </Link>
          }
        />
      ) : (
        <>
          <KpiGrid>
            <ResultCard value={String(d.total)} label="Leads added" />
            <ResultCard value={String(d.openLeads)} label="Still open (not yet won)" />
            <ResultCard value={formatCentavos(d.pipelineValueCentavos)} label="Pipeline value" />
            <ResultCard value={String(d.lost)} label="Lost" />
          </KpiGrid>
          <p className="text-sm text-muted">
            Pipeline value adds up the deal value of open leads that have one.
          </p>

          <section className="flex flex-col gap-2" aria-labelledby="by-source">
            <h2 id="by-source" className="text-lg font-bold">
              Leads by source
            </h2>
            <ul className="flex flex-col gap-2">
              {d.bySource.map((s) => (
                <li key={s.source} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-2">
                  <span>{SOURCE_LABELS[s.source]}</span>
                  <span aria-hidden="true" className="h-3 rounded-full bg-sunken">
                    <span
                      className="block h-3 rounded-full bg-sun"
                      style={{ width: `${(s.count / maxSource) * 100}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums">{s.count}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="funnel">
            <h2 id="funnel" className="text-lg font-bold">
              Stage conversion
            </h2>
            <p className="text-sm text-muted">
              How many leads got at least this far, and the share of the stage before.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left tabular-nums">
                <thead>
                  <tr className="border-b border-line text-sm text-muted">
                    <th scope="col" className="py-2">
                      Stage
                    </th>
                    <th scope="col" className="py-2 text-right">
                      Leads
                    </th>
                    <th scope="col" className="py-2 text-right">
                      From previous
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.funnel.map((f) => (
                    <tr key={f.stage} className="border-b border-line">
                      <th scope="row" className="py-2 font-normal">
                        {label(f.stage)}
                      </th>
                      <td className="py-2 text-right">{f.reached}</td>
                      <td className="py-2 text-right">
                        {f.stage === 'new' ? '' : pct(f.fromPrevious)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <CostTable
            id="by-campaign"
            title="Cost by campaign"
            first="Campaign"
            rows={attr.byCampaign}
          />
          <CostTable
            id="cost-by-source"
            title="Cost by source"
            first="Source"
            rows={attr.bySource}
          />
          <p className="text-sm text-muted">
            Spend is what you entered on{' '}
            <Link href={`/w/${slug}/campaigns`} className="underline underline-offset-4">
              Campaigns
            </Link>{' '}
            for the months in this period. Facebook and Google spend count toward Meta and Google ad
            leads. Surveys and won count leads that got at least that far.
          </p>

          <section className="flex flex-col gap-2" aria-labelledby="days">
            <h2 id="days" className="text-lg font-bold">
              Average days per stage
            </h2>
            <p className="text-sm text-muted">From leads that have moved on from the stage.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left tabular-nums">
                <thead>
                  <tr className="border-b border-line text-sm text-muted">
                    <th scope="col" className="py-2">
                      Stage
                    </th>
                    <th scope="col" className="py-2 text-right">
                      Days
                    </th>
                    <th scope="col" className="py-2 text-right">
                      Leads counted
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.daysInStage
                    .filter((s) => s.stays > 0)
                    .map((s) => (
                      <tr key={s.stage} className="border-b border-line">
                        <th scope="row" className="py-2 font-normal">
                          {label(s.stage)}
                        </th>
                        <td className="py-2 text-right">{s.days}</td>
                        <td className="py-2 text-right">{s.stays}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {d.daysInStage.every((s) => s.stays === 0) ? (
                <p className="py-2 text-sm text-muted">No lead has moved stage yet.</p>
              ) : null}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
