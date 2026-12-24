import { Select } from '@vserve/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalcForm } from '@/components/calculator/calc-form';
import { InputErrors, NumberFields } from '@/components/calculator/fields';
import { PersonLabels } from '@/components/site/tools-board';
import { getterFrom, parseFields } from '@/lib/calculators';
import { loadReferralRates, type QuickResult, quickTool } from '@/lib/quick-tools';
import { getMarketService } from '@/lib/services/service';
import { formatAsOf, loadCalcSettings } from '@/lib/settings';
import { sortedFor, toolHref, TOOLS } from '@/lib/tools';

type P = {
  params: Promise<{ tool: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
const TONE = {
  good: 'bg-good-soft',
  ask: 'bg-sun-soft',
  bad: 'bg-bad-soft',
} satisfies Record<QuickResult['tone'], string>;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { tool } = await params;
  const t = quickTool(tool);
  return t
    ? { title: t.name, description: t.description, alternates: { canonical: `/tools/${tool}` } }
    : {};
}

/** One-question calculators. The server works everything out from the address. */
export default async function QuickToolPage({ params, searchParams }: P) {
  const { tool } = await params;
  const t = quickTool(tool);
  if (!t) notFound();
  const [settings, referral, cleaning, sp] = await Promise.all([
    loadCalcSettings(),
    loadReferralRates(),
    getMarketService()?.priceTable() ?? [],
    searchParams,
  ]);
  const ctx = { settings, referral, cleaning };
  const get = getterFrom(sp);
  const parsed = parseFields(t.fields, t.defaults(ctx), get);
  for (const f of t.fields)
    if (f.options && !f.options.includes(parsed.values[f.key]!))
      parsed.values[f.key] = t.defaults(ctx)[f.key]!;
  const r = t.run(parsed.values, ctx);
  const me = TOOLS.find((x) => toolHref(x) === `/tools/${tool}`)!;
  const more = sortedFor(me.who[0]!)
    .filter((x) => x.id !== me.id && 'href' in x.to && /^\/(tools|calculators)\//.test(x.to.href))
    .slice(0, 4);
  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/tools"
        className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
      >
        All tools
      </Link>
      <header className="flex flex-col gap-3">
        <h1 className="max-w-3xl font-display text-4xl leading-tight">{t.question}</h1>
        <p className="max-w-[62ch] text-lg text-muted">{t.description}</p>
        <PersonLabels who={me.who} />
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        <section
          aria-labelledby="in-h"
          className="rounded-2xl border border-line bg-surface p-4 sm:p-5"
        >
          <h2 id="in-h" className="pb-3 font-display text-2xl">
            Your numbers
          </h2>
          <CalcForm action={`/tools/${tool}`}>
            <NumberFields fields={t.fields.filter((f) => !f.options)} parsed={parsed} raw={get} />
            {t.fields
              .filter((f) => f.options)
              .map((f) => (
                <Select
                  key={f.key}
                  name={f.key}
                  label={f.label}
                  defaultValue={String(parsed.values[f.key])}
                  options={f.options!.map((o) => ({ value: String(o), label: `${o} mm²` }))}
                />
              ))}
          </CalcForm>
        </section>
        <section aria-labelledby="out-h" aria-live="polite" className="flex flex-col gap-4">
          <h2 id="out-h" className="sr-only">
            Result
          </h2>
          <InputErrors parsed={parsed} />
          <div className={`rounded-3xl p-5 sm:p-7 ${TONE[r.tone]}`}>
            <p
              data-testid="quick-result"
              className="font-display text-5xl leading-none tabular-nums sm:text-6xl"
            >
              {r.big}
            </p>
            <p className="pt-2 text-lg">{r.caption}</p>
          </div>
          {r.roof?.panels ? <RoofDrawing r={r.roof} /> : null}
          {r.rows.length ? (
            <dl>
              {r.rows.map(([k, v]) => (
                <div
                  key={k}
                  className="flex justify-between gap-4 border-t border-line py-3 last:border-b"
                >
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right font-bold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p>
            <strong>Good to know:</strong> {r.say}
          </p>
          <div className="text-sm text-muted">
            <h3 className="font-bold text-ink">How we worked this out</h3>
            <ul className="list-disc pl-5">
              {t.how(ctx).map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
            <p className="pt-2">
              {t.engineering
                ? 'Design estimate. Final design verified on site and signed by a licensed engineer.'
                : `Estimate only. Defaults checked ${formatAsOf(settings.asOf)}.`}
            </p>
          </div>
        </section>
      </div>
      <nav aria-labelledby="more-h" className="flex flex-col gap-2 pt-4">
        <h2 id="more-h" className="font-display text-2xl">
          Use next
        </h2>
        <ul className="flex flex-wrap gap-3">
          {more.map((x) => (
            <li key={x.id}>
              <Link
                href={toolHref(x)}
                className="inline-flex min-h-12 items-center rounded-[14px] border-2 border-navy-muted px-4 font-bold"
              >
                {x.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/** The roof side to scale, with the panels in place. */
function RoofDrawing({ r }: { r: NonNullable<QuickResult['roof']> }) {
  const gap = 0.02;
  const [pw, ph] = r.orientation === 'landscape' ? [2.382, 1.134] : [1.134, 2.382];
  const x0 = (r.widthM - (r.cols * (pw + gap) - gap)) / 2;
  const y0 = (r.heightM - (r.rows * (ph + gap) - gap)) / 2;
  // Very long roofs would draw thousands of shapes; the numbers above are enough there.
  if (r.panels > 400) return null;
  return (
    <svg
      viewBox={`-0.1 -0.1 ${r.widthM + 0.2} ${r.heightM + 0.2}`}
      role="img"
      aria-label={`Roof side ${r.widthM} by ${r.heightM} metres with ${r.panels} panels in ${r.rows} rows of ${r.cols}`}
      className="max-h-80 w-full"
    >
      <rect width={r.widthM} height={r.heightM} rx="0.08" fill="var(--vs-sunken)" />
      <rect
        x={r.setbackM}
        y={r.setbackM}
        width={Math.max(0, r.widthM - 2 * r.setbackM)}
        height={Math.max(0, r.heightM - 2 * r.setbackM)}
        fill="none"
        stroke="var(--vs-muted)"
        strokeWidth="0.03"
        strokeDasharray="0.15 0.1"
      />
      {Array.from({ length: r.rows * r.cols }, (_, i) => (
        <rect
          key={i}
          x={x0 + (i % r.cols) * (pw + gap)}
          y={y0 + Math.floor(i / r.cols) * (ph + gap)}
          width={pw}
          height={ph}
          rx="0.03"
          className="fill-info"
        />
      ))}
    </svg>
  );
}
