import type { IconName } from '@/components/site/icon';
import type { WorkspaceSection } from './workspace';

/**
 * Every tool on the site, and who uses it most (owner, 2026-12-24: everyone can open every tool;
 * tools are labelled, and the ones for your kind of account come first on your dashboard).
 */
export const PEOPLE = ['customer', 'technician', 'company'] as const;
export type Person = (typeof PEOPLE)[number];

export const PERSON_LABEL: Record<Person, string> = {
  customer: 'Customers',
  technician: 'Technicians',
  company: 'Companies',
};

export interface Tool {
  id: string;
  name: string;
  text: string;
  icon: IconName;
  who: Person[];
  /** Place in the "best for you" list, per kind of person. Up to 8 each. */
  best?: Partial<Record<Person, number>>;
  /** A page on the site, or a section of the company workspace. */
  to: { href: string; signIn?: boolean } | { section: WorkspaceSection };
}

const C = 'customer';
const T = 'technician';
const B = 'company';

export const TOOLS: Tool[] = [
  {
    id: 'bill',
    name: 'Bill to solar size',
    text: 'Size, price and savings',
    icon: 'bill',
    who: [C, B],
    best: { customer: 1 },
    to: { href: '/calculators/bill-to-system' },
  },
  {
    id: 'roof',
    name: 'Roof check on the map',
    text: 'Find your roof, count the panels',
    icon: 'map',
    who: [C, B],
    best: { customer: 2, company: 7 },
    to: { href: '/roof-check' },
  },
  {
    id: 'offers',
    name: 'Compare my offers',
    text: 'Up to 3 companies, side by side',
    icon: 'check',
    who: [C],
    best: { customer: 3 },
    to: { href: '/me/requests', signIn: true },
  },
  {
    id: 'quote-check',
    name: 'Quote checker',
    text: 'Scores any quote out of 100',
    icon: 'shield',
    who: [C, B],
    best: { customer: 4, company: 8 },
    to: { href: '/calculators/quote-checker' },
  },
  {
    id: 'loans',
    name: 'Compare loans',
    text: 'Monthly payment next to savings',
    icon: 'loan',
    who: [C],
    best: { customer: 5 },
    to: { href: '/financing' },
  },
  {
    id: 'battery',
    name: 'Battery for brownouts',
    text: 'Size it by the hours you need',
    icon: 'battery',
    who: [C, T, B],
    best: { customer: 6 },
    to: { href: '/calculators/battery' },
  },
  {
    id: 'run',
    name: 'What can solar run?',
    text: 'Aircon, ref, pump and more',
    icon: 'plug',
    who: [C, T],
    best: { customer: 7 },
    to: { href: '/calculators/appliances' },
  },
  {
    id: 'service',
    name: 'Book cleaning or repair',
    text: 'By a technician VServe checked',
    icon: 'tool',
    who: [C],
    best: { customer: 8 },
    to: { href: '/services' },
  },
  {
    id: 'jobs',
    name: 'Find jobs near me',
    text: 'Your pay is shown first',
    icon: 'job',
    who: [T],
    best: { technician: 1 },
    to: { href: '/technicians/jobs', signIn: true },
  },
  {
    id: 'tech-profile',
    name: 'My technician profile',
    text: 'Licence, area and day rate',
    icon: 'me',
    who: [T],
    best: { technician: 2 },
    to: { href: '/technicians/apply', signIn: true },
  },
  {
    id: 'tech-reviews',
    name: 'My reviews',
    text: 'What customers say, and your reply',
    icon: 'check',
    who: [T],
    to: { href: '/technicians/reviews', signIn: true },
  },
  {
    id: 'shop',
    name: 'Solar shop',
    text: 'Panels, inverters, batteries, parts',
    icon: 'shop',
    who: [C, T, B],
    to: { href: '/shop' },
  },
  {
    id: 'refer',
    name: 'Refer and earn',
    text: 'Share your link, see your rewards',
    icon: 'gift',
    who: [C, T],
    to: { href: '/me/referrals', signIn: true },
  },
  {
    id: 'string',
    name: 'String size',
    text: 'How many panels in one string',
    icon: 'panel',
    who: [T, B],
    best: { technician: 3 },
    to: { href: '/tools/string-size' },
  },
  {
    id: 'wire',
    name: 'Wire size and drop',
    text: 'Voltage drop for the distance',
    icon: 'wire',
    who: [T, B],
    best: { technician: 4 },
    to: { href: '/tools/wire-size' },
  },
  {
    id: 'inverter',
    name: 'Inverter match',
    text: 'Panels against inverter size',
    icon: 'inverter',
    who: [T, B],
    best: { technician: 5 },
    to: { href: '/tools/inverter-match' },
  },
  {
    id: 'fuse',
    name: 'String fuse',
    text: 'If you need one, and what size',
    icon: 'fuse',
    who: [T, B],
    best: { technician: 6 },
    to: { href: '/tools/string-fuse' },
  },
  {
    id: 'fit',
    name: 'Panels on a roof side',
    text: 'Draws the layout for you',
    icon: 'home',
    who: [C, T, B],
    best: { technician: 7 },
    to: { href: '/tools/panel-fit' },
  },
  {
    id: 'cleaning',
    name: 'Is a cleaning worth it?',
    text: 'Cost of dirt against the price',
    icon: 'drop',
    who: [C, T],
    best: { technician: 8 },
    to: { href: '/tools/cleaning-worth' },
  },
  {
    id: 'yearly',
    name: 'Yearly power, two roof sides',
    text: 'Adds up sun and shade',
    icon: 'chart',
    who: [T, B],
    to: { href: '/tools/yearly-power' },
  },
  {
    id: 'borrow',
    name: 'How much can I borrow?',
    text: 'A safe monthly payment',
    icon: 'loan',
    who: [C],
    to: { href: '/tools/borrow' },
  },
  {
    id: 'referral-sum',
    name: 'Referral earnings',
    text: 'What you can earn in a year',
    icon: 'sum',
    who: [C, T, B],
    to: { href: '/tools/referral-earnings' },
  },
  {
    id: 'quotes',
    name: 'Quote maker',
    text: 'Standard quotes and proposals',
    icon: 'sum',
    who: [B],
    best: { company: 1 },
    to: { section: 'quotes' },
  },
  {
    id: 'leads',
    name: 'Leads and customers',
    text: 'From first message to signed',
    icon: 'people',
    who: [B],
    best: { company: 2 },
    to: { section: 'pipeline' },
  },
  {
    id: 'requests',
    name: 'Customer requests',
    text: 'People asking for offers now',
    icon: 'tag',
    who: [B],
    best: { company: 3 },
    to: { section: 'requests' },
  },
  {
    id: 'designs',
    name: 'Roof design studio',
    text: 'Panels, strings, energy, parts list',
    icon: 'panel',
    who: [B],
    best: { company: 4 },
    to: { section: 'designs' },
  },
  {
    id: 'projects',
    name: 'Project tracker',
    text: 'Checklists, permits and photos',
    icon: 'job',
    who: [B],
    best: { company: 5 },
    to: { section: 'projects' },
  },
  {
    id: 'hire',
    name: 'Hire technicians',
    text: 'Crew work, cleaning and repairs',
    icon: 'tool',
    who: [B],
    best: { company: 6 },
    to: { section: 'hire' },
  },
  {
    id: 'savings',
    name: 'Savings over 25 years',
    text: 'With upkeep and a new inverter',
    icon: 'chart',
    who: [C, B],
    to: { href: '/calculators/savings' },
  },
  {
    id: 'loan-savings',
    name: 'Loan against savings',
    text: 'Does solar pay its own loan?',
    icon: 'loan',
    who: [C, B],
    to: { href: '/calculators/loan-vs-savings' },
  },
  {
    id: 'companies',
    name: 'Find a solar company',
    text: 'See who VServe checked',
    icon: 'company',
    who: [C],
    to: { href: '/companies' },
  },
  {
    id: 'technicians',
    name: 'Find a technician',
    text: 'Licence checked by VServe',
    icon: 'people',
    who: [C, B],
    to: { href: '/technicians' },
  },
  {
    id: 'system',
    name: 'My solar system',
    text: 'Serials, warranties, service',
    icon: 'panel',
    who: [C],
    to: { href: '/me/system', signIn: true },
  },
  {
    id: 'parts',
    name: 'Supplier prices',
    text: 'Ask many suppliers at once',
    icon: 'tag',
    who: [B],
    to: { section: 'parts' },
  },
  {
    id: 'ads',
    name: 'Ads and landing pages',
    text: 'Bring in leads and count them',
    icon: 'chart',
    who: [B],
    to: { section: 'campaigns' },
  },
  {
    id: 'store',
    name: 'Sell in the shop',
    text: 'List products, get paid online',
    icon: 'shop',
    who: [B],
    to: { section: 'store' },
  },
  {
    id: 'reports',
    name: 'Sales reports',
    text: 'What is won, lost and waiting',
    icon: 'chart',
    who: [B],
    to: { section: 'reports' },
  },
  {
    id: 'levels',
    name: 'What the badges mean',
    text: 'Registered, Verified and Pro',
    icon: 'shield',
    who: [C, T, B],
    to: { href: '/trust/levels' },
  },
];

/** Workspace tools open in the person's own company; without one, they lead to registering. */
export function toolHref(t: Tool, companySlug?: string | null): string {
  if ('href' in t.to) return t.to.href;
  return companySlug ? `/w/${companySlug}/${t.to.section}` : '/w';
}

/** True when a visitor has to sign in first. */
export const needsSignIn = (t: Tool) => !('href' in t.to) || Boolean(t.to.signIn);

export function bestFor(p: Person): Tool[] {
  return TOOLS.filter((t) => t.best?.[p] !== undefined).sort((a, b) => a.best![p]! - b.best![p]!);
}

/** All tools, with this person's own first. Order inside each half stays the same. */
export function sortedFor(p: Person | null): Tool[] {
  if (!p) return TOOLS;
  return [...TOOLS.filter((t) => t.who.includes(p)), ...TOOLS.filter((t) => !t.who.includes(p))];
}
