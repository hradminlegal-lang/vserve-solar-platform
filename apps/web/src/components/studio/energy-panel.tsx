'use client';

import { Button } from '@vserve/ui';
import type { EnergyReport } from '@/lib/studio/energy';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const n0 = (v: number) => Math.round(v).toLocaleString('en-PH');
const SOURCE_NAME = { pvwatts: 'PVWatts v8 (NLR)', pvgis: 'PVGIS 5.3 (EU JRC)' } as const;

/** Shading buckets for the panel heat map; the number is printed on each panel too. */
export function lossBucket(pct: number): 'low' | 'some' | 'high' {
  return pct < 2 ? 'low' : pct < 10 ? 'some' : 'high';
}
export const BUCKET_CLASS = {
  low: 'fill-good-soft stroke-good',
  some: 'fill-warn-soft stroke-warn',
  high: 'fill-bad-soft stroke-bad',
} as const;

function MonthlyChart({ report }: { report: EnergyReport }) {
  const prod = report.monthlyKwh;
  const use = report.usage?.monthlyKwh ?? null;
  const max = Math.max(1, ...prod, ...(use ?? []));
  const W = 300;
  const H = 140;
  const bw = W / 12;
  const y = (v: number) => H - (v / max) * (H - 10);
  return (
    <figure className="flex flex-col gap-1">
      <svg
        viewBox={`0 0 ${W} ${H + 16}`}
        className="w-full"
        role="img"
        aria-label={`Monthly production${use ? ' and use' : ''}, kWh. The numbers are in the table below.`}
      >
        {prod.map((v, m) => (
          <rect
            key={m}
            x={m * bw + 3}
            y={y(v)}
            width={bw - 6}
            height={H - y(v)}
            className="fill-navy"
          />
        ))}
        {use ? (
          <polyline
            points={use.map((v, m) => `${m * bw + bw / 2},${y(v)}`).join(' ')}
            fill="none"
            className="stroke-sun"
            strokeWidth={3}
            strokeDasharray="6 3"
          />
        ) : null}
        {MONTHS.map((m, i) => (
          <text
            key={m}
            x={i * bw + bw / 2}
            y={H + 12}
            textAnchor="middle"
            className="fill-muted text-[9px]"
          >
            {m[0]}
          </text>
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-xs">
        <span className="flex items-center gap-1">
          <span aria-hidden className="inline-block h-3 w-3 bg-navy" /> Production (bars)
        </span>
        {use ? (
          <span className="flex items-center gap-1">
            <span
              aria-hidden
              className="inline-block h-0.5 w-4 border-t-2 border-dashed border-sun"
            />{' '}
            Customer use (dashed line)
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}

export function EnergyPanel({
  report,
  label,
  stale,
  running,
  error,
  canRun,
  onRun,
  heatMap,
  onHeatMap,
}: {
  report: EnergyReport | null;
  label: string | null;
  stale: boolean;
  running: boolean;
  error: string | null;
  canRun: boolean;
  onRun: () => void;
  heatMap: boolean;
  onHeatMap: (on: boolean) => void;
}) {
  return (
    <section
      className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
      aria-labelledby="energy"
      aria-busy={running}
    >
      <h2 id="energy" className="font-bold">
        Energy and shading
      </h2>
      {canRun ? (
        <Button variant="secondary" onClick={onRun} disabled={running}>
          {running ? 'Estimating…' : report ? 'Update estimate' : 'Estimate energy'}
        </Button>
      ) : null}
      <div role="status" aria-live="polite" className="text-sm">
        {error ? <p className="text-bad">{error}</p> : null}
        {report && stale ? (
          <p className="text-warn">The layout changed after this estimate. Update it.</p>
        ) : null}
      </div>
      {!report && !error ? (
        <p className="text-sm text-muted">
          {canRun
            ? 'Lay out panels, then estimate the yearly energy and shading.'
            : 'No estimate saved yet.'}
        </p>
      ) : null}
      {report ? (
        <>
          {label ? <p className="text-xs text-muted">{label}</p> : null}
          <p className="text-2xl font-extrabold tabular-nums" data-testid="energy-total">
            {n0(report.annualKwh)} kWh a year
          </p>
          <p className="text-sm">
            {n0(report.specificYield)} kWh per kWp · {report.kwp.toFixed(2)} kWp
          </p>
          {report.missing.length ? (
            <p className="text-sm text-bad">
              No energy data for: {report.missing.join(', ')}. Try again later.
            </p>
          ) : null}
          <table className="w-full text-sm">
            <caption className="sr-only">Energy by roof plane</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col">Plane</th>
                <th scope="col" className="text-right">
                  Shade
                </th>
                <th scope="col" className="text-right">
                  kWh/yr
                </th>
              </tr>
            </thead>
            <tbody>
              {report.planes
                .filter((p) => p.panelCount > 0)
                .map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="font-normal">
                      {p.name} ({p.panelCount})
                    </th>
                    <td className="text-right tabular-nums">{p.shadingLossPct.toFixed(1)}%</td>
                    <td className="text-right tabular-nums">{n0(p.annualKwh)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <MonthlyChart report={report} />
          <details className="text-sm">
            <summary className="min-h-12 cursor-pointer py-3">Monthly numbers</summary>
            <table className="w-full">
              <caption className="sr-only">Monthly kWh</caption>
              <thead>
                <tr className="text-left text-muted">
                  <th scope="col">Month</th>
                  <th scope="col" className="text-right">
                    Solar
                  </th>
                  {report.usage ? (
                    <th scope="col" className="text-right">
                      Use
                    </th>
                  ) : null}
                  {report.selfUse ? (
                    <th scope="col" className="text-right">
                      Used
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {MONTHS.map((m, i) => (
                  <tr key={m}>
                    <th scope="row" className="font-normal">
                      {m}
                    </th>
                    <td className="text-right tabular-nums">{n0(report.monthlyKwh[i]!)}</td>
                    {report.usage ? (
                      <td className="text-right tabular-nums">{n0(report.usage.monthlyKwh[i]!)}</td>
                    ) : null}
                    {report.selfUse ? (
                      <td className="text-right tabular-nums">
                        {n0(report.selfUse.monthlySelfUsedKwh[i]!)}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          {report.selfUse ? (
            <p className="text-sm" data-testid="self-use">
              About {n0(report.selfUse.selfUsedKwh)} kWh a year (
              {report.selfUse.selfUsePct.toFixed(0)}% of production) is used in the daytime;{' '}
              {n0(report.selfUse.exportedKwh)} kWh goes to the grid. Solar covers about{' '}
              {report.selfUse.solarSharePct.toFixed(0)}% of the customer&apos;s use.
            </p>
          ) : (
            <p className="text-sm text-muted">
              {report.usage
                ? 'Add the daytime use share on the lead to estimate self-use.'
                : 'Add the monthly kWh and daytime use share on the lead to compare with the customer’s use.'}
            </p>
          )}
          {report.usage ? (
            <p className="text-xs text-muted">
              Customer use: the lead&apos;s average monthly kWh, the same every month.
            </p>
          ) : null}
          <label className="flex min-h-12 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={heatMap && !stale}
              disabled={stale}
              onChange={(e) => onHeatMap(e.target.checked)}
            />
            Show shading on panels
          </label>
          {heatMap && !stale ? (
            <ul className="flex flex-wrap gap-2 text-xs" aria-label="Shading legend">
              {(
                [
                  ['low', 'under 2%'],
                  ['some', '2–10%'],
                  ['high', '10% or more'],
                ] as const
              ).map(([b, t]) => (
                <li key={b} className="flex items-center gap-1">
                  <svg aria-hidden width="14" height="14">
                    <rect width="14" height="14" className={BUCKET_CLASS[b]} strokeWidth={2} />
                  </svg>
                  {t}
                </li>
              ))}
              <li>Each panel shows its loss.</li>
            </ul>
          ) : null}
          <div className="text-xs text-muted" data-testid="energy-sources">
            <p className="font-bold">Data sources</p>
            <ul className="list-disc pl-4">
              {report.sources.map((s) => (
                <li key={`${s.source}${s.dataset}`}>
                  Energy: {SOURCE_NAME[s.source]}, {s.dataset}
                  {s.stationDistanceM !== null
                    ? `, grid point ${(s.stationDistanceM / 1000).toFixed(1)} km away`
                    : ''}
                  , fetched{' '}
                  {new Date(s.fetchedAt).toLocaleDateString('en-PH', {
                    timeZone: 'Asia/Manila',
                    dateStyle: 'medium',
                  })}
                  .
                </li>
              ))}
              <li>System losses {report.lossesPct}% (soiling, wiring, mismatch, availability).</li>
              <li>
                Shading: obstruction heights you drew and the sun’s path; direct light only. String
                mismatch is not modelled, so real losses can be higher.
              </li>
            </ul>
          </div>
        </>
      ) : null}
    </section>
  );
}
