import { Card, EmptyState } from '@vserve/ui';
import Link from 'next/link';
import { requireSignedIn } from '@/lib/companies/guard';
import { ROLE_LABELS } from '@/lib/companies/rules';

export const metadata = { title: 'Your companies', robots: { index: false } };

export default async function WorkspacesPage() {
  const { companies } = await requireSignedIn('/w');
  const list = await companies.myCompanies();
  const register = (
    <Link
      href="/start/company"
      className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-sun px-4 font-bold text-sun-ink"
    >
      Register a company
    </Link>
  );
  return (
    <main id="main" className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-6">
      <h1 className="font-display text-2xl font-extrabold">Your companies</h1>
      {list.length === 0 ? (
        <EmptyState
          title="You are not on a company team yet"
          body="Register your solar company, or open the invite link your company sent you."
          action={register}
        />
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {list.map((c) => (
              <li key={c.id}>
                <Card className="flex items-center justify-between gap-3">
                  <Link href={`/w/${c.slug}`} className="font-bold underline underline-offset-4">
                    {c.name}
                  </Link>
                  <span className="text-sm text-muted">{ROLE_LABELS[c.role]}</span>
                </Card>
              </li>
            ))}
          </ul>
          <div>{register}</div>
        </>
      )}
    </main>
  );
}
