/** The marketplace: posts technicians answer, and the list of checked companies (docs/marketplace.md). */
import { z } from 'zod';
import type { CompanyType } from '../companies/rules';
import { SERVICE_LABEL, type BookingStatus, type Service } from '../services/types';

/** Cleaning has fixed prices, so nobody posts it. Crew work is only for companies. */
export const POST_SERVICES = ['crew', 'repair', 'diagnostics', 'inspection'] as const;
export type PostService = (typeof POST_SERVICES)[number];
export const HOME_POST_SERVICES: readonly PostService[] = ['repair', 'diagnostics', 'inspection'];
export const POST_LABEL: Record<PostService, string> = {
  crew: 'Installation crew',
  repair: 'Repair',
  diagnostics: 'Inverter check',
  inspection: 'Inspection',
};

export const PostSchema = z.object({
  company_id: z.string().uuid().nullable(),
  service: z.enum(POST_SERVICES, { message: 'Choose the kind of work.' }),
  details: z
    .string()
    .trim()
    .min(10, 'Say what needs to be done, in 10 letters or more.')
    .max(1000, 'Use 1,000 letters or less.'),
  declared_kwp: z
    .number({ message: 'Enter the system size in kWp.' })
    .positive('Enter the system size in kWp.')
    .max(1000, 'Enter the system size in kWp, up to 1,000.'),
  people: z.number().int().min(1).max(20, 'Ask for 1 to 20 people.'),
  days: z.number().int().min(1).max(60, 'Choose 1 to 60 days.'),
  day_price_centavos: z
    .number()
    .int()
    .min(10_000, 'The pay is at least ₱100 a day.')
    .max(1_000_000_000)
    .nullable(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.'),
  visit_window: z.enum(['morning', 'afternoon']),
  address: z.string().trim().min(5, 'Enter the street address.').max(300),
  barangay: z.string().trim().max(80),
  city: z.string().trim().min(2, 'Enter the city or town.').max(80),
  province: z.string().trim().max(80),
  lat: z.number({ message: 'Set the location.' }).min(4).max(22),
  lng: z.number({ message: 'Set the location.' }).min(116).max(127),
  contact_phone: z.string().regex(/^\+639\d{9}$/),
  photo_path: z.string().max(300).nullable(),
  on_board: z.boolean(),
});
export type PostInput = z.infer<typeof PostSchema>;

/** Why someone cannot answer a post (market_answer_block in the database). */
export type PostBlock =
  | 'sign_in'
  | 'own'
  | 'not_technician'
  | 'not_checked'
  | 'sample'
  | 'closed'
  | 'full'
  | 'enough';
export interface PostCard {
  id: string;
  /** True: a homeowner asks for prices. False: a company looks for people. */
  home: boolean;
  service: PostService;
  company: string | null;
  companySlug: string | null;
  /** Homeowner words, barangay and photo: only for checked technicians and the poster. */
  details: string | null;
  photoPath: string | null;
  barangay: string | null;
  kwp: number;
  city: string;
  province: string | null;
  people: number;
  days: number;
  startDate: string;
  visitWindow: 'morning' | 'afternoon';
  dayPriceCentavos: number | null;
  techDayCentavos: number | null;
  answers: number;
  placesLeft: number;
  maxAnswers: number | null;
  status: 'open' | 'closed' | 'removed';
  removedNote: string | null;
  sample: boolean;
  onBoard: boolean;
  mine: boolean;
  distanceKm: number | null;
  blocked: PostBlock | null;
  myAnswer: { priceCentavos: number; note: string | null; picked: boolean } | null;
}
export interface PostAnswer {
  id: string;
  technicianId: string;
  name: string;
  city: string | null;
  licenceType: string | null;
  /** Has a public profile to open. */
  listed: boolean;
  jobsDone: number;
  ratingAvg: number | null;
  ratingCount: number;
  distanceKm: number | null;
  dayPriceCentavos: number;
  totalCentavos: number;
  note: string | null;
  bookingId: string | null;
  bookingStatus: BookingStatus | null;
  picked: boolean;
}
export interface MyPost {
  id: string;
  service: PostService;
  city: string;
  startDate: string;
  days: number;
  people: number;
  placesLeft: number;
  answers: number;
  status: 'open' | 'closed' | 'removed';
}
export interface MyAnswer {
  postId: string;
  service: PostService;
  company: string | null;
  city: string;
  startDate: string;
  days: number;
  techCentavos: number;
  state: 'waiting' | 'picked' | 'job' | 'other' | 'closed';
  bookingId: string | null;
}
export const ANSWER_STATE: Record<MyAnswer['state'], string> = {
  waiting: 'Waiting for their choice',
  picked: 'They picked you. Waiting for their payment',
  job: 'You have the job',
  other: 'They picked someone else',
  closed: 'Closed',
};

export type Serves = 'home' | 'business';
export interface CompanyPhoto {
  url: string;
  caption: string;
}
export interface CompanyCard {
  slug: string;
  name: string;
  type: CompanyType;
  level: 'basic' | 'verified' | 'pro';
  cities: string[];
  about: string | null;
  serves: Serves[];
  ratingAvg: number | null;
  ratingCount: number;
  /** Finished solar jobs, or delivered shop orders, through VServe Solar. */
  finished: number;
  brands: string[];
  items: number;
  photos: CompanyPhoto[];
  takesCustomers: boolean;
}
export interface CompanyQuery {
  kind?: 'installer' | 'supplier';
  city?: string;
  serves?: Serves;
  slug?: string;
}
export const ProfileSchema = z.object({
  about: z.string().trim().max(500, 'Use 500 letters or less.'),
  serves: z.array(z.enum(['home', 'business'])).max(2),
});
export const CaptionSchema = z
  .string()
  .trim()
  .min(3, 'Say what the photo shows, for example “Home, 5 kWp”.')
  .max(120, 'Use 120 letters or less.');
export interface OwnPhoto extends CompanyPhoto {
  id: string;
  company?: string;
}
export interface OrderReview {
  canReview: boolean;
  review: {
    rating: number;
    body: string;
    status: 'pending' | 'published' | 'hidden';
    reply: string | null;
  } | null;
}
export interface StaffPost {
  id: string;
  by: string;
  service: PostService;
  city: string;
  details: string;
  createdAt: string;
}

/** "Repair in Biñan", "Installation crew, 4 people". */
export const postTitle = (p: Pick<PostCard, 'service' | 'people'>) =>
  p.people > 1 ? `${POST_LABEL[p.service]}, ${p.people} people` : POST_LABEL[p.service];
/** The name the booking uses for the same work. */
export const bookingLabel = (s: PostService) => SERVICE_LABEL[s as Service];
/** "5 January", or "5 to 7 January". Dates are plain days in Manila, so no time zone is involved. */
export function postDates(start: string, days: number): string {
  const d = (n: number) => new Date(Date.parse(`${start}T00:00:00Z`) + n * 86_400_000);
  const part = (x: Date, o: Intl.DateTimeFormatOptions) =>
    x.toLocaleDateString('en-PH', { timeZone: 'UTC', ...o });
  const last = d(days - 1);
  const full = (x: Date) => `${part(x, { day: 'numeric' })} ${part(x, { month: 'long' })}`;
  if (days <= 1) return full(last);
  return d(0).getUTCMonth() === last.getUTCMonth()
    ? `${part(d(0), { day: 'numeric' })} to ${full(last)}`
    : `${full(d(0))} to ${full(last)}`;
}

export const starsText = (avg: number | null, count: number) =>
  avg !== null && count
    ? { big: `${avg.toFixed(1)} of 5`, small: `${count} ${count === 1 ? 'review' : 'reviews'}` }
    : { big: 'No reviews', small: 'yet' };

/** "Cabuyao, Biñan and San Pedro", with "and 4 more" when the list is long. */
export function placeList(cities: string[], max = 4): string {
  if (!cities.length) return '';
  const shown = cities.slice(0, max);
  const rest = cities.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
