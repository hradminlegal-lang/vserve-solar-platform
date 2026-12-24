'use client';

import { BottomTabBar, TopNav, type NavItem } from '@vserve/ui';
import { usePathname } from 'next/navigation';
import { NavLink } from './nav-link';
import { Icon } from './site/icon';

export const CUSTOMER_TABS: NavItem[] = [
  { href: '/', label: 'Home', icon: <Icon name="home" /> },
  { href: '/tools', label: 'Tools', icon: <Icon name="sum" /> },
  { href: '/shop', label: 'Shop', icon: <Icon name="shop" /> },
  { href: '/companies', label: 'Companies', icon: <Icon name="company" /> },
  { href: '/me', label: 'Me', icon: <Icon name="me" /> },
];
/** Pages that live under another tab. */
const UNDER: Record<string, string> = {
  '/calculators': '/tools',
  '/roof-check': '/tools',
  '/financing': '/tools',
};

function activeTab(path: string): string {
  const under = Object.keys(UNDER).find((p) => path.startsWith(p));
  if (under) return UNDER[under]!;
  const match = CUSTOMER_TABS.filter((t) => t.href !== '/' && path.startsWith(t.href));
  return match[0]?.href ?? (path === '/' ? '/' : '');
}

export function CustomerTopNav() {
  return (
    <TopNav
      items={CUSTOMER_TABS}
      activeHref={activeTab(usePathname())}
      LinkAs={NavLink}
      label="Main"
    />
  );
}

export function CustomerBottomTabs() {
  return (
    <BottomTabBar
      items={CUSTOMER_TABS}
      activeHref={activeTab(usePathname())}
      LinkAs={NavLink}
      label="Main"
    />
  );
}
