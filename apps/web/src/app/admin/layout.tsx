import Link from 'next/link';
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
          <nav aria-label="Admin" className="flex flex-wrap gap-x-3 text-sm">
            <Link
              href="/admin/verifications"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Verifications
            </Link>
            <Link
              href="/admin/services"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Services
            </Link>
            <Link
              href="/admin/marketplace"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Reviews and credits
            </Link>
            <Link
              href="/admin/market"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Marketplace posts
            </Link>
            <Link
              href="/admin/sales"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Orders and payouts
            </Link>
            <Link
              href="/admin/referrals"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Referrals
            </Link>
            <Link
              href="/admin/serials"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Serial checks
            </Link>
            <Link
              href="/admin/financing"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Financing
            </Link>
            <Link
              href="/admin/community"
              className="inline-flex min-h-12 items-center underline underline-offset-4"
            >
              Community
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-4">
        {children}
      </main>
    </div>
  );
}
