import Link from 'next/link';

const link = 'inline-flex min-h-12 items-center underline underline-offset-4';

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
        <nav aria-label="More" className="flex flex-wrap gap-x-10">
          <Link href="/tools" className={link}>
            All tools
          </Link>
          <Link href="/trust/levels" className={link}>
            How we check companies
          </Link>
          <Link href="/privacy" className={link}>
            Privacy notice
          </Link>
        </nav>
      </div>
    </footer>
  );
}
