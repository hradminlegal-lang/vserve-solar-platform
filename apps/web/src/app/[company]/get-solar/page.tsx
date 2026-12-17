import { WarningBanner } from '@vserve/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { LandingView } from '@/components/landing/landing-view';
import { utmFrom } from '@/lib/landing/content';
import { getLandingService } from '@/lib/landing';
import { siteUrl } from '@/lib/seo';

type SP = Record<string, string | string[] | undefined>;
const load = cache(
  async (slug: string) =>
    (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ? getLandingService()?.publicPage(slug) : null) ?? null,
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ company: string }>;
}): Promise<Metadata> {
  const { company } = await params;
  const page = await load(company);
  if (!page) return { title: 'Page not found' };
  const url = `${siteUrl()}/${company}/get-solar`;
  return {
    title: { absolute: page.content.seoTitle },
    description: page.content.seoDescription,
    alternates: { canonical: url },
    openGraph: {
      title: page.content.seoTitle,
      description: page.content.seoDescription,
      url,
      images: page.heroUrl?.startsWith('http') ? [page.heroUrl] : undefined,
    },
  };
}

/** A company's landing page (docs/sales-pipeline.md "Company landing page"). */
export default async function GetSolarPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<SP>;
}) {
  const { company: slug } = await params;
  const sp = await searchParams;
  const page = await load(slug);
  if (!page) notFound();
  const billRaw = Array.isArray(sp.bill) ? sp.bill[0] : sp.bill;
  const bill =
    billRaw && Number(billRaw) > 0 && Number(billRaw) <= 1_000_000 ? Number(billRaw) : null;

  return (
    <main id="main" className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-6">
      {sp.sent ? (
        <WarningBanner
          tone="good"
          title={`Thank you. ${page.companyName} will contact you about your estimate.`}
        />
      ) : null}
      <LandingView slug={slug} page={page} utm={utmFrom(sp)} bill={bill} />
      <footer className="border-t border-line pt-4 text-sm text-muted">
        Page by {page.companyName} on{' '}
        <Link href="/" className="underline underline-offset-4">
          VServe Solar
        </Link>
        .{' '}
        <Link href="/privacy" className="underline underline-offset-4">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
