/** Landing page content: what a company may edit, with limits and per-template starting text. */

export const TEMPLATES = ['bill', 'roof', 'testimonial'] as const;
export type Template = (typeof TEMPLATES)[number];
export const TEMPLATE_LABELS: Record<Template, string> = {
  bill: 'Bill calculator first',
  roof: 'Roof check first',
  testimonial: 'Customer stories first',
};

/** Hero colours, all from the design system. */
export const ACCENTS = ['navy', 'sun', 'light'] as const;
export type Accent = (typeof ACCENTS)[number];
export const ACCENT_LABELS: Record<Accent, string> = {
  navy: 'Dark blue',
  sun: 'Sun yellow',
  light: 'Light',
};
export const ACCENT_CLASSES: Record<Accent, string> = {
  navy: 'bg-navy text-navy-ink',
  sun: 'bg-sun text-sun-ink',
  light: 'bg-sun-soft text-ink',
};

export interface Testimonial {
  quote: string;
  name: string;
  place: string;
}
export interface LandingContent {
  headline: string;
  subhead: string;
  cta: string;
  accent: Accent;
  heroPath: string | null;
  seoTitle: string;
  seoDescription: string;
  testimonials: Testimonial[];
}

export const LIMITS = {
  headline: 80,
  subhead: 200,
  cta: 30,
  seoTitle: 60,
  seoDescription: 160,
  quote: 300,
  name: 60,
  place: 60,
} as const;
export const MAX_TESTIMONIALS = 3;

export function starterContent(template: Template, companyName: string): LandingContent {
  const base = {
    cta: 'Get my free estimate',
    accent: 'navy' as Accent,
    heroPath: null,
    seoTitle: `Solar panels from ${companyName}`.slice(0, LIMITS.seoTitle),
    seoDescription:
      `Get a free solar estimate from ${companyName}. Tell us your monthly bill and we will size a system for your home.`.slice(
        0,
        LIMITS.seoDescription,
      ),
    testimonials: [],
  };
  switch (template) {
    case 'bill':
      return {
        ...base,
        headline: 'See what solar can save you',
        subhead:
          'Enter your monthly electric bill. We show the system size, price range and savings.',
      };
    case 'roof':
      return {
        ...base,
        headline: 'Is your roof right for solar?',
        subhead: 'Tell us where you live. We check your roof and send you a free estimate.',
        cta: 'Check my roof',
      };
    case 'testimonial':
      return {
        ...base,
        headline: 'Homes like yours already save with solar',
        subhead: 'Read what our customers say, then get your own estimate.',
      };
  }
}

const clip = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';

/** Reads stored or submitted content, dropping anything unknown and clipping to the limits. */
export function readContent(raw: unknown, template: Template, companyName: string): LandingContent {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = starterContent(template, companyName);
  const list = Array.isArray(r.testimonials) ? r.testimonials : [];
  return {
    headline: clip(r.headline, LIMITS.headline) || s.headline,
    subhead: clip(r.subhead, LIMITS.subhead) || s.subhead,
    cta: clip(r.cta, LIMITS.cta) || s.cta,
    accent: ACCENTS.includes(r.accent as Accent) ? (r.accent as Accent) : s.accent,
    heroPath:
      typeof r.heroPath === 'string' &&
      /^[0-9a-f-]{36}\/landing\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(r.heroPath)
        ? r.heroPath
        : null,
    seoTitle: clip(r.seoTitle, LIMITS.seoTitle) || s.seoTitle,
    seoDescription: clip(r.seoDescription, LIMITS.seoDescription) || s.seoDescription,
    testimonials: list
      .map((t) => {
        const x = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
        return {
          quote: clip(x.quote, LIMITS.quote),
          name: clip(x.name, LIMITS.name),
          place: clip(x.place, LIMITS.place),
        };
      })
      .filter((t) => t.quote.length >= 10 && t.name.length >= 2)
      .slice(0, MAX_TESTIMONIALS),
  };
}

/** UTM values from the page address, for the lead. */
export function utmFrom(sp: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'gclid',
    'fbclid',
  ]) {
    const v = sp[k];
    const s = Array.isArray(v) ? v[0] : v;
    if (s && s.length <= 120) out[k] = s;
  }
  return out;
}
