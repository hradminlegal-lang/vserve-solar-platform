'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCompanyService } from '../companies';
import {
  ACCENTS,
  type Accent,
  LIMITS,
  MAX_TESTIMONIALS,
  readContent,
  type Template,
  TEMPLATES,
} from './content';
import { getLandingService } from './index';
import { clientIp, hashIp, parsePublicLead } from './lead-form';

export type LandingFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  errors?: Record<string, string>;
};
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const HERO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Company side: saves the landing page (owner and admin). */
export async function saveLandingAction(
  _p: LandingFormState,
  form: FormData,
): Promise<LandingFormState> {
  const svc = getLandingService();
  const companies = getCompanyService();
  if (!svc || !companies) return { status: 'error', message: 'Not available.' };
  const slug = str(form, 'slug');
  const company = await companies.bySlug(slug);
  if (!company) return { status: 'error', message: 'Not available.' };
  const name = company.tradeName ?? company.legalName;
  const template = (TEMPLATES.find((t) => t === str(form, 'template')) ?? 'bill') as Template;
  const errors: Record<string, string> = {};
  for (const k of ['headline', 'subhead', 'cta', 'seoTitle', 'seoDescription'] as const) {
    if (str(form, k).length > LIMITS[k]) errors[k] = `Up to ${LIMITS[k]} characters.`;
  }
  if (!str(form, 'headline')) errors.headline = 'Write a headline.';

  let heroPath = str(form, 'heroPath') || null;
  const hero = form.get('hero');
  if (hero instanceof File && hero.size > 0) {
    if (!HERO_TYPES.includes(hero.type)) errors.hero = 'Use a JPG, PNG or WebP photo.';
    else if (hero.size > 2 * 1024 * 1024) errors.hero = 'Photos can be up to 2 MB.';
    else {
      const up = await svc.uploadHero(company.id, hero);
      if (!up.ok) errors.hero = up.message;
      else heroPath = up.value;
    }
  }
  if (form.get('removeHero') === 'on') heroPath = null;
  if (Object.keys(errors).length)
    return { status: 'error', errors, message: 'Check the fields marked below.' };

  const testimonials = Array.from({ length: MAX_TESTIMONIALS }, (_, i) => ({
    quote: str(form, `t${i}quote`),
    name: str(form, `t${i}name`),
    place: str(form, `t${i}place`),
  }));
  const content = readContent(
    {
      headline: str(form, 'headline'),
      subhead: str(form, 'subhead'),
      cta: str(form, 'cta'),
      accent: ACCENTS.includes(str(form, 'accent') as Accent) ? str(form, 'accent') : 'navy',
      heroPath,
      seoTitle: str(form, 'seoTitle'),
      seoDescription: str(form, 'seoDescription'),
      testimonials,
    },
    template,
    name,
  );
  const res = await svc.save(company.id, template, content, form.get('published') === 'on');
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${slug}/landing`);
  revalidatePath(`/${slug}/get-solar`);
  return {
    status: 'done',
    message: form.get('published') === 'on' ? 'Saved and published.' : 'Saved as a draft.',
  };
}

export type PublicFormState = {
  status: 'idle' | 'error';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};

/** Visitor side: the landing page form. Creates a New lead with the page's UTMs. */
export async function submitLandingLeadAction(
  _p: PublicFormState,
  form: FormData,
): Promise<PublicFormState> {
  const svc = getLandingService();
  if (!svc) return { status: 'error', message: 'Could not send the form. Please try again.' };
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') values[k] = v.trim();
  let utm: Record<string, string> = {};
  try {
    const parsed = JSON.parse(values.utm || '{}');
    if (parsed && typeof parsed === 'object') utm = parsed;
  } catch {
    utm = {};
  }
  const { lead, errors, bot } = parsePublicLead((k) => values[k] ?? '', utm);
  const slug = values.slug ?? '';
  if (bot) redirect(`/${slug}/get-solar?sent=1`); // Quietly drop it.
  if (!lead) return { status: 'error', errors, values, message: 'Check the fields marked below.' };
  // Salt for hashing visitor addresses; set LEAD_IP_SALT on every deployment.
  const salt = process.env.LEAD_IP_SALT ?? 'local-development-only';
  const res = await svc.submit(slug, 'landing_page', hashIp(clientIp(await headers()), salt), lead);
  if (!res.ok) return { status: 'error', message: res.message, values };
  redirect(`/${slug}/get-solar?sent=1`);
}
