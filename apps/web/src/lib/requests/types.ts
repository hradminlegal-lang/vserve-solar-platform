/** Proposal requests, lead cards, credits and reviews (docs/marketplace.md, docs/trust.md). */
import { z } from 'zod';
import type { ProposalSnapshot } from '../quotes/snapshot';

export const ROOF_TYPES = [
  { value: 'metal', label: 'Metal sheet (yero, long span)' },
  { value: 'tile', label: 'Clay or concrete tile' },
  { value: 'concrete', label: 'Flat concrete deck' },
  { value: 'other', label: 'Other' },
] as const;
export const GOALS = [
  { value: 'save', label: 'Lower my bill' },
  { value: 'backup', label: 'Power during brownouts' },
  { value: 'both', label: 'Both' },
] as const;
export const PROPERTY_TYPES = [
  { value: 'house', label: 'House' },
  { value: 'townhouse', label: 'Townhouse' },
  { value: 'condo', label: 'Condominium' },
  { value: 'commercial', label: 'Business or commercial' },
] as const;

export const SolarProfileSchema = z.object({
  address: z.string().trim().min(5, 'Enter your street address.').max(300),
  barangay: z.string().trim().max(80),
  city: z.string().trim().min(2, 'Enter your city or town.').max(80),
  province: z.string().trim().max(80),
  lat: z.number().min(4).max(22),
  lng: z.number().min(116).max(127),
  propertyType: z.enum(['house', 'townhouse', 'condo', 'commercial']),
  roofType: z.enum(['metal', 'tile', 'concrete', 'other']),
  utility: z.string().trim().max(80),
  monthlyKwh: z.number().positive('Enter your average monthly kWh (on your bill).').max(100000),
  goal: z.enum(['save', 'backup', 'both']),
  timelineMonths: z.number().int().min(0).max(60).nullable(),
  budgetCentavos: z.number().int().min(0),
  financingInterest: z.boolean(),
});
export type SolarProfileInput = z.infer<typeof SolarProfileSchema>;

export interface RoofCheckSummary {
  source: string;
  estKwp: number | null;
  maxPanels: number | null;
  estAnnualKwh: number | null;
  imageryQuality: string | null;
}
export interface SolarProfile extends SolarProfileInput {
  id: string;
  roofCheck: RoofCheckSummary | null;
  missing: string[];
}

export type RequestStatus = 'open' | 'accepted' | 'cancelled';
export type InviteStatus = 'offered' | 'accepted' | 'declined' | 'expired' | 'withdrawn';

export interface RequestSummary {
  id: string;
  status: RequestStatus;
  city: string;
  createdAt: string;
  invites: number;
  accepted: number;
}

export interface RequestCompany {
  inviteId: string;
  inviteStatus: InviteStatus;
  companyName: string;
  companySlug: string;
  level: string;
  ratingAvg: number | null;
  ratingCount: number;
  proposalId: string | null;
  proposalStatus: 'sent' | 'accepted' | 'withdrawn' | 'expired' | null;
  snapshot: ProposalSnapshot | null;
  completedAt: string | null;
  review: { opensAt: string; closesAt: string; canReview: boolean } | null;
}
export interface RequestDetail {
  id: string;
  status: RequestStatus;
  city: string;
  createdAt: string;
  notes: string | null;
  acceptedProposalId: string | null;
  avgMonthlyKwh: number;
  companies: RequestCompany[];
  /** The customer ticked "Show it in the marketplace". */
  onBoard: boolean;
  /** The customer chose the companies; VServe asks nobody else. */
  handPicked: boolean;
}
/** Places for companies in one request (request_places_left in the database). */
export const MAX_COMPANIES = 3;
export const placesLeft = (companies: Pick<RequestCompany, 'inviteStatus'>[]) =>
  Math.max(
    MAX_COMPANIES -
      companies.filter((c) => c.inviteStatus === 'offered' || c.inviteStatus === 'accepted').length,
    0,
  );

/** Why a company cannot take a customer (request_take_block in the database). */
export type TakeBlock =
  | 'sign_in'
  | 'not_company'
  | 'not_installer'
  | 'not_checked'
  | 'sample'
  | 'own'
  | 'have'
  | 'closed'
  | 'role'
  | 'full'
  | 'area';
/** A customer who chose to be shown. The card is only for checked installers, still without a name. */
export interface OpenCustomer {
  id: string;
  city: string;
  avgMonthlyKwh: number | null;
  budgetCentavos: number | null;
  placesLeft: number;
  sample: boolean;
  card: LeadCard['card'] | null;
  blocked: TakeBlock | null;
  leadId: string | null;
}

/** What a company sees before accepting: no name, phone, email or street address. */
export interface LeadCard {
  inviteId: string;
  status: InviteStatus;
  requestStatus: RequestStatus;
  offeredAt: string;
  expiresAt: string;
  leadId: string | null;
  card: {
    city: string;
    barangay: string | null;
    province: string | null;
    property_type: string | null;
    roof_type: string | null;
    utility: string | null;
    avg_monthly_kwh: number | null;
    daytime_share_pct: number | null;
    goal: string | null;
    timeline_months: number | null;
    budget_centavos: number | null;
    financing_interest: boolean;
    notes: string | null;
    roof: {
      source: string;
      est_kwp: number | null;
      max_panels: number | null;
      est_annual_kwh: number | null;
    } | null;
  };
  reasons: {
    level: string;
    /** The customer asked for this company by name. */
    chosen?: boolean;
    /** The company took a free place in the marketplace. */
    marketplace?: boolean;
    rating?: number;
    reviews?: number;
    response_hours?: number | null;
    distance_km?: number | null;
    area?: string;
  };
}

export interface MarketplaceSettings {
  accepting: boolean;
  monthlyCapacity: number | null;
  credits: number;
  ledger: { delta: number; reason: string; note: string | null; at: string }[];
}

export interface Review {
  id: string;
  companyName?: string;
  rating: number;
  body: string;
  reviewer: string;
  status: 'pending' | 'published' | 'hidden';
  flags: string[];
  systemKwp: number | null;
  billBeforeCentavos: number | null;
  billAfterCentavos: number | null;
  reply: string | null;
  createdAt: string;
  /** From a delivered shop order, not a solar job. */
  bought?: boolean;
}
export interface PublicReviews {
  items: {
    rating: number;
    body: string;
    reviewer: string;
    createdAt: string;
    systemKwp: number | null;
    reply: string | null;
    /** From a delivered shop order, not a solar job. */
    bought: boolean;
  }[];
  removed: number;
}

export const ReviewInputSchema = z.object({
  rating: z.number().int().min(1, 'Choose 1 to 5 stars.').max(5),
  body: z.string().trim().min(20, 'Write at least 20 characters.').max(2000),
  systemKwp: z.number().positive().max(1000).nullable(),
  billBeforeCentavos: z.number().int().min(0).nullable(),
  billAfterCentavos: z.number().int().min(0).nullable(),
});
export type ReviewInput = z.infer<typeof ReviewInputSchema>;

export const LEVEL_TEXT: Record<string, string> = {
  basic: 'Registered business',
  verified: 'Verified',
  pro: 'Pro',
  unverified: 'Not verified',
};
export const MISSING_TEXT: Record<string, string> = {
  address: 'your address',
  'map pin': 'a pin on your house',
  'roof type': 'your roof type',
  'monthly kWh': 'your monthly kWh',
  goal: 'your goal',
  budget: 'your budget',
  'roof check': 'the roof check',
  'name and mobile number': 'your name and mobile number (on Me)',
};
