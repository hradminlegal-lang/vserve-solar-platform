import type { ReactNode } from 'react';
import { SiteShell } from '@/components/site/site-shell';

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell>
      <main id="main" className="mx-auto max-w-[1120px] px-4 py-4 lg:py-6">
        {children}
      </main>
    </SiteShell>
  );
}
