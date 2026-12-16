import { EmptyState, formatCentavos, KpiGrid, ResultCard, Select } from '@vserve/ui';
import Link from 'next/link';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getCrmService } from '@/lib/crm';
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
  const [data, settings] = await Promise.all([
    crm.dashboardData(company.id, periodStart(period, new Date())),
    crm.settings(company.id),
  ]);
  const d = buildDashboard(data.leads, data.moves);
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

      {d.total === 0 ? (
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
