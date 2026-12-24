/** Technician marketplace (docs/maintenance-spec.md). Money in integer centavos. */
import { z } from 'zod';

export const SERVICES = ['cleaning', 'inspection', 'diagnostics', 'repair', 'crew'] as const;
export type Service = (typeof SERVICES)[number];
/** What a homeowner can ask one technician for. Companies can hire for all of SERVICES. */
export const HOME_SERVICES: readonly Service[] = [
  'cleaning',
  'inspection',
  'diagnostics',
  'repair',
];
export const SERVICE_LABEL: Record<Service, string> = {
  cleaning: 'Panel cleaning',
  inspection: 'General inspection',
  diagnostics: 'Inverter diagnostics',
  repair: 'Repair or warranty visit',
  crew: 'Installation crew work',
};

export type BookingStatus =
  | 'quote_requested'
  | 'requested'
  | 'pick_again'
  | 'pending_payment'
  | 'payment_expired'
  | 'broadcasted'
  | 'no_technician'
  | 'accepted'
  | 'en_route'
  | 'in_progress'
  | 'awaiting_approval'
  | 'completed'
  | 'cancelled'
  | 'disputed';

export const STATUS_TEXT: Record<BookingStatus, string> = {
  quote_requested: 'Waiting for VServe to price your request',
  requested: 'Waiting for the technician to answer',
  pick_again: 'Pick another technician',
  pending_payment: 'Waiting for payment',
  payment_expired: 'Payment time ran out',
  broadcasted: 'Paid. Finding a technician',
  no_technician: 'No technician found. Full refund',
  accepted: 'Technician assigned',
  en_route: 'Technician on the way',
  in_progress: 'Work in progress',
  awaiting_approval: 'Done. Waiting for your approval',
  completed: 'Completed',
  cancelled: 'Cancelled',
  disputed: 'Under review by VServe',
};

export const DisputeKinds = [
  'no_show',
  'unable_to_perform',
  'unsafe_roof',
  'system_bigger',
  'issue',
  'cancel_after_accept',
] as const;
export type DisputeKind = (typeof DisputeKinds)[number];
export const DISPUTE_TEXT: Record<DisputeKind, string> = {
  no_show: 'Technician did not come',
  unable_to_perform: 'Technician could not do the work',
  unsafe_roof: 'Roof not safe to work on',
  system_bigger: 'System bigger than booked',
  issue: 'Problem with the work',
  cancel_after_accept: 'Customer asked to cancel',
};

/** Ticked by the technician before asking the customer to approve (all required). */
const CLEANING_CHECKLIST = [
  { key: 'panels_cleaned', label: 'All panels rinsed and cleaned' },
  { key: 'no_damage', label: 'Panels checked for cracks and damage (report any)' },
  { key: 'inverter_normal', label: 'Inverter shows normal status after cleaning' },
  { key: 'site_clean', label: 'Work area left clean' },
] as const;
const WORK_CHECKLIST = [
  { key: 'work_done', label: 'The agreed work is done' },
  { key: 'problems_told', label: 'The customer knows about any problem I found' },
  { key: 'site_clean', label: 'Work area left clean and safe' },
] as const;
export const checklistFor = (s: Service): readonly { key: string; label: string }[] =>
  s === 'cleaning' ? CLEANING_CHECKLIST : WORK_CHECKLIST;

export const BookingInputSchema = z.object({
  service: z.enum(SERVICES),
  declared_kwp: z.number().positive().max(1000),
  address: z.string().trim().min(5).max(300),
  barangay: z.string().trim().max(80),
  city: z.string().trim().min(2).max(80),
  province: z.string().trim().max(80),
  lat: z.number().min(4).max(22),
  lng: z.number().min(116).max(127),
  visit_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  visit_window: z.enum(['morning', 'afternoon']),
  contact_phone: z.string().regex(/^\+639\d{9}$/),
  notes: z.string().max(1000),
  roof_photo_path: z.string().max(300).nullable(),
  /** Picked by the customer; null sends the job to everyone nearby (or to VServe for a price). */
  technician_id: z.string().uuid().nullable(),
  /** Set when a company hires; its owner or an admin books. */
  company_id: z.string().uuid().nullable(),
  work_days: z.number().int().min(1).max(60),
});
export type BookingInput = z.infer<typeof BookingInputSchema>;

export interface BookingSummary {
  id: string;
  service: Service;
  status: BookingStatus;
  city: string;
  barangay: string | null;
  declaredKwp: number;
  visitDate: string;
  visitWindow: 'morning' | 'afternoon';
  priceCentavos: number | null;
  companyId: string | null;
  workDays: number;
  createdAt: string;
}

export type ReviewStatus = 'pending' | 'published' | 'hidden';
export interface TechReview {
  id: string;
  service: Service;
  rating: number;
  body: string;
  status: ReviewStatus;
  flags: string[];
  reply: string | null;
  createdAt: string;
  technician: string;
}
export interface PublicTechReviews {
  items: {
    rating: number;
    body: string;
    reviewer: string;
    service: Service;
    createdAt: string;
    reply: string | null;
  }[];
  removed: number;
}
export const TechReviewSchema = z.object({
  rating: z
    .number({ message: 'Choose 1 to 5 stars.' })
    .int()
    .min(1, 'Choose 1 to 5 stars.')
    .max(5, 'Choose 1 to 5 stars.'),
  body: z
    .string()
    .trim()
    .min(20, 'Write at least 20 characters.')
    .max(2000, 'Write 2,000 characters or less.'),
});
/** Reviews stay open this long after the job is completed (the database checks it again). */
export const REVIEW_DAYS = 180;

export interface BookingDetail extends BookingSummary {
  role: 'customer' | 'technician' | 'admin';
  address: string;
  province: string | null;
  contactPhone: string;
  notes: string | null;
  roofPhotoPath: string | null;
  techCentavos: number | null;
  paymentDueAt: string | null;
  paidAt: string | null;
  reschedules: number;
  checklist: Record<string, boolean>;
  technician: { name: string; phone: string | null } | null;
  /** What the customer wrote about this job, and whether they still can. */
  review: Pick<TechReview, 'rating' | 'body' | 'status' | 'reply'> | null;
  canReview: boolean;
  /** Asked by the customer, not yet confirmed. */
  picked: { id: string; name: string } | null;
  photos: { kind: 'before' | 'after'; path: string }[];
  history: { from: string | null; to: string; role: string; note: string | null; at: string }[];
  refunds: { amountCentavos: number; reason: string; status: string }[];
  dispute: {
    kind: DisputeKind;
    body: string | null;
    status: string;
    resolution: string | null;
  } | null;
}

export interface Job {
  id: string;
  service: Service;
  barangay: string | null;
  city: string;
  declaredKwp: number;
  visitDate: string;
  visitWindow: 'morning' | 'afternoon';
  roofPhotoPath: string | null;
  payoutCentavos: number;
  distanceKm: number;
}

/** A technician who chose to be shown (technician_directory). */
export interface TechProfile {
  id: string;
  kind: 'individual' | 'company';
  name: string;
  city: string | null;
  licenceType: string | null;
  bio: string | null;
  work: Service[];
  dayRateCentavos: number | null;
  jobsDone: number;
  ratingAvg: number | null;
  ratingCount: number;
  companySlug: string | null;
  distanceKm: number | null;
}
export interface DirectoryQuery {
  service?: Service;
  city?: string;
  /** The caller's own booking: gives distances. */
  bookingId?: string;
  id?: string;
}
/** What a picked technician sees before the job is paid. */
export interface TechRequest {
  id: string;
  status: 'requested' | 'pending_payment';
  service: Service;
  barangay: string | null;
  city: string;
  declaredKwp: number;
  visitDate: string;
  visitWindow: 'morning' | 'afternoon';
  workDays: number;
  notes: string | null;
  hiredBy: string | null;
  priceCentavos: number | null;
  techCentavos: number | null;
  answerBy: string;
  distanceKm: number | null;
  dayRateCentavos: number | null;
  feePct: number;
}
export const ListingSchema = z.object({
  listed: z.boolean(),
  bio: z.string().trim().max(500),
  work: z.array(z.enum(SERVICES)).max(5),
  day_rate_centavos: z.number().int().min(10_000).max(10_000_000).nullable(),
});
export type Listing = z.infer<typeof ListingSchema>;

export type TechStatus = 'not_submitted' | 'pending_review' | 'approved' | 'rejected' | 'suspended';
export interface Technician {
  id: string;
  kind: 'individual' | 'company';
  companyId: string | null;
  displayName: string;
  phone: string | null;
  licenceType: 'PRC REE' | 'PRC RME' | 'TESDA' | null;
  licenceNo: string | null;
  licenceExpiry: string | null;
  idDocumentPath: string | null;
  licenceDocumentPath: string | null;
  lat: number | null;
  lng: number | null;
  baseCity: string | null;
  status: TechStatus;
  statusReason: string | null;
  strikes: number;
  listing: Listing;
}

export const TechnicianInputSchema = z.object({
  kind: z.enum(['individual', 'company']),
  company_id: z.string().uuid().nullable(),
  display_name: z.string().trim().min(2).max(120),
  phone_e164: z
    .string()
    .regex(/^\+639\d{9}$/)
    .nullable(),
  licence_type: z.enum(['PRC REE', 'PRC RME', 'TESDA']).nullable(),
  licence_no: z.string().trim().max(40).nullable(),
  licence_expiry: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  id_document_path: z.string().max(300).nullable(),
  licence_document_path: z.string().max(300).nullable(),
  lat: z.number().min(4).max(22).nullable(),
  lng: z.number().min(116).max(127).nullable(),
  base_city: z.string().trim().max(80).nullable(),
});
export type TechnicianInput = z.infer<typeof TechnicianInputSchema>;

export interface AdminQueue {
  reviews: TechReview[];
  applications: Technician[];
  quoteRequests: BookingSummary[];
  disputes: (BookingSummary & { dispute: NonNullable<BookingDetail['dispute']> })[];
  refunds: {
    bookingId: string;
    amountCentavos: number;
    reason: string;
    status: string;
    createdAt: string;
  }[];
  payouts: {
    bookingId: string;
    technician: string;
    amountCentavos: number;
    status: string;
    createdAt: string;
  }[];
}
