import Link from 'next/link';

const link = 'inline-flex min-h-12 items-center underline underline-offset-4';

const LINKS = [
  ['/market', 'Marketplace'],
  ['/tools', 'All tools'],
  ['/learn', 'Guides and solar words'],
  ['/promos', 'Promos and rules'],
  ['/community', 'Community'],
  ['/shop', 'Solar shop'],
  ['/market?show=installers', 'Solar companies'],
  ['/technicians', 'Technicians'],
  ['/trust/levels', 'How we check companies'],
  ['/privacy', 'Privacy notice'],
] as const;

export function SiteFooter() {
  return (
    <footer className="bg-navy text-navy-ink">
      <div className="mx-auto flex max-w-[1320px] flex-wrap gap-x-16 gap-y-4 px-4 py-10 lg:px-8">
        <div className="max-w-sm">
          <p className="font-bold">VServe Solar</p>
          <p className="text-navy-muted">F. Reyes Street, Balibago, Santa Rosa, Laguna</p>
          <a href="tel:+639175001691" className={link}>
            0917 500 1691
          </a>
        </div>
        <nav aria-label="More">
          <ul className="grid gap-x-10 sm:grid-flow-col sm:grid-rows-5">
            {LINKS.map(([href, name]) => (
              <li key={href}>
                <Link href={href} className={link}>
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
