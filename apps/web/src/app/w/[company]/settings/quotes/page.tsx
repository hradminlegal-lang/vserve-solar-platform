import { WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { QuoteSettingsForm } from '@/components/quotes/quote-settings-form';
import { requireCompany } from '@/lib/companies/guard';
import { peso } from '@/lib/quotes/format';
import { getQuoteService } from '@/lib/quotes/service';

export const metadata = { title: 'Quote settings', robots: { index: false } };

export default async function QuoteSettingsPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/quotes`);
  const svc = getQuoteService()!;
  const [settings, prices] = await Promise.all([svc.settings(company.id), svc.prices(company.id)]);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/settings`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Company settings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Quote settings</h1>
      <p className="text-muted">
        VAT:{' '}
        {company.vatRegistered ? '12% is added (VAT-registered)' : 'not added (not VAT-registered)'}
        . Default margin:{' '}
        {company.defaultMarginPct === null ? 'not set' : `${company.defaultMarginPct}%`}. Change
        both in{' '}
        <Link href={`/w/${slug}/settings`} className="underline underline-offset-4">
          company details
        </Link>
        .
      </p>
      {!manager ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change quote settings.
        </WarningBanner>
      ) : null}
      <QuoteSettingsForm slug={slug} settings={settings} canEdit={manager} />
      <section aria-labelledby="prices" className="flex flex-col gap-2">
        <h2 id="prices" className="text-lg font-bold">
          Your costs
        </h2>
        <p className="text-sm text-muted">
          Saved from the costs you type in quotes. Customers never see them.
        </p>
        {prices.size === 0 ? (
          <p className="text-sm text-muted">No costs yet.</p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Your costs</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col">Item</th>
                <th scope="col" className="text-right">
                  Cost per unit
                </th>
              </tr>
            </thead>
            <tbody>
              {[...prices.values()].map((p) => (
                <tr key={p.matchKey}>
                  <th scope="row" className="font-normal">
                    {p.item}
                  </th>
                  <td className="text-right tabular-nums">
                    {peso(p.unitCostCentavos, true)} / {p.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
