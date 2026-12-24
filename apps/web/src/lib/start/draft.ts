import { z } from 'zod';
import { slugify } from '../companies/rules';
import { BILL_MAX, BILL_MIN } from '../front/slider';

/** What a customer tells us in the sign-up, before any account exists. */
export const CustomerDraftSchema = z.object({
  bill: z.number().min(BILL_MIN).max(BILL_MAX),
  property: z.enum(['house', 'townhouse', 'condo', 'commercial']),
  roof: z.enum(['metal', 'tile', 'concrete', 'unknown']),
  city: z.string().trim().min(2).max(80),
  goal: z.enum(['save', 'backup', 'both']),
  /** Months until they want it; null means "just looking". */
  months: z.union([z.literal(1), z.literal(3), z.null()]),
});
export type CustomerDraft = z.infer<typeof CustomerDraftSchema>;

/** The part of the solar profile the sign-up fills in. The rest is asked later. */
export interface StartProfile {
  city: string;
  propertyType: CustomerDraft['property'];
  roofType: 'metal' | 'tile' | 'concrete' | null;
  monthlyKwh: number;
  goal: CustomerDraft['goal'];
  timelineMonths: number | null;
}

/** Monthly kWh comes from the bill and the rate in settings; the customer can correct it later. */
export function startProfile(d: CustomerDraft, ratePhpPerKwh: number): StartProfile {
  return {
    city: d.city.trim(),
    propertyType: d.property,
    roofType: d.roof === 'unknown' ? null : d.roof,
    monthlyKwh: Math.round(d.bill / ratePhpPerKwh),
    goal: d.goal,
    timelineMonths: d.months,
  };
}

/** Web addresses to try for a new company, best first. */
export function slugChoices(name: string): string[] {
  let base = slugify(name).slice(0, 50).replace(/-+$/, '');
  if (base.length < 3 || base.startsWith('demo-') || base.startsWith('vserve-'))
    base = `solar-${base}`.replace(/-+$/, '');
  return [base, `${base}-solar`, `${base}-2`, `${base}-3`, `${base}-4`];
}

export const FIRST_GOALS = ['customers', 'quotes', 'projects', 'parts'] as const;
export type FirstGoal = (typeof FIRST_GOALS)[number];
