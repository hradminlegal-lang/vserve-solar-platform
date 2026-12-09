import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireSignedIn } from '@/lib/companies/guard';
import { getVerificationService } from '@/lib/verification';

export const metadata = { robots: { index: false } };

/** VServe staff area. Everyone else gets "not found". */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireSignedIn('/admin/verifications');
  if (!(await getVerificationService()?.isAdmin())) notFound();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 bg-navy text-navy-ink">
        <div className="flex min-h-14 items-center gap-4 px-4">
          <span className="font-display text-base font-extrabold">VServe admin</span>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-4">
        {children}
      </main>
    </div>
  );
}
