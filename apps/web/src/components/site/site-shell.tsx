import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CustomerBottomTabs, CustomerTopNav } from '@/components/customer-nav';
import logo from '@/images/logo.webp';
import { AccountLink } from './account-link';
import { SunnyButton, SunnyFace } from './sunny';

/** Header, page and phone tabs for everyone outside a company workspace. */
export function SiteShell({ children, tabs = true }: { children: ReactNode; tabs?: boolean }) {
  return (
    <div className={tabs ? 'min-h-dvh pb-20 lg:pb-0' : 'min-h-dvh'}>
      <header className="sticky top-0 z-20 border-b border-line bg-surface print:hidden">
        <div className="mx-auto flex min-h-16 max-w-[1320px] items-center gap-4 px-4 lg:gap-6 lg:px-8">
          <Link href="/" className="inline-flex min-h-12 items-center">
            <Image
              src={logo}
              alt="VServe Solar"
              className="h-9 w-auto rounded-md dark:bg-white dark:p-1 lg:h-10"
              sizes="110px"
              priority
            />
          </Link>
          <div className="hidden lg:block">
            <CustomerTopNav />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <SunnyButton
              topic="chat"
              label="Ask Sunny"
              className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 whitespace-nowrap rounded-full font-bold sm:border sm:border-line sm:py-1 sm:pl-1.5 sm:pr-4 lg:border-0 lg:px-0 xl:border xl:pl-1.5 xl:pr-4"
            >
              <SunnyFace />
              {/* Small laptops: the menu needs the room, so only Sunny's face shows. */}
              <span className="hidden sm:inline lg:hidden xl:inline">Ask Sunny</span>
            </SunnyButton>
            <AccountLink />
          </div>
        </div>
      </header>
      {children}
      {tabs ? <CustomerBottomTabs /> : null}
    </div>
  );
}
