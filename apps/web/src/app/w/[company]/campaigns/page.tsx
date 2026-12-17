import { Card, EmptyState, formatCentavos, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { NewCampaignForm, SpendForm } from '@/components/crm/campaign-forms';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getCampaignService } from '@/lib/crm';
import { CHANNEL_LABELS } from '@/lib/crm/campaign-types';

export const metadata = { title: 'Campaigns', robots: { index: false } };

const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00+08:00`).toLocaleDateString('en-PH', {
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  });
const date = (d: string) =>
  new Date(`${d}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    dateStyle: 'medium',
    timeZone: 'Asia/Manila',
  });

/** Campaigns and their monthly ad spend (docs/sales-pipeline.md). */
export default async function CampaignsPage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Campaigns</h1>
        <EmptyState
          title="Sample workspace"
          body="Create a company to track your own campaigns and ad spend."
        />
      </div>
    );
  }
  const { company } = await requireCompany(slug, `/w/${slug}/campaigns`);
  const campaigns = await getCampaignService()!.list(company.id);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  const thisMonth = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Campaigns</h1>
      <p className="text-muted">
        Enter what you spend each month.{' '}
        <Link href={`/w/${slug}/reports`} className="underline underline-offset-4">
          Reports
        </Link>{' '}
        then show the cost per lead, per site survey and per won project.
      </p>
      <p>
        <Link
          href={`/w/${slug}/landing`}
          className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
        >
          Edit your landing page
        </Link>
      </p>
      {!manager ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change campaigns.
        </WarningBanner>
      ) : null}

      {campaigns.length === 0 ? (
        <EmptyState
          title="No campaigns yet"
          body="Add the ads, flyers or events you are running."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {campaigns.map((c) => {
            const months = Object.entries(c.spend).sort(([a], [b]) => b.localeCompare(a));
            const total = months.reduce((a, [, v]) => a + v, 0);
            return (
              <li key={c.id}>
                <Card as="article" className="flex flex-col gap-3">
                  <div>
                    <h2 className="text-lg font-bold">{c.name}</h2>
                    <p className="text-sm text-muted">
                      {CHANNEL_LABELS[c.channel]}
                      {c.utmCampaign ? ` · utm_campaign=${c.utmCampaign}` : ''}
                      {c.startsOn ? ` · from ${date(c.startsOn)}` : ''}
                      {c.endsOn ? ` to ${date(c.endsOn)}` : ''}
                    </p>
                  </div>
                  {months.length ? (
                    <table className="w-full text-left tabular-nums">
                      <caption className="sr-only">Spend by month for {c.name}</caption>
                      <thead>
                        <tr className="border-b border-line text-sm text-muted">
                          <th scope="col" className="py-1">
                            Month
                          </th>
                          <th scope="col" className="py-1 text-right">
                            Spent
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {months.map(([m, v]) => (
                          <tr key={m} className="border-b border-line">
                            <th scope="row" className="py-1 font-normal">
                              {monthLabel(m)}
                            </th>
                            <td className="py-1 text-right">{formatCentavos(v)}</td>
                          </tr>
                        ))}
                        <tr>
                          <th scope="row" className="py-1">
                            Total
                          </th>
                          <td className="py-1 text-right font-bold">{formatCentavos(total)}</td>
                        </tr>
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-sm text-muted">No spend entered yet.</p>
                  )}
                  {manager ? (
                    <SpendForm
                      slug={slug}
                      companyId={company.id}
                      campaignId={c.id}
                      name={c.name}
                      month={thisMonth}
                    />
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {manager ? (
        <Card as="section">
          <h2 className="mb-3 text-lg font-bold">New campaign</h2>
          <NewCampaignForm slug={slug} companyId={company.id} />
        </Card>
      ) : null}
    </div>
  );
}
