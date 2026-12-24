'use client';

import { BottomTabBar, TopNav, type NavItem } from '@vserve/ui';
import { usePathname } from 'next/navigation';
import { NavLink } from './nav-link';
import { Icon } from './site/icon';

const LINKS = {
  home: { href: '/', label: 'Home', icon: <Icon name="home" /> },
  market: { href: '/market', label: 'Marketplace', icon: <Icon name="job" /> },
  tools: { href: '/tools', label: 'Tools', icon: <Icon name="sum" /> },
  learn: { href: '/learn', label: 'Learn', icon: <Icon name="book" /> },
  promos: { href: '/promos', label: 'Promos', icon: <Icon name="tag" /> },
  community: { href: '/community', label: 'Community', icon: <Icon name="chat" /> },
  shop: { href: '/shop', label: 'Shop', icon: <Icon name="shop" /> },
  me: { href: '/me', label: 'Me', icon: <Icon name="me" /> },
} satisfies Record<string, NavItem>;
/** Phones have room for five, and for short names. Guides, promos and the shop are on Home and in the footer. */
const PHONE: NavItem[] = [
  LINKS.home,
  { ...LINKS.market, label: 'Market' },
  LINKS.tools,
  LINKS.community,
  LINKS.me,
];
const DESKTOP: NavItem[] = Object.values(LINKS);
/** Pages that live under another tab. */
const UNDER: Record<string, string> = {
  '/calculators': '/tools',
  '/roof-check': '/tools',
  '/financing': '/tools',
  '/companies': '/market',
  '/technicians': '/market',
  '/services': '/market',
};

function activeTab(path: string): string {
  const under = Object.keys(UNDER).find((p) => path.startsWith(p));
  if (under) return UNDER[under]!;
  const match = DESKTOP.filter((t) => t.href !== '/' && path.startsWith(t.href));
  return match[0]?.href ?? (path === '/' ? '/' : '');
}

export function CustomerTopNav() {
  return (
    <TopNav items={DESKTOP} activeHref={activeTab(usePathname())} LinkAs={NavLink} label="Main" />
  );
}

export function CustomerBottomTabs() {
  return (
    <BottomTabBar
      items={PHONE}
      activeHref={activeTab(usePathname())}
      LinkAs={NavLink}
      label="Main"
    />
  );
}
