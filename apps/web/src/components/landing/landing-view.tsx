import { Card, formatNumber, formatPhp, ResultCard } from '@vserve/ui';
import Image from 'next/image';
import { ACCENT_CLASSES } from '@/lib/landing/content';
import type { PublicPage } from '@/lib/landing/types';
import { defaultsFor, runCalculator } from '@/lib/calculators';
import { formatAsOf, loadCalcSettings } from '@/lib/settings';
import { PublicLeadForm } from './public-lead-form';

const LEVEL: Record<string, string> = {
  basic: 'Registered business on VServe Solar',
  verified: 'Verified on VServe Solar',
  pro: 'Pro, verified on VServe Solar',
};

/** Bill estimate from the shared calculator engine, with defaults from the settings table. */
async function BillEstimate({
  bill,
  slug,
  preview,
}: {
  bill: number | null;
  slug: string;
  preview: boolean;
}) {
  const settings = await loadCalcSettings();
  const run =
    bill && bill > 0
      ? runCalculator('bill', { ...defaultsFor('bill', settings), bill }, settings)
      : null;
  const r = run?.kind === 'bill' ? run.result : null;
  return (
    <Card as="section" className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">Quick estimate</h2>
      <form
        method="get"
        action={preview ? undefined : `/${slug}/get-solar`}
        className="flex flex-wrap items-end gap-2"
        aria-label="Quick estimate"
      >
        <label className="flex flex-col gap-1 text-sm text-muted">
          Monthly electric bill (₱)
          <input
            name="bill"
            type="number"
            min="0"
            step="any"
            defaultValue={bill ?? ''}
            className="min-h-12 w-40 rounded-lg border border-line bg-bg px-3 text-base text-ink"
          />
        </label>
        <button
          type="submit"
          className="min-h-12 rounded-[10px] border border-line bg-surface px-4 font-bold"
        >
          Estimate
        </button>
      </form>
      {r && r.panels > 0 ? (
        <>
          <ResultCard
            highlight
            value={`${formatNumber(r.kwp, 1)} kWp system`}
            label={`${r.panels} panels`}
            explanation={`Saves about ${formatPhp(r.savingsPhp)} a month. Typical price ${formatPhp(r.priceLow)}–${formatPhp(r.priceHigh)}.`}
          />
          <p className="text-xs text-muted">
            Estimate from the VServe Solar calculator, with prices and rates as of{' '}
            {formatAsOf(settings.asOf)}. The company confirms the final size and price after a site
            visit.
          </p>
        </>
      ) : null}
    </Card>
  );
}

export async function LandingView({
  slug,
  page,
  utm,
  bill,
  preview = false,
}: {
  slug: string;
  page: PublicPage;
  utm: Record<string, string>;
  bill: number | null;
  preview?: boolean;
}) {
  const c = page.content;
  const testimonials = c.testimonials.length ? (
    <section className="flex flex-col gap-3" aria-labelledby="stories">
      <h2 id="stories" className="text-lg font-bold">
        What customers say
      </h2>
      <ul className="flex flex-col gap-3">
        {c.testimonials.map((t) => (
          <li key={t.name + t.quote}>
            <Card as="article">
              <blockquote className="text-lg">“{t.quote}”</blockquote>
              <p className="mt-2 text-sm text-muted">
                {t.name}
                {t.place ? `, ${t.place}` : ''}
              </p>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Shared by {page.companyName}.</p>
    </section>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <header className={`rounded-[14px] p-5 ${ACCENT_CLASSES[c.accent]}`}>
        <div className="flex items-center gap-3">
          {page.logoUrl ? (
            <Image
              src={page.logoUrl}
              alt=""
              width={40}
              height={40}
              className="size-10 rounded-full bg-surface object-contain"
            />
          ) : null}
          <p className="font-bold">{page.companyName}</p>
        </div>
        <h1 className="mt-4 font-display text-3xl font-extrabold">{c.headline}</h1>
        <p className="mt-2 text-lg">{c.subhead}</p>
        {LEVEL[page.verificationLevel] ? (
          <p className="mt-3 text-sm font-bold">✓ {LEVEL[page.verificationLevel]}</p>
        ) : null}
      </header>
      {page.heroUrl ? (
        <Image
          src={page.heroUrl}
          alt={`Solar installation by ${page.companyName}`}
          width={1200}
          height={640}
          sizes="(max-width: 640px) 100vw, 576px"
          unoptimized={page.heroUrl.startsWith('data:')}
          className="max-h-80 w-full rounded-[14px] object-cover"
        />
      ) : null}

      {page.template === 'testimonial' ? testimonials : null}
      {page.template === 'bill' ? <BillEstimate bill={bill} slug={slug} preview={preview} /> : null}
      {page.template === 'roof' ? (
        <Card as="section" className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">How the roof check works</h2>
          <ol className="list-decimal pl-5">
            <li>Tell us your city and barangay below.</li>
            <li>We look at your roof on satellite photos: its size, direction and shade.</li>
            <li>We send you a free estimate, then visit to confirm.</li>
          </ol>
        </Card>
      ) : null}

      <Card as="section" className="flex flex-col gap-3">
        <h2 id="estimate" className="text-lg font-bold">
          {c.cta}
        </h2>
        {preview ? (
          <p className="text-sm text-muted">The form appears here on the live page.</p>
        ) : (
          <PublicLeadForm
            slug={slug}
            companyName={page.companyName}
            cta={c.cta}
            utm={utm}
            bill={bill ? String(bill) : ''}
            askAddress={page.template === 'roof'}
          />
        )}
      </Card>

      {page.template !== 'testimonial' ? testimonials : null}
    </div>
  );
}
