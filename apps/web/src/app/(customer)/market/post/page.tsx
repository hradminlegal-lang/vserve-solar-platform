import { EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { PostForm } from '@/components/board/forms';
import { getBoardService } from '@/lib/board/service';
import { POST_SERVICES, type PostService } from '@/lib/board/types';
import { requireSignedIn } from '@/lib/companies/guard';
import { getRequestService } from '@/lib/requests/service';
import { visitRange } from '@/lib/services/format';

export const metadata = { title: 'Post in the marketplace', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function PostPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string; company?: string }>;
}) {
  const sp = await searchParams;
  const service = POST_SERVICES.find((s) => s === sp.service) as PostService | undefined;
  const slug = /^[a-z0-9-]{1,80}$/.test(sp.company ?? '') ? sp.company : undefined;
  const { account, companies } = await requireSignedIn(
    `/market/post?${new URLSearchParams({ ...(service ? { service } : {}), ...(slug ? { company: slug } : {}) })}`,
  );
  if (!getBoardService()) return <ErrorState body="The marketplace is not switched on yet." />;
  const company = slug
    ? (await companies.myCompanies()).find(
        (c) => c.slug === slug && (c.role === 'owner' || c.role === 'admin'),
      )
    : undefined;
  if (slug && !company)
    return (
      <EmptyState
        title="You cannot post for this company"
        body="Only the company owner or an admin can post a job."
      />
    );
  if (company && (await companies.bySlug(company.slug))?.verificationLevel === 'unverified')
    return (
      <EmptyState
        title="VServe checks your company first"
        body="Upload your company’s papers. When VServe has checked them, you can post jobs."
        action={
          <Link
            href={`/w/${company.slug}/settings`}
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            Upload papers
          </Link>
        }
      />
    );
  const city = company ? '' : ((await getRequestService()?.solarProfile())?.city ?? '');
  const { min, max } = visitRange();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-3xl sm:text-4xl">
        {company ? 'Post a job' : 'Ask technicians for a price'}
      </h1>
      {company ? <p className="font-bold">For {company.name}</p> : null}
      <p className="text-muted">
        {company
          ? 'Every technician can see it at once. You see their profiles and pick. You pay only after you pick.'
          : 'Up to 5 checked technicians send you a price. You pick one and pay only then. It is free to ask.'}
      </p>
      <PostForm
        service={service}
        company={company ? { id: company.id, name: company.name } : undefined}
        phone={account.phone ? `0${account.phone.slice(3)}` : ''}
        city={city}
        minDate={min}
        maxDate={max}
      />
      {company ? null : (
        <p>
          Only need cleaning? It has fixed prices.{' '}
          <Link
            href="/services/book?service=cleaning"
            className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
          >
            Book cleaning
          </Link>
        </p>
      )}
    </div>
  );
}
