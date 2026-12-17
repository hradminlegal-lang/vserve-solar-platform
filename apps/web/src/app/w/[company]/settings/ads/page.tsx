import { Card, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { FieldMapForm, GoogleKeyForm, MetaPageForm } from '@/components/ads/ad-forms';
import { formatFieldMap } from '@/lib/ads/field-map';
import { getAdsService } from '@/lib/ads/service';
import { requireCompany } from '@/lib/companies/guard';

export const metadata = { title: 'Ad lead forms', robots: { index: false } };

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-PH', {
        timeZone: 'Asia/Manila',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'none yet';

/** Connect Meta Lead Ads and Google Ads lead forms so their leads land in the pipeline. */
export default async function AdsSettingsPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/ads`);
  const s = await getAdsService()!.status(company.id);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  const fn = process.env.NEXT_PUBLIC_SUPABASE_URL
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1`
    : 'https://<supabase-project>/functions/v1';

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/settings`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Company settings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Ad lead forms</h1>
      <p className="text-muted">
        Leads from Facebook, Instagram and Google lead forms go straight to your pipeline. Each lead
        is added once, even if the platform sends it twice. {s.leads30d} ad leads in the last 30
        days.
      </p>
      {!manager ? (
        <WarningBanner title="View only">Only the owner or an admin can connect ads.</WarningBanner>
      ) : null}

      <Card as="section" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Google Ads lead forms</h2>
        <p className="text-sm">
          {s.google ? `Connected. Last lead: ${when(s.google.lastLeadAt)}.` : 'Not connected.'} In
          Google Ads, open the lead form, choose “Webhook integration”, then paste the URL and key
          from here. Send a test lead to check.
        </p>
        {manager ? (
          <GoogleKeyForm
            slug={slug}
            connected={Boolean(s.google)}
            webhookUrl={`${fn}/google-leads`}
          />
        ) : null}
        {manager && s.google ? (
          <FieldMapForm
            slug={slug}
            provider="google"
            label="Google field mapping"
            text={formatFieldMap(s.google.fieldMap)}
          />
        ) : null}
      </Card>

      <Card as="section" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Facebook and Instagram lead ads</h2>
        <p className="text-sm">
          {s.meta
            ? `Page ${s.meta.pageId}. Token ${s.meta.tokenSavedAt ? `saved ${when(s.meta.tokenSavedAt)}` : 'not saved yet'}. Last lead: ${when(s.meta.lastLeadAt)}.`
            : 'Not connected.'}
        </p>
        <WarningBanner title="Waiting for Meta approval">
          VServe Solar&rsquo;s Meta app needs Meta&rsquo;s review before it can read leads. Until
          then you can save your Page here; leads start arriving once the review is approved.
        </WarningBanner>
        {manager ? <MetaPageForm slug={slug} pageId={s.meta?.pageId ?? null} /> : null}
        {manager && s.meta ? (
          <FieldMapForm
            slug={slug}
            provider="meta"
            label="Facebook field mapping"
            text={formatFieldMap(s.meta.fieldMap)}
          />
        ) : null}
      </Card>
    </div>
  );
}
