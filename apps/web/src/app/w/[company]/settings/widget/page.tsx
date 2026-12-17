import { Card, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { WidgetSettingsForm } from '@/components/widget/widget-settings-form';
import { requireCompany } from '@/lib/companies/guard';
import { siteUrl } from '@/lib/seo';
import { getWidgetService } from '@/lib/widget/service';

export const metadata = { title: 'Website widget', robots: { index: false } };

/** Embeddable calculator widget: allowed websites and the code to paste. */
export default async function WidgetSettingsPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/widget`);
  const w = await getWidgetService()!.get(company.id);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  const code = `<script src="${siteUrl()}/widget.js" data-company="${slug}" async></script>`;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link
        href={`/w/${slug}/settings`}
        className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
      >
        ← Company settings
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Website widget</h1>
      <p className="text-muted">
        Put a solar calculator and contact form on your own website. Leads go to your pipeline as
        “Website widget”.
      </p>
      {!manager ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change the widget.
        </WarningBanner>
      ) : null}
      {manager ? (
        <Card>
          <WidgetSettingsForm slug={slug} enabled={w.enabled} origins={w.origins} />
        </Card>
      ) : null}
      <Card as="section" className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">Code for your website</h2>
        <p className="text-sm text-muted">
          Paste this where the widget should appear. Your web developer can do this in a minute.
        </p>
        <pre
          className="overflow-x-auto rounded-[10px] bg-sunken p-3 text-sm"
          tabIndex={0}
          aria-label="Widget code"
        >
          <code>{code}</code>
        </pre>
      </Card>
    </div>
  );
}
