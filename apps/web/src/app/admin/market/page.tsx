import { Card, EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { TakeDownForm } from '@/components/board/forms';
import { getBoardService } from '@/lib/board/service';
import { POST_LABEL } from '@/lib/board/types';
import { manilaTime } from '@/lib/services/format';

export const metadata = { title: 'Marketplace posts' };
export const dynamic = 'force-dynamic';

/** Posts and photos show at once. Staff take down what breaks the rules. */
export default async function MarketAdminPage() {
  const svc = getBoardService();
  if (!svc) return <ErrorState body="The marketplace is not switched on." />;
  const [posts, photos] = await Promise.all([svc.staffPosts(), svc.staffPhotos()]);
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="posts-h" className="flex flex-col gap-3">
        <h1 id="posts-h" className="font-display text-2xl">
          Open posts: {posts.length}
        </h1>
        <p className="max-w-prose text-muted">
          Take a post down when it asks for something unsafe or illegal, is an advert, or offers a
          full-time job. The person who posted reads your reason.
        </p>
        {posts.length ? (
          posts.map((p) => (
            <Card key={p.id} className="flex flex-col gap-2">
              <h2 className="font-bold">
                <Link href={`/market/${p.id}`} className="underline underline-offset-4">
                  {POST_LABEL[p.service]} in {p.city}
                </Link>
              </h2>
              <p className="text-sm text-muted">
                {p.by}, {manilaTime(p.createdAt)}
              </p>
              <p className="whitespace-pre-line">{p.details}</p>
              <TakeDownForm
                hidden={{ post: p.id }}
                label={`Take down ${POST_LABEL[p.service]} in ${p.city}`}
              />
            </Card>
          ))
        ) : (
          <EmptyState title="No open posts" body="New job and repair posts show here." />
        )}
      </section>
      <section aria-labelledby="photos-h" className="flex flex-col gap-3">
        <h2 id="photos-h" className="font-display text-2xl">
          Company photos: {photos.length}
        </h2>
        {photos.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((f) => (
              <li key={f.id}>
                <Card className="flex flex-col gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- uploaded by a company */}
                  <img
                    src={f.url}
                    alt={f.caption}
                    loading="lazy"
                    className="aspect-[4/3] w-full rounded-lg object-cover"
                  />
                  <p>
                    <strong>{f.company}</strong>: {f.caption}
                  </p>
                  <TakeDownForm hidden={{ photo: f.id }} label={`Take down photo: ${f.caption}`} />
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No photos" body="Photos that companies add show here." />
        )}
      </section>
    </div>
  );
}
