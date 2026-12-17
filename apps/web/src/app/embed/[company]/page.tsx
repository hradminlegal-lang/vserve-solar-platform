import { Card, formatNumber, formatPhp, WarningBanner } from '@vserve/ui';
import { headers } from 'next/headers';
import Link from 'next/link';
import { ReportHeight, WidgetForm } from '@/components/widget/widget-form';
import { defaultsFor, runCalculator } from '@/lib/calculators';
import { formatAsOf, loadCalcSettings } from '@/lib/settings';
import { embedderOrigin, widgetToken } from '@/lib/widget/origin';
import { getWidgetService } from '@/lib/widget/service';

export const metadata = { title: 'Solar estimate', robots: { index: false } };
export const dynamic = 'force-dynamic';

/**
 * The calculator widget, shown inside an iframe on a company's own website. It works only when
 * the page embedding it is on one of the company's allowed websites.
 */
export default async function EmbedPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { company: slug } = await params;
  const sp = await searchParams;
  const widget = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
    ? await getWidgetService()?.publicWidget(slug)
    : null;
  const h = await headers();
  // Inside the widget, the Referer is the page that embeds it (or this page, after the estimate reloads).
  const here = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
  const from = embedderOrigin(h);
  // A missing Referer is refused; ?p= is trusted only on reloads from inside the widget itself.
  const parent = !from
    ? null
    : from !== here
      ? from
      : sp.p && widget?.origins.includes(sp.p)
        ? sp.p
        : null;

  if (!widget || !parent || !widget.origins.includes(parent)) {
    return (
      <main id="main" className="p-3">
        <WarningBanner title="This widget is not set up for this website.">
          The company can add this website in its VServe Solar settings.
        </WarningBanner>
      </main>
    );
  }

  const secret = process.env.LEAD_IP_SALT ?? 'local-development-only';
  const settings = await loadCalcSettings();
  const bill =
    sp.bill && Number(sp.bill) > 0 && Number(sp.bill) <= 1_000_000 ? Number(sp.bill) : null;
  const run = bill
    ? runCalculator('bill', { ...defaultsFor('bill', settings), bill }, settings)
    : null;
  const r = run?.kind === 'bill' && run.result.panels > 0 ? run.result : null;

  return (
    <main id="main" className="flex flex-col gap-3 p-3">
      <ReportHeight parentOrigin={parent} />
      <h1 className="font-display text-xl font-extrabold">
        Solar estimate from {widget.companyName}
      </h1>
      <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Quick estimate">
        <input type="hidden" name="p" value={parent} />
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
      {r ? (
        <Card>
          <p className="font-bold">
            About {formatNumber(r.kwp, 1)} kWp ({r.panels} panels), saving about{' '}
            {formatPhp(r.savingsPhp)} a month.
          </p>
          <p className="text-sm">
            Typical price {formatPhp(r.priceLow)}–{formatPhp(r.priceHigh)}.
          </p>
          <p className="mt-1 text-xs text-muted">
            Prices and rates as of {formatAsOf(settings.asOf)}. Final price after a site visit.
          </p>
        </Card>
      ) : null}
      <WidgetForm
        slug={slug}
        token={widgetToken(slug, parent, secret)}
        companyName={widget.companyName}
        bill={bill ? String(bill) : ''}
      />
      <p className="text-xs text-muted">
        By{' '}
        <Link href="/" target="_blank" className="underline underline-offset-4">
          VServe Solar
        </Link>
        .{' '}
        <Link href="/privacy" target="_blank" className="underline underline-offset-4">
          Privacy
        </Link>
      </p>
    </main>
  );
}
