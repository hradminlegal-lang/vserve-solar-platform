import { Card, EmptyState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { LandingEditor } from '@/components/landing/landing-editor';
import { LandingView } from '@/components/landing/landing-view';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';
import { getLandingService } from '@/lib/landing';
import { siteUrl } from '@/lib/seo';

export const metadata = { title: 'Landing page', robots: { index: false } };

/** Landing page builder: 3 templates, text, photo, colours, stories, SEO, publish. */
export default async function LandingPageEditor({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="font-display text-2xl font-extrabold">Landing page</h1>
        <EmptyState
          title="Sample workspace"
          body="Create a company to build your own landing page."
        />
      </div>
    );
  }
  const { company } = await requireCompany(slug, `/w/${slug}/landing`);
  const name = company.tradeName ?? company.legalName;
  const page = await getLandingService()!.get(company.id, name);
  const manager = company.myRole === 'owner' || company.myRole === 'admin';
  const url = `${siteUrl()}/${slug}/get-solar`;

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Landing page</h1>
      <p className="text-muted">
        Your page is at{' '}
        {page.published ? (
          <Link href={`/${slug}/get-solar`} className="font-bold underline underline-offset-4">
            {url}
          </Link>
        ) : (
          <strong>{url}</strong>
        )}
        . {page.published ? 'It is published.' : 'It is a draft; only your team sees the preview.'}{' '}
        Add <code>?utm_campaign=your-campaign</code> to ad links so leads join the campaign.
      </p>
      {!manager ? (
        <WarningBanner title="View only">
          Only the owner or an admin can change the landing page.
        </WarningBanner>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        {manager ? (
          <Card>
            <LandingEditor
              slug={slug}
              template={page.template}
              content={page.content}
              published={page.published}
              heroUrl={page.heroUrl}
            />
          </Card>
        ) : null}
        <section aria-labelledby="preview" className="flex flex-col gap-2">
          <h2 id="preview" className="text-lg font-bold">
            Preview
          </h2>
          <div className="rounded-[14px] border border-line p-3">
            <LandingView
              slug={slug}
              page={{
                companyId: company.id,
                companyName: name,
                logoUrl: null,
                verificationLevel: company.verificationLevel,
                template: page.template,
                content: page.content,
                heroUrl: page.heroUrl,
              }}
              utm={{}}
              bill={null}
              preview
            />
          </div>
        </section>
      </div>
    </div>
  );
}
