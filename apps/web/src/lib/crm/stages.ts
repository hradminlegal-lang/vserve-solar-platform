/** Pipeline stages, lost reasons and SLA timing (docs/sales-pipeline.md, decisions 2026-12-16). */

export const STAGES = [
  'new',
  'contacted',
  'qualified',
  'site_survey',
  'design',
  'proposal_sent',
  'negotiation',
  'won',
  'financing',
  'contract',
  'installation',
  'commissioned',
  'handover',
  'lost',
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  site_survey: 'Site survey',
  design: 'Design',
  proposal_sent: 'Proposal sent',
  negotiation: 'Negotiation',
  won: 'Won',
  financing: 'Financing',
  contract: 'Contract',
  installation: 'Installation',
  commissioned: 'Commissioned',
  handover: 'Handover',
  lost: 'Lost',
};

export const LOST_REASONS = [
  'price',
  'timing',
  'financing_denied',
  'competitor',
  'not_qualified',
  'no_response',
] as const;
export type LostReason = (typeof LOST_REASONS)[number];
export const LOST_LABELS: Record<LostReason, string> = {
  price: 'Price',
  timing: 'Timing',
  financing_denied: 'Financing denied',
  competitor: 'Went with a competitor',
  not_qualified: 'Not qualified',
  no_response: 'No response',
};

export const SOURCES = [
  'landing_page',
  'marketplace',
  'meta_ads',
  'google_ads',
  'manual',
  'walk_in',
  'referral',
  'website_embed',
  'onboarding_link',
] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABELS: Record<Source, string> = {
  landing_page: 'Landing page',
  marketplace: 'Marketplace',
  meta_ads: 'Meta ad',
  google_ads: 'Google ad',
  manual: 'Added by staff',
  walk_in: 'Walk-in',
  referral: 'Referral',
  website_embed: 'Website widget',
  onboarding_link: 'Onboarding link',
};

/** Labels a company chose, falling back to the defaults. */
export function stageLabel(stage: Stage, custom: Record<string, string> = {}): string {
  const c = custom[stage]?.trim();
  return c ? c : STAGE_LABELS[stage];
}

export interface WorkingHours {
  /** ISO weekdays, 1 = Monday. */
  days: number[];
  start: string; // "08:00"
  end: string; // "17:00"
}
export const DEFAULT_WORKING_HOURS: WorkingHours = {
  days: [1, 2, 3, 4, 5, 6],
  start: '08:00',
  end: '17:00',
};
export const DEFAULT_SLA_HOURS: Partial<Record<Stage, number>> = { new: 2 };

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000; // Philippines has no daylight saving.
const DAY_MS = 24 * 60 * 60 * 1000;
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * Adds working hours to a moment, counting only the company's open hours in Manila time.
 * Returns the moment the SLA runs out.
 */
export function addWorkingHours(
  from: Date,
  hours: number,
  wh: WorkingHours = DEFAULT_WORKING_HOURS,
): Date {
  const open = minutes(wh.start);
  const close = minutes(wh.end);
  if (close <= open || wh.days.length === 0) return new Date(from.getTime() + hours * 3_600_000);
  let remaining = hours * 60; // minutes
  // Work in "Manila local" milliseconds.
  let t = from.getTime() + MANILA_OFFSET_MS;
  for (let guard = 0; guard < 3700 && remaining > 0; guard++) {
    const dayStart = Math.floor(t / DAY_MS) * DAY_MS;
    const isoDay = ((new Date(dayStart).getUTCDay() + 6) % 7) + 1;
    const openAt = dayStart + open * 60_000;
    const closeAt = dayStart + close * 60_000;
    if (!wh.days.includes(isoDay) || t >= closeAt) {
      t = dayStart + DAY_MS + open * 60_000; // next day's opening (checked next loop)
      continue;
    }
    if (t < openAt) t = openAt;
    const available = (closeAt - t) / 60_000;
    if (remaining <= available) {
      t += remaining * 60_000;
      remaining = 0;
    } else {
      remaining -= available;
      t = dayStart + DAY_MS + open * 60_000;
    }
  }
  return new Date(t - MANILA_OFFSET_MS);
}

export interface SlaState {
  dueAt: Date | null;
  overdue: boolean;
  /** Working-time-free, plain hours late (for the card text). */
  lateHours: number;
}

export function slaState(
  stage: Stage,
  stageChangedAt: Date,
  now: Date,
  slaHours: Partial<Record<string, number>> = DEFAULT_SLA_HOURS,
  wh: WorkingHours = DEFAULT_WORKING_HOURS,
): SlaState {
  const h = slaHours[stage];
  if (stage === 'lost' || stage === 'handover' || h === undefined || h === null || !(h > 0)) {
    return { dueAt: null, overdue: false, lateHours: 0 };
  }
  const dueAt = addWorkingHours(stageChangedAt, h, wh);
  const late = now.getTime() - dueAt.getTime();
  return { dueAt, overdue: late > 0, lateHours: late > 0 ? Math.floor(late / 3_600_000) : 0 };
}
