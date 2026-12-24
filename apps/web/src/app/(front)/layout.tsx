import type { ReactNode } from 'react';
import { SiteShell } from '@/components/site/site-shell';

/** Full-width pages: sections run edge to edge. */
export default function FrontLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell>
      <main id="main">{children}</main>
    </SiteShell>
  );
}
