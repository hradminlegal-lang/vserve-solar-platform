import { Card, EmptyState, formatCentavos } from '@vserve/ui';
import Link from 'next/link';
import { getBoardService } from '@/lib/board/service';
import { postDates, postTitle } from '@/lib/board/types';
import { requireSignedIn } from '@/lib/companies/guard';
import { manilaDate } from '@/lib/services/format';
import { getMarketService } from '@/lib/services/service';
import { SERVICE_LABEL, STATUS_TEXT } from '@/lib/services/types';

export const metadata = { title: 'My bookings', robots: { index: false } };

export default async function MyBookingsPage() {
  await requireSignedIn('/me/bookings');
  const [bookings, posts] = await Promise.all([
    getMarketService()?.myBookings(),
    getBoardService()?.myPosts(null),
  ]);
  const list = bookings ?? [];
  const open = (posts ?? []).filter((p) => p.status === 'open' && p.placesLeft > 0);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">My bookings</h1>
      {open.length ? (
        <section aria-labelledby="posts-h" className="flex flex-col gap-2">
          <h2 id="posts-h" className="font-bold">
            Waiting for prices
          </h2>
          <ul className="flex flex-col gap-2">
            {open.map((p) => (
              <li key={p.id}>
                <Card className="flex flex-col gap-1">
                  <Link
                    href={`/market/${p.id}`}
                    className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                  >
                    {postTitle(p)} · {postDates(p.startDate, p.days)}
                  </Link>
                  <p className="text-sm">
                    {p.answers
                      ? `${p.answers} ${p.answers === 1 ? 'price' : 'prices'}. Pick a technician.`
                      : 'No prices yet'}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {list.length === 0 ? (
        <EmptyState
          title="No bookings yet"
          body="Book panel cleaning, or ask technicians for a price."
          action={
            <Link
              href="/services"
              className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
            >
              See services
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((b) => (
            <li key={b.id}>
              <Card className="flex flex-col gap-1">
                <Link
                  href={`/me/bookings/${b.id}`}
                  className="inline-flex min-h-12 items-center font-bold underline underline-offset-4"
                >
                  {SERVICE_LABEL[b.service]} · {manilaDate(b.visitDate)}
                </Link>
                <p className="text-sm">{STATUS_TEXT[b.status]}</p>
                <p className="text-sm text-muted">
                  {[b.barangay, b.city].filter(Boolean).join(', ')}
                  {b.priceCentavos !== null ? ` · ${formatCentavos(b.priceCentavos)}` : ''}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
