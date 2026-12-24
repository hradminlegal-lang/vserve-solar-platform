import { Card, EmptyState, ErrorState, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { PhotoForm, ProfileForm } from '@/components/board/forms';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { deletePhotoAction } from '@/lib/board/actions';
import { getBoardService } from '@/lib/board/service';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';

export const metadata = { title: 'Public profile', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** What customers read about this company in the marketplace. */
export default async function ProfilePage({ params }: { params: Promise<{ company: string }> }) {
  const { company: slug } = await params;
  if (slug === DEMO_SLUG)
    return <EmptyState title="Sample workspace" body="Create a company to have a profile." />;
  const { company } = await requireCompany(slug, `/w/${slug}/settings/profile`);
  const svc = getBoardService();
  if (!svc) return <ErrorState body="The marketplace is not switched on yet." />;
  if (company.myRole !== 'owner' && company.myRole !== 'admin')
    return <EmptyState title="Public profile" body="Only the owner or an admin can change it." />;
  const p = await svc.profile(company.id);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Public profile</h1>
      <p className="text-muted">
        Customers read this in the marketplace. Your city list and logo are in{' '}
        <Link href={`/w/${slug}/settings`} className="underline underline-offset-4">
          Settings
        </Link>
        . Stars come only from customers.
      </p>
      {company.verificationLevel === 'unverified' ? (
        <WarningBanner title="Your profile shows after VServe checks your papers." />
      ) : (
        <Link
          href={`/companies/${slug}`}
          className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
        >
          See it as a customer
        </Link>
      )}
      <Card className="flex flex-col gap-3">
        <ProfileForm
          company={slug}
          companyId={company.id}
          about={p.about}
          serves={p.serves}
          installs={company.type !== 'distributor'}
        />
      </Card>
      <Card className="flex flex-col gap-4">
        <h2 className="font-bold">Photos of finished work ({p.photos.length} of 12)</h2>
        <p className="text-sm text-muted">
          Use only photos you took, and ask the customer first. VServe takes down photos that are
          not yours.
        </p>
        {p.photos.length ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {p.photos.map((f) => (
              <li key={f.id} className="flex flex-col gap-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- uploaded by the company */}
                <img
                  src={f.url}
                  alt={f.caption}
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-xl object-cover"
                />
                <p>{f.caption}</p>
                <ActionForm
                  action={deletePhotoAction}
                  hidden={{ photo: f.id, company: slug }}
                  label={`Remove photo: ${f.caption}`}
                >
                  <SubmitButton variant="ghost" aria-label={`Remove photo: ${f.caption}`}>
                    Remove
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : null}
        {p.photos.length < 12 ? <PhotoForm company={slug} companyId={company.id} /> : null}
      </Card>
    </div>
  );
}
