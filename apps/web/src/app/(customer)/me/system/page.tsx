import { Card, Chip, EmptyState, ErrorState } from '@vserve/ui';
import Link from 'next/link';
import { linkClass } from '@/components/systems/views';
import { requireSignedIn } from '@/lib/companies/guard';
import { getSystemService } from '@/lib/systems/service';

export const metadata = { title: 'My solar system', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function MySystemsPage() {
  await requireSignedIn('/me/system');
  const svc = getSystemService();
  if (!svc) return <ErrorState body="System records are not switched on yet." />;
  const list = await svc.mine();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">My solar system</h1>
      <p>
        Your equipment, serial numbers, warranties, papers and service in one place. The record
        belongs to you, not to the installer.
      </p>
      {list.length === 0 ? (
        <EmptyState
          title="No system yet"
          body="A system installed through VServe shows here after handover. You can also add one you already have."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((s) => (
            <li key={s.id}>
              <Card className="flex flex-col gap-1">
                <Link href={`/me/system/${s.id}`} className={`${linkClass} font-bold`}>
                  {s.name}
                  {s.kwp > 0 ? `, ${s.kwp} kWp` : ''}
                </Link>
                <div className="flex flex-wrap gap-2">
                  {s.confirmedAt ? null : <Chip tone="sun">Please check and confirm</Chip>}
                  {s.openTickets ? (
                    <Chip tone="sun">
                      {s.openTickets} open request{s.openTickets === 1 ? '' : 's'}
                    </Chip>
                  ) : null}
                  {s.source === 'owner_entered' ? <Chip>Owner-entered</Chip> : null}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Link href="/me/system/new" className={`${linkClass} font-bold`}>
        Add a system I already have
      </Link>
    </div>
  );
}
