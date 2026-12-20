import type { ReactNode } from 'react';
import { WorkspaceNav } from '@/components/workspace-nav';
import { DEMO_SLUG, requireCompany } from '@/lib/companies/guard';

/**
 * Company workspace shell (desktop-first). `/w/demo` is a public sample with made-up data; every
 * other workspace needs sign-in and membership (non-members get "not found").
 */
export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ company: string }>;
}) {
  const { company: slug } = await params;
  const name =
    slug === DEMO_SLUG
      ? 'Demo company'
      : await requireCompany(slug).then(({ company }) => company.tradeName ?? company.legalName);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 bg-navy text-navy-ink print:hidden">
        <div className="flex min-h-14 items-center gap-4 px-4">
          <span className="font-display text-base font-extrabold">{name}</span>
          {slug === DEMO_SLUG ? (
            <span className="rounded-full bg-sun px-2 text-xs font-bold text-sun-ink">
              Sample data
            </span>
          ) : null}
          <WorkspaceNav company={slug} />
        </div>
      </header>
      <main id="main" className="px-4 py-4">
        {children}
      </main>
    </div>
  );
}
