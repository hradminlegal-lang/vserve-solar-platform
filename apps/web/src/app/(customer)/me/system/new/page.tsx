import { NewSystemForm } from '@/components/systems/forms';
import { requireSignedIn } from '@/lib/companies/guard';
import { manilaToday } from '@/lib/systems/today';

export const metadata = { title: 'Add a system', robots: { index: false } };

export default async function NewSystemPage() {
  await requireSignedIn('/me/system/new');
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-2xl font-extrabold">Add a system I already have</h1>
      <p>
        For systems installed outside VServe. It is marked “Owner-entered”. Next, you add serial
        numbers and papers.
      </p>
      <NewSystemForm today={manilaToday()} />
    </div>
  );
}
