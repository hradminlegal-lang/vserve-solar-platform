/** Company input rules and role permissions. Pure functions, unit-tested. */

export const MEMBER_ROLES = ['owner', 'admin', 'sales', 'engineer', 'installer', 'viewer'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
export const INVITABLE_ROLES = MEMBER_ROLES.filter((r) => r !== 'owner');

export const COMPANY_TYPES = ['installer', 'epc', 'distributor'] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

export const LICENCE_TYPES = ['PRC REE', 'PRC RME', 'TESDA'] as const;
export type LicenceType = (typeof LICENCE_TYPES)[number];

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  sales: 'Sales',
  engineer: 'Engineer',
  installer: 'Installer',
  viewer: 'Viewer',
};

export const TYPE_LABELS: Record<CompanyType, string> = {
  installer: 'Installer',
  epc: 'EPC contractor',
  distributor: 'Distributor or supplier',
};

/**
 * What each role may do (docs/decisions.md, 2026-12-03). The database enforces the same rules;
 * this table only decides what the screens offer.
 */
export function can(role: MemberRole | null, action: 'manage_company' | 'manage_team' | 'view') {
  if (!role) return false;
  if (action === 'view') return true;
  return role === 'owner' || role === 'admin';
}

/** URL name for a company: lowercase letters, numbers and single dashes, 3–60 characters. */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

export function isValidSlug(slug: string): boolean {
  return (
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) &&
    slug.length >= 3 &&
    slug.length <= 60 &&
    // Kept for the sample companies (supabase/demo).
    !slug.startsWith('demo-')
  );
}

/** Slugs that would clash with app routes or look official. */
// Also every top-level page, because company landing pages live at /{slug}/get-solar.
const RESERVED = new Set([
  'r',
  'new',
  'demo',
  'admin',
  'vserve',
  'settings',
  'api',
  'www',
  'app',
  'calculators',
  'companies',
  'invite',
  'me',
  'privacy',
  'shop',
  'sign-in',
  'trust',
  'onboard',
  'w',
  'dev',
  'embed',
  'widget',
  'robots',
  'manifest',
  'icon',
  'fonts',
  'static',
  'help',
  'about',
  'p',
  'book',
  'technicians',
  'jobs',
  'join',
  'start',
  'tools',
  'learn',
  'promos',
  'community',
  'sample',
  'market',
]);
export function isReservedSlug(slug: string): boolean {
  return RESERVED.has(slug) || slug.startsWith('vserve-');
}

/** Cities typed as a comma or line separated list. Trimmed, de-duplicated, max 50. */
export function parseCities(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]/)) {
    const city = part.trim().replace(/\s+/g, ' ');
    if (city.length < 2 || city.length > 60) continue;
    const key = city.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(city);
    if (out.length === 50) break;
  }
  return out;
}

/** DTI business name number or SEC registration number: letters, digits, dashes, 5–30 chars. */
export function normalizeRegNo(raw: string): string | null {
  const v = raw.trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9-]{5,30}$/.test(v) ? v : null;
}

export function parsePercent(raw: string, min: number, max: number): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
}

export function inviteLink(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/invite/${token}`;
}
