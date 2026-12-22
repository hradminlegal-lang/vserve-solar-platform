import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TicketForm } from '@/components/systems/forms';
import { linkClass } from '@/components/systems/views';
import { requireSignedIn } from '@/lib/companies/guard';
import { getSystemService } from '@/lib/systems/service';
import { isId } from '@/lib/systems/today';

export const metadata = { title: 'Ask for service', robots: { index: false } };

export default async function ServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSignedIn(`/me/system/${id}/service`);
  const s = isId(id) ? await getSystemService()?.detail(id) : null;
  if (!s || s.side !== 'owner') notFound();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link href={`/me/system/${id}`} className={linkClass}>
        ← {s.name}
      </Link>
      <h1 className="font-display text-2xl font-extrabold">Report a problem or book service</h1>
      <p>Next, you see the warranties on file and choose who to send this to.</p>
      <TicketForm id={id} />
    </div>
  );
}
