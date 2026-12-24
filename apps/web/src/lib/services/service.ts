import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { createSupabaseServerClient } from '../supabase/server';
import type {
  AdminQueue,
  BookingDetail,
  BookingInput,
  BookingStatus,
  BookingSummary,
  DirectoryQuery,
  DisputeKind,
  Job,
  Listing,
  PublicTechReviews,
  Service,
  Technician,
  TechnicianInput,
  TechProfile,
  TechRequest,
  TechReview,
} from './types';
import { REVIEW_DAYS } from './types';

export type SR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface MarketService {
  price(
    service: Service,
    kwp: number,
  ): Promise<{ priceCentavos: number; techCentavos: number } | null>;
  /** Latest published cleaning tiers, smallest first (customers see the price only). */
  priceTable(): Promise<{ maxKwp: number; priceCentavos: number; techCentavos: number }[]>;
  createBooking(i: BookingInput): Promise<SR<string>>;
  /** The caller's own bookings; jobs hired for a company are in companyBookings. */
  myBookings(): Promise<BookingSummary[]>;
  companyBookings(companyId: string): Promise<BookingSummary[]>;
  directory(q: DirectoryQuery): Promise<TechProfile[]>;
  /** Null opens the job to everyone nearby (or asks VServe for a price). */
  pick(id: string, technicianId: string | null): Promise<SR>;
  requests(): Promise<TechRequest[]>;
  answer(id: string, yes: boolean, priceCentavos: number | null, note: string): Promise<SR>;
  saveListing(l: Listing): Promise<SR>;
  booking(id: string): Promise<BookingDetail | null>;
  transition(id: string, to: BookingStatus, note?: string, kind?: DisputeKind): Promise<SR>;
  reschedule(id: string, date: string, window: 'morning' | 'afternoon'): Promise<SR>;
  checkout(id: string): Promise<SR<{ url: string }>>;
  /** Test stand-in only: behaves like a verified PayMongo webhook. */
  devPay?(id: string): Promise<SR>;
  myTechnician(): Promise<Technician | null>;
  saveTechnician(i: TechnicianInput, submit: boolean): Promise<SR<string>>;
  openJobs(): Promise<Job[]>;
  myJobs(): Promise<BookingSummary[]>;
  addPhoto(id: string, kind: 'before' | 'after', file: File): Promise<SR>;
  saveChecklist(id: string, items: Record<string, boolean>): Promise<SR>;
  upload(folder: string, file: File): Promise<SR<string>>;
  signedUrls(paths: string[]): Promise<Record<string, string>>;
  adminQueue(): Promise<AdminQueue>;
  review(
    techId: string,
    decision: 'approved' | 'rejected' | 'suspended',
    reason: string,
  ): Promise<SR>;
  /** The technician's part is worked out from the fee; nobody types it. */
  priceQuote(id: string, priceCentavos: number): Promise<SR>;
  /** 'pending' means VServe checks it before it is shown. */
  submitReview(
    bookingId: string,
    rating: number,
    body: string,
  ): Promise<SR<'published' | 'pending'>>;
  publicReviews(technicianId: string): Promise<PublicTechReviews>;
  /** Reviews of the caller, as a technician. */
  myReviews(): Promise<TechReview[]>;
  replyReview(reviewId: string, text: string): Promise<SR>;
  moderateReview(reviewId: string, publish: boolean, note: string): Promise<SR>;
  resolve(
    id: string,
    outcome: 'completed' | 'broadcasted' | 'cancelled',
    refundCentavos: number | null,
    note: string,
    strike: boolean,
  ): Promise<SR>;
}

const MESSAGES: Record<string, string> = {
  'sign in first': 'Sign in first.',
  'location must be in the Philippines': 'Set the pin on your house in the Philippines.',
  'choose a date from tomorrow to 60 days ahead': 'Choose a date from tomorrow to 60 days ahead.',
  'application incomplete': 'Fill in every field and upload your ID and licence before sending.',
  'only the company owner or an admin can apply for the company':
    'Only the company owner or an admin can apply for the company.',
  'suspended technicians cannot change their application':
    'Your account is suspended. Contact VServe.',
  'only approved technicians can accept jobs': 'Only approved technicians can accept jobs.',
  'your licence has expired': 'Your licence has expired. Update it to take jobs.',
  'this job was taken or is no longer open': 'Another technician took this job first.',
  'you cannot take your own booking': 'You cannot take your own booking.',
  'this is a sample': 'Sample accounts and real people cannot book each other.',
  'this job is outside your area': 'This job is outside your area.',
  'take at least 2 before photos': 'Take at least 2 photos before you start.',
  'take at least 2 after photos': 'Take at least 2 photos when you finish.',
  'finish the checklist': 'Tick every checklist item first.',
  'that change is not allowed now': 'That is not possible at this step.',
  'too late to reschedule': 'It is too late to change the date.',
  'one free reschedule only; contact VServe': 'You already changed the date once. Contact VServe.',
  'not the time for these photos': 'Not the time for these photos.',
  'start the job first': 'Start the job first.',
  'reviews are not open for this job':
    'You can review a job once, from when it is completed until 180 days later.',
  'choose 1 to 5 stars': 'Choose 1 to 5 stars.',
  'write 20 to 2000 characters': 'Write 20 to 2,000 characters.',
  'review not found': 'That review was not found.',
  'reply after the review is published': 'You can reply once the review is public.',
  'you already replied': 'You already replied to this review.',
  'write a reply': 'Write a reply.',
  'bad price': 'Enter a price from ₱100.',
  'admins only': 'VServe admins only.',
  'give a reason': 'Give a reason.',
  'write what was decided': 'Write what was decided.',
  'refund must be between 0 and the price': 'The refund must be between ₱0 and the price.',
  'booking not found': 'That booking was not found.',
  'choose the work you do': 'Choose the work you do, so people can find you.',
  'leave phone numbers, emails and links out':
    'Leave phone numbers, emails and links out. Customers get your number once a job is paid.',
  'apply as a technician first': 'Apply as a technician first.',
  'only the company owner or an admin can change this':
    'Only the company owner or an admin can change this.',
  'only the company owner or an admin can hire': 'Only the company owner or an admin can hire.',
  'this technician is not taking requests':
    'This technician is not taking requests now. Pick someone else.',
  'this technician does not do that work': 'This technician does not do that work.',
  'pick a technician first': 'Pick a technician first.',
  'enter your price': 'Enter your price, at least ₱100.',
  'the visit date is too close; book again with a new date':
    'The visit date is too close. Close this booking and book again with a new date.',
};
const friendly = (m: string | undefined) => MESSAGES[m ?? ''] ?? 'Something went wrong. Try again.';
const ok = <T>(value: T): SR<T> => ({ ok: true, value });

type Row = Record<string, unknown>;
const summary = (r: Row): BookingSummary => ({
  id: r.id as string,
  service: r.service as Service,
  status: r.status as BookingStatus,
  city: r.city as string,
  barangay: (r.barangay as string | null) ?? null,
  declaredKwp: Number(r.declared_kwp),
  visitDate: r.visit_date as string,
  visitWindow: r.visit_window as 'morning' | 'afternoon',
  priceCentavos: r.price_centavos === null ? null : Number(r.price_centavos),
  companyId: (r.company_id as string | null) ?? null,
  workDays: Number(r.work_days ?? 1),
  createdAt: r.created_at as string,
});
const tech = (r: Row): Technician => ({
  id: r.id as string,
  kind: r.kind as 'individual' | 'company',
  companyId: (r.company_id as string | null) ?? null,
  displayName: r.display_name as string,
  phone: (r.phone_e164 as string | null) ?? null,
  licenceType: (r.licence_type as Technician['licenceType']) ?? null,
  licenceNo: (r.licence_no as string | null) ?? null,
  licenceExpiry: (r.licence_expiry as string | null) ?? null,
  idDocumentPath: (r.id_document_path as string | null) ?? null,
  licenceDocumentPath: (r.licence_document_path as string | null) ?? null,
  lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
  lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
  baseCity: (r.base_city as string | null) ?? null,
  status: r.status as Technician['status'],
  statusReason: (r.status_reason as string | null) ?? null,
  strikes: Number(r.strikes ?? 0),
  listing: {
    listed: Boolean(r.listed),
    bio: (r.bio as string | null) ?? '',
    work: (r.work as Service[] | null) ?? [],
    day_rate_centavos: r.day_rate_centavos ? Number(r.day_rate_centavos) : null,
  },
});
const techReview = (r: Row): TechReview => ({
  id: r.id as string,
  service: (r.service_bookings as { service: Service } | null)?.service ?? 'cleaning',
  rating: Number(r.rating),
  body: r.body as string,
  status: r.status as TechReview['status'],
  flags: (r.flags as string[]) ?? [],
  reply: (r.reply as string | null) ?? null,
  createdAt: r.created_at as string,
  technician: (r.technicians as { display_name: string } | null)?.display_name ?? 'Technician',
});
const REVIEW_COLS =
  'id, rating, body, status, flags, reply, created_at, technicians(display_name), service_bookings(service)';
const SUMMARY_COLS =
  'id, service, status, city, barangay, declared_kwp, visit_date, visit_window, price_centavos, company_id, work_days, created_at';
const ext = (f: File) =>
  f.type === 'image/png'
    ? 'png'
    : f.type === 'image/webp'
      ? 'webp'
      : f.type === 'application/pdf'
        ? 'pdf'
        : 'jpg';
const FILE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

class SupabaseMarket implements MarketService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async price(service: Service, kwp: number) {
    const { data } = await (
      await this.db()
    ).rpc('service_price', { p_service: service, p_kwp: kwp });
    const r = Array.isArray(data) ? data[0] : null;
    return r
      ? { priceCentavos: Number(r.price_centavos), techCentavos: Number(r.tech_centavos) }
      : null;
  }
  async priceTable() {
    const { data } = await (await this.db())
      .from('service_prices')
      .select('version, max_kwp, price_centavos, tech_centavos')
      .eq('service', 'cleaning')
      .order('version', { ascending: false })
      .order('max_kwp');
    const latest = data?.[0]?.version;
    return (data ?? [])
      .filter((r) => r.version === latest)
      .map((r) => ({
        maxKwp: Number(r.max_kwp),
        priceCentavos: Number(r.price_centavos),
        techCentavos: Number(r.tech_centavos),
      }));
  }
  async createBooking(i: BookingInput): Promise<SR<string>> {
    const { data, error } = await (await this.db()).rpc('create_booking', { p: i });
    return error ? { ok: false, message: friendly(error.message) } : ok(data as string);
  }
  async myBookings() {
    const db = await this.db();
    const { data: u } = await db.auth.getUser();
    if (!u.user) return [];
    const { data } = await db
      .from('service_bookings')
      .select(SUMMARY_COLS)
      .eq('customer_id', u.user.id)
      .is('company_id', null)
      .order('created_at', { ascending: false });
    return (data ?? []).map(summary);
  }
  async companyBookings(companyId: string) {
    const { data } = await (await this.db())
      .from('service_bookings')
      .select(SUMMARY_COLS)
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    return (data ?? []).map(summary);
  }
  async directory(q: DirectoryQuery): Promise<TechProfile[]> {
    const { data } = await (
      await this.db()
    ).rpc('technician_directory', {
      p_service: q.service ?? null,
      p_city: q.city ?? null,
      p_booking: q.bookingId ?? null,
      p_id: q.id ?? null,
    });
    return (data ?? []).map((r: Row) => ({
      id: r.id as string,
      kind: r.kind as TechProfile['kind'],
      name: r.display_name as string,
      city: (r.base_city as string | null) ?? null,
      licenceType: (r.licence_type as string | null) ?? null,
      bio: (r.bio as string | null) ?? null,
      work: r.work as Service[],
      dayRateCentavos: r.day_rate_centavos === null ? null : Number(r.day_rate_centavos),
      jobsDone: Number(r.jobs_done),
      ratingAvg: r.rating_avg === null || r.rating_avg === undefined ? null : Number(r.rating_avg),
      ratingCount: Number(r.rating_count ?? 0),
      companySlug: (r.company_slug as string | null) ?? null,
      distanceKm: r.distance_km === null ? null : Number(r.distance_km),
    }));
  }
  private async call(fn: string, args: Row): Promise<SR> {
    const { error } = await (await this.db()).rpc(fn, args);
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
  pick(id: string, technicianId: string | null) {
    return this.call('pick_technician', { p_booking: id, p_technician: technicianId });
  }
  answer(id: string, yes: boolean, price: number | null, note: string) {
    return this.call('answer_request', {
      p_booking: id,
      p_accept: yes,
      p_price: price,
      p_note: note,
    });
  }
  saveListing(l: Listing) {
    return this.call('save_technician_listing', { p: l });
  }
  async requests(): Promise<TechRequest[]> {
    const { data } = await (await this.db()).rpc('technician_requests');
    return (data ?? []).map((r: Row) => ({
      id: r.id as string,
      status: r.status as TechRequest['status'],
      service: r.service as Service,
      barangay: (r.barangay as string | null) ?? null,
      city: r.city as string,
      declaredKwp: Number(r.declared_kwp),
      visitDate: r.visit_date as string,
      visitWindow: r.visit_window as 'morning' | 'afternoon',
      workDays: Number(r.work_days),
      notes: (r.notes as string | null) ?? null,
      hiredBy: (r.hired_by as string | null) ?? null,
      priceCentavos: r.price_centavos === null ? null : Number(r.price_centavos),
      techCentavos: r.tech_centavos === null ? null : Number(r.tech_centavos),
      answerBy: r.answer_by as string,
      distanceKm: r.distance_km === null ? null : Number(r.distance_km),
      dayRateCentavos: r.day_rate_centavos === null ? null : Number(r.day_rate_centavos),
      feePct: Number(r.fee_pct),
    }));
  }
  async booking(id: string): Promise<BookingDetail | null> {
    const db = await this.db();
    const { data: b } = await db.from('service_bookings').select('*').eq('id', id).maybeSingle();
    if (!b) return null;
    const { data: u } = await db.auth.getUser();
    const [h, p, r, d, t, pk, rv] = await Promise.all([
      db
        .from('booking_history')
        .select('from_status, to_status, actor_role, note, created_at')
        .eq('booking_id', id)
        .order('created_at'),
      db.from('booking_photos').select('kind, path').eq('booking_id', id).order('created_at'),
      db.from('refunds').select('amount_centavos, reason, status').eq('booking_id', id),
      db
        .from('booking_disputes')
        .select('kind, body, status, resolution')
        .eq('booking_id', id)
        .order('created_at', { ascending: false })
        .limit(1),
      db.rpc('booking_technician', { p_booking: id }),
      db.rpc('booking_pick', { p_booking: id }),
      db
        .from('technician_reviews')
        .select('rating, body, status, reply')
        .eq('booking_id', id)
        .maybeSingle(),
    ]);
    const pr = Array.isArray(pk.data) ? pk.data[0] : null;
    // Company jobs belong to the company's owner and admins, not only to the person who booked.
    const mine = b.company_id
      ? Boolean(
          (await db.rpc('has_role', { target: b.company_id, roles: ['owner', 'admin'] })).data,
        )
      : b.customer_id === u.user?.id;
    const tr = Array.isArray(t.data) ? t.data[0] : null;
    const role: BookingDetail['role'] = mine
      ? 'customer'
      : b.technician_id && (await this.myTechnician())?.id === b.technician_id
        ? 'technician'
        : 'admin';
    return {
      ...summary(b),
      role,
      address: b.address,
      province: b.province,
      contactPhone: b.contact_phone,
      notes: b.notes,
      roofPhotoPath: b.roof_photo_path,
      techCentavos: b.tech_centavos === null ? null : Number(b.tech_centavos),
      paymentDueAt: b.payment_due_at,
      paidAt: b.paid_at,
      reschedules: b.reschedules,
      checklist: (b.checklist ?? {}) as Record<string, boolean>,
      technician: tr ? { name: tr.display_name, phone: tr.phone_e164 } : null,
      review: (rv.data as BookingDetail['review']) ?? null,
      canReview:
        role === 'customer' &&
        b.status === 'completed' &&
        Boolean(b.technician_id) &&
        !rv.error &&
        !rv.data &&
        Date.now() - Date.parse(b.completed_at) < REVIEW_DAYS * 86_400_000,
      picked: !tr && pr ? { id: pr.technician_id, name: pr.display_name } : null,
      photos: (p.data ?? []) as BookingDetail['photos'],
      history: (h.data ?? []).map((x) => ({
        from: x.from_status,
        to: x.to_status,
        role: x.actor_role,
        note: x.note,
        at: x.created_at,
      })),
      refunds: (r.data ?? []).map((x) => ({
        amountCentavos: Number(x.amount_centavos),
        reason: x.reason,
        status: x.status,
      })),
      dispute: d.data?.[0] ? (d.data[0] as BookingDetail['dispute']) : null,
    };
  }
  async transition(id: string, to: BookingStatus, note?: string, kind?: DisputeKind): Promise<SR> {
    const { error } = await (
      await this.db()
    ).rpc('transition_booking', {
      p_booking: id,
      p_to: to,
      p_note: note ?? null,
      p_dispute_kind: kind ?? null,
    });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
  async reschedule(id: string, date: string, window: 'morning' | 'afternoon'): Promise<SR> {
    const { error } = await (
      await this.db()
    ).rpc('reschedule_booking', { p_booking: id, p_date: date, p_window: window });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
  async checkout(id: string): Promise<SR<{ url: string }>> {
    const { data, error } = await (
      await this.db()
    ).functions.invoke('create-checkout', { body: { bookingId: id } });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return {
        ok: false,
        message:
          status === 503
            ? 'Online payment is not switched on yet. VServe will contact you.'
            : status === 409
              ? 'This booking can no longer be paid.'
              : 'Could not open the payment page. Try again.',
      };
    }
    return ok({ url: (data as { url: string }).url });
  }
  async myTechnician(): Promise<Technician | null> {
    const db = await this.db();
    const { data } = await db.rpc('my_technician');
    const r = Array.isArray(data) ? data[0] : data;
    if (!r?.id) return null;
    const { data: loc } = await db
      .from('technicians')
      .select('lat:tech_lat, lng:tech_lng')
      .eq('id', r.id)
      .maybeSingle();
    return tech({ ...r, ...(loc ?? {}) });
  }
  async saveTechnician(i: TechnicianInput, submit: boolean): Promise<SR<string>> {
    const { data, error } = await (
      await this.db()
    ).rpc('save_technician', { p: i, p_submit: submit });
    return error ? { ok: false, message: friendly(error.message) } : ok(data as string);
  }
  async openJobs(): Promise<Job[]> {
    const { data } = await (await this.db()).rpc('open_jobs');
    return (data ?? []).map((r: Row) => ({
      id: r.id as string,
      service: r.service as Service,
      barangay: (r.barangay as string | null) ?? null,
      city: r.city as string,
      declaredKwp: Number(r.declared_kwp),
      visitDate: r.visit_date as string,
      visitWindow: r.visit_window as 'morning' | 'afternoon',
      roofPhotoPath: (r.roof_photo_path as string | null) ?? null,
      payoutCentavos: Number(r.payout_centavos),
      distanceKm: Number(r.distance_km),
    }));
  }
  async myJobs() {
    const t = await this.myTechnician();
    if (!t) return [];
    const { data } = await (await this.db())
      .from('service_bookings')
      .select(SUMMARY_COLS)
      .eq('technician_id', t.id)
      .order('visit_date');
    return (data ?? []).map(summary);
  }
  async addPhoto(id: string, kind: 'before' | 'after', file: File): Promise<SR> {
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024)
      return { ok: false, message: 'Use a photo under 10 MB.' };
    const db = await this.db();
    const path = `bookings/${id}/${kind}-${randomUUID()}.${ext(file)}`;
    const up = await db.storage
      .from('service-files')
      .upload(path, file, { contentType: file.type });
    if (up.error) return { ok: false, message: 'Could not upload the photo. Try again.' };
    const { error } = await db.rpc('add_booking_photo', {
      p_booking: id,
      p_kind: kind,
      p_path: path,
    });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
  async saveChecklist(id: string, items: Record<string, boolean>): Promise<SR> {
    const { error } = await (
      await this.db()
    ).rpc('save_checklist', { p_booking: id, p_items: items });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
  async upload(folder: string, file: File): Promise<SR<string>> {
    if (!FILE_TYPES.has(file.type) || file.size > 10 * 1024 * 1024)
      return { ok: false, message: 'Use a JPG, PNG or PDF under 10 MB.' };
    const db = await this.db();
    const path = `${folder}/${randomUUID()}.${ext(file)}`;
    const { error } = await db.storage
      .from('service-files')
      .upload(path, file, { contentType: file.type });
    return error ? { ok: false, message: 'Could not upload the file. Try again.' } : ok(path);
  }
  async signedUrls(paths: string[]) {
    if (!paths.length) return {};
    const { data } = await (await this.db()).storage
      .from('service-files')
      .createSignedUrls(paths, 600);
    return Object.fromEntries(
      (data ?? []).flatMap((x) => (x.signedUrl && x.path ? [[x.path, x.signedUrl] as const] : [])),
    );
  }
  async adminQueue(): Promise<AdminQueue> {
    const db = await this.db();
    const [apps, quotes, disputes, refunds, payouts, reviews] = await Promise.all([
      db
        .from('technicians')
        .select('*, lat:tech_lat, lng:tech_lng')
        .in('status', ['pending_review'])
        .order('updated_at'),
      db
        .from('service_bookings')
        .select(SUMMARY_COLS)
        .eq('status', 'quote_requested')
        .order('created_at'),
      db
        .from('service_bookings')
        .select(`${SUMMARY_COLS}, booking_disputes(kind, body, status, resolution)`)
        .eq('status', 'disputed'),
      db
        .from('refunds')
        .select('booking_id, amount_centavos, reason, status, created_at')
        .eq('status', 'pending')
        .order('created_at'),
      db
        .from('payouts')
        .select('booking_id, amount_centavos, status, created_at, technicians(display_name)')
        .eq('status', 'pending')
        .order('created_at'),
      db.from('technician_reviews').select(REVIEW_COLS).eq('status', 'pending').order('created_at'),
    ]);
    return {
      reviews: (reviews.data ?? []).map((r) => techReview(r as unknown as Row)),
      applications: (apps.data ?? []).map(tech),
      quoteRequests: (quotes.data ?? []).map(summary),
      disputes: (disputes.data ?? []).map((r) => ({
        ...summary(r),
        dispute:
          ((r.booking_disputes as BookingDetail['dispute'][]) ?? []).find(
            (x) => x?.status === 'open',
          ) ?? (r.booking_disputes as BookingDetail['dispute'][])[0]!,
      })),
      refunds: (refunds.data ?? []).map((r) => ({
        bookingId: r.booking_id,
        amountCentavos: Number(r.amount_centavos),
        reason: r.reason,
        status: r.status,
        createdAt: r.created_at,
      })),
      payouts: (payouts.data ?? []).map((r) => ({
        bookingId: r.booking_id,
        technician:
          (r.technicians as unknown as { display_name: string } | null)?.display_name ??
          'Technician',
        amountCentavos: Number(r.amount_centavos),
        status: r.status,
        createdAt: r.created_at,
      })),
    };
  }
  async review(
    techId: string,
    decision: 'approved' | 'rejected' | 'suspended',
    reason: string,
  ): Promise<SR> {
    const { error } = await (
      await this.db()
    ).rpc('review_technician', { p_tech: techId, p_decision: decision, p_reason: reason });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
  priceQuote(id: string, price: number) {
    // p_tech is no longer read: the database applies the fee.
    return this.call('price_quote_request', { p_booking: id, p_price: price, p_tech: price });
  }
  async submitReview(
    id: string,
    rating: number,
    body: string,
  ): Promise<SR<'published' | 'pending'>> {
    const { data, error } = await (
      await this.db()
    ).rpc('submit_technician_review', { p_booking: id, p_rating: rating, p_body: body });
    return error
      ? { ok: false, message: friendly(error.message) }
      : ok(data as 'published' | 'pending');
  }
  async publicReviews(technicianId: string): Promise<PublicTechReviews> {
    const { data } = await (
      await this.db()
    ).rpc('technician_public_reviews', { p_id: technicianId });
    const rows = (data ?? []) as Row[];
    return {
      items: rows.map((r) => ({
        rating: Number(r.rating),
        body: r.body as string,
        reviewer: r.reviewer as string,
        service: r.service as Service,
        createdAt: r.created_at as string,
        reply: (r.reply as string | null) ?? null,
      })),
      removed: Number(rows[0]?.removed ?? 0),
    };
  }
  async myReviews(): Promise<TechReview[]> {
    const t = await this.myTechnician();
    if (!t) return [];
    const { data } = await (await this.db())
      .from('technician_reviews')
      .select(REVIEW_COLS)
      .eq('technician_id', t.id)
      .order('created_at', { ascending: false });
    return (data ?? []).map((r) => techReview(r as unknown as Row));
  }
  replyReview(reviewId: string, text: string) {
    return this.call('reply_technician_review', { p_review: reviewId, p_text: text });
  }
  moderateReview(reviewId: string, publish: boolean, note: string) {
    return this.call('moderate_technician_review', {
      p_review: reviewId,
      p_publish: publish,
      p_note: note,
    });
  }
  async resolve(
    id: string,
    outcome: 'completed' | 'broadcasted' | 'cancelled',
    refund: number | null,
    note: string,
    strike: boolean,
  ): Promise<SR> {
    const { error } = await (
      await this.db()
    ).rpc('resolve_dispute', {
      p_booking: id,
      p_outcome: outcome,
      p_refund: refund,
      p_note: note,
      p_strike: strike,
    });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
  }
}

// ---------------------------------------------------------------- local test stand-in (mirrors the database rules)
interface FakeBooking {
  id: string;
  customerId: string;
  input: BookingInput;
  status: BookingStatus;
  priceCentavos: number | null;
  techCentavos: number | null;
  paymentDueAt: string | null;
  paidAt: string | null;
  broadcastAt: string | null;
  radiusKm: number;
  technicianId: string | null;
  requestedId: string | null;
  requestedAt: string | null;
  reschedules: number;
  checklist: Record<string, boolean>;
  photos: { kind: 'before' | 'after'; path: string }[];
  history: BookingDetail['history'];
  refunds: BookingDetail['refunds'];
  dispute: BookingDetail['dispute'];
  payout: number | null;
  createdAt: string;
}
interface FakeTech extends Technician {
  profileId: string | null;
}
interface FakeReview extends TechReview {
  bookingId: string;
  technicianId: string;
  reviewer: string;
}
interface MStore {
  reviews: Map<string, FakeReview>;
  bookings: Map<string, FakeBooking>;
  techs: Map<string, FakeTech>;
  files: Map<string, { type: string; owner: string }>;
}
const g = globalThis as unknown as { __vsFakeMarket?: MStore };
export const fakeMarket: MStore = (g.__vsFakeMarket ??= {
  reviews: new Map(),
  bookings: new Map(),
  techs: new Map(),
  files: new Map(),
});
const PRICES = [
  { max: 3, price: 150000 },
  { max: 5, price: 250000 },
  { max: 10, price: 400000 },
];
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(r(b.lat - a.lat) / 2) ** 2 +
    Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};
/** The 5% fee (service.fee_pct in the database). */
const fee = (price: number) => price - Math.round(price * 0.05);
/** Pulled towards 4.0 until there are several reviews (docs/trust.md). */
const score = (t: { ratingAvg: number | null; ratingCount: number }) =>
  (t.ratingCount * (t.ratingAvg ?? 0) + 5 * 4) / (t.ratingCount + 5);
const todayManila = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const addDays = (iso: string, d: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
const fail = (m: string): SR<never> => ({ ok: false, message: friendly(m) });

class FakeMarket implements MarketService {
  private auth = new FakeAccountService();
  private async uid() {
    return this.auth.currentUserId();
  }
  private async isAdmin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  private actsFor(t: FakeTech | undefined, uid: string | null) {
    if (!t || !uid) return false;
    if (t.kind === 'individual') return t.profileId === uid;
    return fakeCompanies.members.some(
      (m) =>
        m.companyId === t.companyId &&
        m.profileId === uid &&
        ['owner', 'admin', 'installer'].includes(m.role),
    );
  }
  private owns(b: FakeBooking, uid: string | null) {
    return b.input.company_id ? this.manages(b.input.company_id, uid) : b.customerId === uid;
  }
  private manages(companyId: string, uid: string | null) {
    return fakeCompanies.members.some(
      (m) =>
        m.companyId === companyId && m.profileId === uid && ['owner', 'admin'].includes(m.role),
    );
  }
  private checkPick(techId: string, service: Service, companyId: string | null, uid: string) {
    const t = fakeMarket.techs.get(techId);
    if (
      !t ||
      t.status !== 'approved' ||
      !t.listing.listed ||
      (t.licenceExpiry ?? '') < todayManila()
    )
      return 'this technician is not taking requests';
    if (!t.listing.work.includes(service)) return 'this technician does not do that work';
    if (this.actsFor(t, uid) || (companyId && t.companyId === companyId))
      return 'you cannot take your own booking';
    return null;
  }
  private rating(techId: string) {
    const all = [...fakeMarket.reviews.values()].filter(
      (r) => r.technicianId === techId && r.status === 'published',
    );
    return {
      ratingAvg: all.length ? all.reduce((a, r) => a + r.rating, 0) / all.length : null,
      ratingCount: all.length,
    };
  }
  async companyBookings(companyId: string) {
    if (!this.manages(companyId, await this.uid())) return [];
    return [...fakeMarket.bookings.values()]
      .filter((b) => b.input.company_id === companyId)
      .reverse()
      .map((b) => this.sum(b));
  }
  async directory(q: DirectoryQuery): Promise<TechProfile[]> {
    const b = q.bookingId ? fakeMarket.bookings.get(q.bookingId) : undefined;
    const from = b && this.owns(b, await this.uid()) ? b.input : null;
    return [...fakeMarket.techs.values()]
      .filter(
        (t) =>
          t.status === 'approved' &&
          t.listing.listed &&
          (t.licenceExpiry ?? '') >= todayManila() &&
          (!q.id || t.id === q.id) &&
          (!q.service || t.listing.work.includes(q.service)) &&
          (!q.city?.trim() ||
            (t.baseCity ?? '').toLowerCase().includes(q.city.trim().toLowerCase())),
      )
      .map((t) => ({
        id: t.id,
        kind: t.kind,
        name: t.displayName,
        city: t.baseCity,
        licenceType: t.licenceType,
        bio: t.listing.bio || null,
        work: t.listing.work,
        dayRateCentavos: t.listing.day_rate_centavos,
        jobsDone: [...fakeMarket.bookings.values()].filter(
          (x) => x.technicianId === t.id && x.status === 'completed',
        ).length,
        ...this.rating(t.id),
        companySlug: null,
        distanceKm:
          from && t.lat !== null && t.lng !== null
            ? Math.round(km(from, { lat: t.lat, lng: t.lng }))
            : null,
      }))
      .sort(
        (a, z) =>
          Math.floor((a.distanceKm ?? 0) / 10) - Math.floor((z.distanceKm ?? 0) / 10) ||
          score(z) - score(a) ||
          z.jobsDone - a.jobsDone ||
          a.name.localeCompare(z.name),
      );
  }
  async pick(id: string, technicianId: string | null): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    if (!b || !uid || !this.owns(b, uid)) return fail('booking not found');
    if (!(b.status === 'pick_again' || (b.status === 'pending_payment' && b.requestedId)))
      return fail('that change is not allowed now');
    if (technicianId) {
      const bad = this.checkPick(technicianId, b.input.service, b.input.company_id, uid);
      if (bad) return fail(bad);
    } else if (['repair', 'crew'].includes(b.input.service)) return fail('pick a technician first');
    const p = await this.price(b.input.service, b.input.declared_kwp);
    b.requestedId = technicianId;
    b.requestedAt = technicianId ? new Date().toISOString() : null;
    b.priceCentavos = p?.priceCentavos ?? null;
    b.techCentavos = p?.techCentavos ?? null;
    const to = technicianId ? 'requested' : p ? 'pending_payment' : 'quote_requested';
    b.paymentDueAt =
      to === 'pending_payment' ? new Date(Date.now() + 3_600_000).toISOString() : null;
    this.log(
      b,
      to,
      'customer',
      technicianId
        ? `Asked ${fakeMarket.techs.get(technicianId)!.displayName}`
        : 'Open to everyone nearby',
    );
    return ok(undefined);
  }
  async requests(): Promise<TechRequest[]> {
    const t = await this.myTechnician();
    if (!t) return [];
    return [...fakeMarket.bookings.values()]
      .filter((b) => b.requestedId === t.id && ['requested', 'pending_payment'].includes(b.status))
      .map((b) => ({
        id: b.id,
        status: b.status as TechRequest['status'],
        service: b.input.service,
        barangay: b.input.barangay || null,
        city: b.input.city,
        declaredKwp: b.input.declared_kwp,
        visitDate: b.input.visit_date,
        visitWindow: b.input.visit_window,
        workDays: b.input.work_days,
        notes: b.input.notes || null,
        hiredBy: b.input.company_id
          ? (fakeCompanies.companies.get(b.input.company_id)?.legalName ?? null)
          : null,
        priceCentavos: b.priceCentavos,
        techCentavos: b.techCentavos,
        answerBy:
          b.status === 'requested'
            ? new Date(Date.parse(b.requestedAt!) + 86_400_000).toISOString()
            : b.paymentDueAt!,
        distanceKm:
          t.lat !== null && t.lng !== null
            ? Math.round(km(b.input, { lat: t.lat, lng: t.lng }))
            : null,
        dayRateCentavos: t.listing.day_rate_centavos,
        feePct: 5,
      }));
  }
  async answer(id: string, yes: boolean, price: number | null, note: string): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    const t = b?.requestedId ? fakeMarket.techs.get(b.requestedId) : undefined;
    if (!b || !t || !this.actsFor(t, await this.uid())) return fail('booking not found');
    if (b.status !== 'requested') return fail('that change is not allowed now');
    const more = note.trim() ? `: ${note.trim()}` : '';
    if (!yes) {
      b.requestedId = null;
      this.log(b, 'pick_again', 'technician', `${t.displayName} cannot take it${more}`);
      return ok(undefined);
    }
    if (b.priceCentavos === null) {
      if (!price || price < 10_000) return fail('enter your price');
      b.priceCentavos = price;
      b.techCentavos = fee(price);
    }
    b.paymentDueAt = new Date(Date.now() + 86_400_000).toISOString();
    this.log(b, 'pending_payment', 'technician', `${t.displayName} said yes${more}`);
    return ok(undefined);
  }
  async saveListing(l: Listing): Promise<SR> {
    const mine = await this.myTechnician();
    const t = mine && fakeMarket.techs.get(mine.id);
    if (!t) return fail('apply as a technician first');
    if (l.listed && !l.work.length) return fail('choose the work you do');
    if (/(\d[ ().+-]?){7,}/.test(l.bio) || /(https?:|www\.|@)/i.test(l.bio))
      return fail('leave phone numbers, emails and links out');
    t.listing = l;
    return ok(undefined);
  }
  private log(b: FakeBooking, to: BookingStatus, role: string, note: string | null = null) {
    b.history.push({ from: b.status, to, role, note, at: new Date().toISOString() });
    b.status = to;
  }
  async price(service: Service, kwp: number) {
    if (service !== 'cleaning' || !(kwp > 0)) return null;
    const p = PRICES.find((x) => kwp <= x.max);
    return p ? { priceCentavos: p.price, techCentavos: fee(p.price) } : null;
  }
  async priceTable() {
    return PRICES.map((p) => ({
      maxKwp: p.max,
      priceCentavos: p.price,
      techCentavos: fee(p.price),
    }));
  }
  async createBooking(i: BookingInput): Promise<SR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    if (i.visit_date < addDays(todayManila(), 1) || i.visit_date > addDays(todayManila(), 60))
      return fail('choose a date from tomorrow to 60 days ahead');
    if (i.company_id && !this.manages(i.company_id, uid))
      return fail('only the company owner or an admin can hire');
    if (i.service === 'crew' && !i.company_id) return fail('bad service');
    if (['repair', 'crew'].includes(i.service) && !i.technician_id)
      return fail('pick a technician first');
    if (i.technician_id) {
      const bad = this.checkPick(i.technician_id, i.service, i.company_id, uid);
      if (bad) return fail(bad);
    }
    const p = await this.price(i.service, i.declared_kwp);
    const status = i.technician_id ? 'requested' : p ? 'pending_payment' : 'quote_requested';
    const id = randomUUID();
    fakeMarket.bookings.set(id, {
      id,
      customerId: uid,
      input: i,
      status,
      priceCentavos: p?.priceCentavos ?? null,
      techCentavos: p?.techCentavos ?? null,
      paymentDueAt:
        status === 'pending_payment' ? new Date(Date.now() + 3_600_000).toISOString() : null,
      paidAt: null,
      broadcastAt: null,
      radiusKm: 20,
      technicianId: null,
      requestedId: i.technician_id,
      requestedAt: i.technician_id ? new Date().toISOString() : null,
      reschedules: 0,
      checklist: {},
      photos: [],
      history: [
        {
          from: null,
          to: status,
          role: 'customer',
          note: null,
          at: new Date().toISOString(),
        },
      ],
      refunds: [],
      dispute: null,
      payout: null,
      createdAt: new Date().toISOString(),
    });
    return ok(id);
  }
  private sum(b: FakeBooking): BookingSummary {
    return {
      id: b.id,
      service: b.input.service,
      status: b.status,
      city: b.input.city,
      barangay: b.input.barangay || null,
      declaredKwp: b.input.declared_kwp,
      visitDate: b.input.visit_date,
      visitWindow: b.input.visit_window,
      priceCentavos: b.priceCentavos,
      companyId: b.input.company_id,
      workDays: b.input.work_days,
      createdAt: b.createdAt,
    };
  }
  async myBookings() {
    const uid = await this.uid();
    return [...fakeMarket.bookings.values()]
      .filter((b) => b.customerId === uid && !b.input.company_id)
      .reverse()
      .map((b) => this.sum(b));
  }
  async booking(id: string): Promise<BookingDetail | null> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    if (!b || !uid) return null;
    const t = b.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    const role = this.owns(b, uid)
      ? 'customer'
      : this.actsFor(t, uid)
        ? 'technician'
        : (await this.isAdmin())
          ? 'admin'
          : null;
    if (!role) return null;
    return {
      ...this.sum(b),
      role,
      address: b.input.address,
      province: b.input.province || null,
      contactPhone: b.input.contact_phone,
      notes: b.input.notes || null,
      roofPhotoPath: b.input.roof_photo_path,
      techCentavos: b.techCentavos,
      paymentDueAt: b.paymentDueAt,
      paidAt: b.paidAt,
      reschedules: b.reschedules,
      checklist: b.checklist,
      technician: t ? { name: t.displayName, phone: t.phone } : null,
      review: (() => {
        const r = [...fakeMarket.reviews.values()].find((x) => x.bookingId === id);
        return r ? { rating: r.rating, body: r.body, status: r.status, reply: r.reply } : null;
      })(),
      canReview:
        role === 'customer' &&
        b.status === 'completed' &&
        Boolean(t) &&
        ![...fakeMarket.reviews.values()].some((x) => x.bookingId === id),
      picked:
        !t && b.requestedId
          ? { id: b.requestedId, name: fakeMarket.techs.get(b.requestedId)!.displayName }
          : null,
      photos: [...b.photos],
      history: [...b.history],
      refunds: [...b.refunds],
      dispute: b.dispute,
    };
  }
  async transition(id: string, to: BookingStatus, note?: string, kind?: DisputeKind): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    if (!b || !uid) return fail('booking not found');
    if (to === 'accepted') {
      const t = await this.myTechnician();
      if (!t || t.status !== 'approved') return fail('only approved technicians can accept jobs');
      if (!t.licenceExpiry || t.licenceExpiry < todayManila())
        return fail('your licence has expired');
      if (b.status !== 'broadcasted') return fail('this job was taken or is no longer open');
      if (
        b.customerId === uid ||
        this.owns(b, uid) ||
        (t.companyId && t.companyId === b.input.company_id)
      )
        return fail('you cannot take your own booking');
      if (km(b.input, { lat: t.lat!, lng: t.lng! }) > b.radiusKm)
        return fail('this job is outside your area');
      b.technicianId = t.id;
      this.log(b, 'accepted', 'technician', t.displayName);
      return ok(undefined);
    }
    const t = b.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    const role = this.owns(b, uid)
      ? 'customer'
      : this.actsFor(t, uid)
        ? 'technician'
        : (await this.isAdmin())
          ? 'admin'
          : null;
    if (!role) return fail('booking not found');
    const s = b.status;
    let refund = false;
    const allowed =
      (role === 'customer' &&
        ['pending_payment', 'quote_requested', 'requested', 'pick_again'].includes(s) &&
        to === 'cancelled') ||
      (role === 'customer' && s === 'broadcasted' && to === 'cancelled' && (refund = true)) ||
      (role === 'customer' &&
        ['accepted', 'en_route'].includes(s) &&
        to === 'disputed' &&
        kind === 'cancel_after_accept') ||
      (role === 'customer' && s === 'awaiting_approval' && to === 'completed') ||
      (role === 'customer' &&
        ['accepted', 'en_route', 'in_progress', 'awaiting_approval'].includes(s) &&
        to === 'disputed' &&
        (kind === 'no_show' || kind === 'issue')) ||
      (role === 'technician' && s === 'accepted' && to === 'en_route') ||
      (role === 'technician' && s === 'en_route' && to === 'in_progress') ||
      (role === 'technician' && s === 'in_progress' && to === 'awaiting_approval') ||
      (role === 'technician' &&
        ['accepted', 'en_route', 'in_progress'].includes(s) &&
        to === 'disputed' &&
        ['unable_to_perform', 'unsafe_roof', 'system_bigger'].includes(kind ?? ''));
    if (!allowed) return fail('that change is not allowed now');
    if (to === 'in_progress' && b.photos.filter((p) => p.kind === 'before').length < 2)
      return fail('take at least 2 before photos');
    if (to === 'awaiting_approval') {
      if (b.photos.filter((p) => p.kind === 'after').length < 2)
        return fail('take at least 2 after photos');
      if (!b.checklist.complete) return fail('finish the checklist');
    }
    this.log(b, to, role, note ?? null);
    if (to === 'disputed')
      b.dispute = { kind: kind!, body: note ?? null, status: 'open', resolution: null };
    if (to === 'completed') b.payout = b.techCentavos;
    if (refund && b.paidAt)
      b.refunds.push({
        amountCentavos: b.priceCentavos!,
        reason: 'cancelled before a technician accepted',
        status: 'pending',
      });
    return ok(undefined);
  }
  async reschedule(id: string, date: string, window: 'morning' | 'afternoon'): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    const t = b?.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    if (!b || !(this.owns(b, uid) || this.actsFor(t, uid))) return fail('booking not found');
    if (!['broadcasted', 'accepted'].includes(b.status)) return fail('too late to reschedule');
    if (b.reschedules >= 1) return fail('one free reschedule only; contact VServe');
    if (date < addDays(todayManila(), 1) || date > addDays(todayManila(), 60))
      return fail('choose a date from tomorrow to 60 days ahead');
    b.input = { ...b.input, visit_date: date, visit_window: window };
    b.reschedules++;
    b.history.push({
      from: b.status,
      to: b.status,
      role: this.owns(b, uid) ? 'customer' : 'technician',
      note: `Rescheduled to ${date} ${window}`,
      at: new Date().toISOString(),
    });
    return ok(undefined);
  }
  async checkout(id: string): Promise<SR<{ url: string }>> {
    const b = fakeMarket.bookings.get(id);
    if (!b || !this.owns(b, await this.uid()) || b.status !== 'pending_payment')
      return { ok: false, message: 'This booking can no longer be paid.' };
    return {
      ok: false,
      message: 'Online payment is not switched on in test mode. Use “Pay (test)”.',
    };
  }
  async devPay(id: string): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    if (!b || !this.owns(b, await this.uid())) return fail('booking not found');
    if (b.status !== 'pending_payment') {
      b.refunds.push({
        amountCentavos: b.priceCentavos ?? 0,
        reason: 'paid twice',
        status: 'pending',
      });
      return ok(undefined);
    }
    b.paidAt = new Date().toISOString();
    if (b.requestedId) {
      b.technicianId = b.requestedId;
      this.log(b, 'accepted', 'payment', 'Paid');
      return ok(undefined);
    }
    b.broadcastAt = b.paidAt;
    this.log(b, 'broadcasted', 'payment', 'Paid; sent to technicians within 20 km');
    return ok(undefined);
  }
  async myTechnician(): Promise<Technician | null> {
    const uid = await this.uid();
    if (!uid) return null;
    const all = [...fakeMarket.techs.values()];
    const t =
      all.find((x) => x.kind === 'individual' && x.profileId === uid) ??
      all.find((x) => this.actsFor(x, uid));
    if (!t) return null;
    const { profileId: _p, ...rest } = t;
    void _p;
    return { ...rest };
  }
  async saveTechnician(i: TechnicianInput, submit: boolean): Promise<SR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    if (
      i.kind === 'company' &&
      !fakeCompanies.members.some(
        (m) =>
          m.companyId === i.company_id &&
          m.profileId === uid &&
          ['owner', 'admin'].includes(m.role),
      )
    )
      return fail('only the company owner or an admin can apply for the company');
    const existing = [...fakeMarket.techs.values()].find((x) =>
      i.kind === 'individual'
        ? x.kind === 'individual' && x.profileId === uid
        : x.companyId === i.company_id,
    );
    if (existing?.status === 'suspended')
      return fail('suspended technicians cannot change their application');
    // Like the database function: a failed "send" saves nothing.
    const t: FakeTech = {
      ...(existing ?? {
        id: randomUUID(),
        kind: i.kind,
        companyId: i.kind === 'company' ? i.company_id : null,
        profileId: i.kind === 'individual' ? uid : null,
        status: 'not_submitted' as const,
        statusReason: null,
        strikes: 0,
        listing: { listed: false, bio: '', work: [], day_rate_centavos: null },
      }),
      displayName: i.display_name,
      phone: i.phone_e164,
      licenceType: i.licence_type,
      licenceNo: i.licence_no,
      licenceExpiry: i.licence_expiry,
      idDocumentPath: i.id_document_path ?? existing?.idDocumentPath ?? null,
      licenceDocumentPath: i.licence_document_path ?? existing?.licenceDocumentPath ?? null,
      lat: i.lat ?? existing?.lat ?? null,
      lng: i.lng ?? existing?.lng ?? null,
      baseCity: i.base_city,
    };
    if (submit) {
      if (
        !t.phone ||
        !t.licenceType ||
        !t.licenceNo ||
        !t.licenceExpiry ||
        t.licenceExpiry < todayManila() ||
        t.lat === null ||
        (t.kind === 'individual' && !t.idDocumentPath) ||
        !t.licenceDocumentPath
      )
        return fail('application incomplete');
      t.status = 'pending_review';
      t.statusReason = null;
    }
    fakeMarket.techs.set(t.id, t);
    return ok(t.id);
  }
  async openJobs(): Promise<Job[]> {
    const t = await this.myTechnician();
    const uid = await this.uid();
    if (!t || t.status !== 'approved' || t.lat === null || t.lng === null) return [];
    return [...fakeMarket.bookings.values()]
      .filter(
        (b) =>
          b.status === 'broadcasted' &&
          b.customerId !== uid &&
          (!b.input.company_id || b.input.company_id !== t.companyId),
      )
      .map((b) => ({ b, d: km(b.input, { lat: t.lat!, lng: t.lng! }) }))
      .filter((x) => x.d <= x.b.radiusKm)
      .map(({ b, d }) => ({
        id: b.id,
        service: b.input.service,
        barangay: b.input.barangay || null,
        city: b.input.city,
        declaredKwp: b.input.declared_kwp,
        visitDate: b.input.visit_date,
        visitWindow: b.input.visit_window,
        roofPhotoPath: b.input.roof_photo_path,
        payoutCentavos: b.techCentavos!,
        distanceKm: Math.round(d * 10) / 10,
      }));
  }
  async myJobs() {
    const t = await this.myTechnician();
    return t
      ? [...fakeMarket.bookings.values()]
          .filter((b) => b.technicianId === t.id)
          .map((b) => this.sum(b))
      : [];
  }
  async addPhoto(id: string, kind: 'before' | 'after', file: File): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    const t = b?.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    if (!b || !this.actsFor(t, uid)) return fail('booking not found');
    if (
      !(
        (kind === 'before' && b.status === 'en_route') ||
        (kind === 'after' && b.status === 'in_progress')
      )
    )
      return fail('not the time for these photos');
    if (!file.type.startsWith('image/')) return { ok: false, message: 'Use a photo under 10 MB.' };
    b.photos.push({ kind, path: `bookings/${id}/${kind}-${randomUUID()}.jpg` });
    return ok(undefined);
  }
  async saveChecklist(id: string, items: Record<string, boolean>): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    const t = b?.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    if (!b || !this.actsFor(t, uid)) return fail('booking not found');
    if (b.status !== 'in_progress') return fail('start the job first');
    b.checklist = { ...items, complete: Object.values(items).every(Boolean) };
    return ok(undefined);
  }
  async upload(folder: string, file: File): Promise<SR<string>> {
    if (!FILE_TYPES.has(file.type))
      return { ok: false, message: 'Use a JPG, PNG or PDF under 10 MB.' };
    const path = `${folder}/${randomUUID()}.${ext(file)}`;
    fakeMarket.files.set(path, { type: file.type, owner: (await this.uid()) ?? '' });
    return ok(path);
  }
  async signedUrls() {
    return {};
  }
  async adminQueue(): Promise<AdminQueue> {
    if (!(await this.isAdmin()))
      return {
        reviews: [],
        applications: [],
        quoteRequests: [],
        disputes: [],
        refunds: [],
        payouts: [],
      };
    const bookings = [...fakeMarket.bookings.values()];
    return {
      reviews: [...fakeMarket.reviews.values()].filter((r) => r.status === 'pending'),
      applications: [...fakeMarket.techs.values()]
        .filter((t) => t.status === 'pending_review')
        .map(({ profileId: _p, ...t }) => (void _p, t)),
      quoteRequests: bookings.filter((b) => b.status === 'quote_requested').map((b) => this.sum(b)),
      disputes: bookings
        .filter((b) => b.status === 'disputed' && b.dispute)
        .map((b) => ({ ...this.sum(b), dispute: b.dispute! })),
      refunds: bookings.flatMap((b) =>
        b.refunds
          .filter((r) => r.status === 'pending')
          .map((r) => ({
            bookingId: b.id,
            amountCentavos: r.amountCentavos,
            reason: r.reason,
            status: r.status,
            createdAt: b.createdAt,
          })),
      ),
      payouts: bookings
        .filter((b) => b.payout)
        .map((b) => ({
          bookingId: b.id,
          technician: fakeMarket.techs.get(b.technicianId!)?.displayName ?? 'Technician',
          amountCentavos: b.payout!,
          status: 'pending',
          createdAt: b.createdAt,
        })),
    };
  }
  async review(
    techId: string,
    decision: 'approved' | 'rejected' | 'suspended',
    reason: string,
  ): Promise<SR> {
    if (!(await this.isAdmin())) return fail('admins only');
    if (decision !== 'approved' && reason.trim().length < 5) return fail('give a reason');
    const t = fakeMarket.techs.get(techId);
    if (!t) return fail('booking not found');
    t.status = decision;
    t.statusReason = reason.trim() || null;
    if (decision === 'approved') t.strikes = 0;
    return ok(undefined);
  }
  async priceQuote(id: string, price: number): Promise<SR> {
    if (!(await this.isAdmin())) return fail('admins only');
    const b = fakeMarket.bookings.get(id);
    if (!(price >= 10_000)) return fail('bad price');
    if (!b || b.status !== 'quote_requested') return fail('that change is not allowed now');
    b.priceCentavos = price;
    b.techCentavos = fee(price);
    b.paymentDueAt = new Date(Date.now() + 3_600_000).toISOString();
    this.log(b, 'pending_payment', 'admin', `Priced at ${price} centavos`);
    return ok(undefined);
  }
  async submitReview(
    bookingId: string,
    rating: number,
    body: string,
  ): Promise<SR<'published' | 'pending'>> {
    const b = fakeMarket.bookings.get(bookingId);
    const uid = await this.uid();
    if (!b || !uid || !this.owns(b, uid)) return fail('booking not found');
    const all = [...fakeMarket.reviews.values()];
    if (b.status !== 'completed' || !b.technicianId || all.some((r) => r.bookingId === bookingId))
      return fail('reviews are not open for this job');
    const flags: string[] = [];
    if (
      /(https?:\/\/|www\.|[a-z0-9-]+\.(com|ph|net|org)\b|[^\s@]+@[^\s@]+|(\+?63|0)9\d{2}[\s.-]?\d{3}[\s.-]?\d{4})/i.test(
        body,
      )
    )
      flags.push('contact_or_link');
    if (/\b(putang|tangina|gago|tarantado|fuck|shit|bitch)/i.test(body)) flags.push('profanity');
    if (all.some((r) => r.body.toLowerCase() === body.toLowerCase())) flags.push('duplicate_text');
    const status = flags.length ? 'pending' : 'published';
    const id = randomUUID();
    const company = b.input.company_id
      ? fakeCompanies.companies.get(b.input.company_id)?.legalName
      : undefined;
    const [first, last] = (fakeState.accounts.get(uid)?.fullName ?? 'Customer').trim().split(/\s+/);
    fakeMarket.reviews.set(id, {
      id,
      bookingId,
      technicianId: b.technicianId,
      technician: fakeMarket.techs.get(b.technicianId)!.displayName,
      reviewer: company ?? `${first || 'Customer'}${last ? ` ${last[0]}.` : ''}`,
      service: b.input.service,
      rating,
      body,
      status,
      flags,
      reply: null,
      createdAt: new Date().toISOString(),
    });
    return ok(status);
  }
  async publicReviews(technicianId: string): Promise<PublicTechReviews> {
    const all = [...fakeMarket.reviews.values()].filter((r) => r.technicianId === technicianId);
    return {
      items: all.filter((r) => r.status === 'published').reverse(),
      removed: all.filter((r) => r.status === 'hidden').length,
    };
  }
  async myReviews(): Promise<TechReview[]> {
    const t = await this.myTechnician();
    return t
      ? [...fakeMarket.reviews.values()].filter((r) => r.technicianId === t.id).reverse()
      : [];
  }
  async replyReview(reviewId: string, text: string): Promise<SR> {
    const r = fakeMarket.reviews.get(reviewId);
    if (!r || !this.actsFor(fakeMarket.techs.get(r.technicianId), await this.uid()))
      return fail('review not found');
    if (r.status !== 'published') return fail('reply after the review is published');
    if (r.reply) return fail('you already replied');
    if (!text.trim() || text.trim().length > 1000) return fail('write a reply');
    r.reply = text.trim();
    return ok(undefined);
  }
  async moderateReview(reviewId: string, publish: boolean, note: string): Promise<SR> {
    if (!(await this.isAdmin())) return fail('admins only');
    if (!publish && note.trim().length < 5) return fail('give a reason');
    const r = fakeMarket.reviews.get(reviewId);
    if (!r) return fail('review not found');
    r.status = publish ? 'published' : 'hidden';
    return ok(undefined);
  }
  async resolve(
    id: string,
    outcome: 'completed' | 'broadcasted' | 'cancelled',
    refund: number | null,
    note: string,
    strike: boolean,
  ): Promise<SR> {
    if (!(await this.isAdmin())) return fail('admins only');
    const b = fakeMarket.bookings.get(id);
    if (!b || b.status !== 'disputed') return fail('that change is not allowed now');
    if (note.trim().length < 5) return fail('write what was decided');
    if (
      outcome === 'cancelled' &&
      (refund === null || refund < 0 || refund > (b.priceCentavos ?? 0))
    )
      return fail('refund must be between 0 and the price');
    const techId = b.technicianId;
    if (outcome === 'completed') b.payout = b.techCentavos;
    if (outcome === 'broadcasted') {
      b.technicianId = null;
      b.broadcastAt = new Date().toISOString();
      b.radiusKm = 20;
    }
    if (outcome === 'cancelled' && refund)
      b.refunds.push({
        amountCentavos: refund,
        reason: note.trim().slice(0, 300),
        status: 'pending',
      });
    b.dispute = b.dispute
      ? { ...b.dispute, status: 'resolved', resolution: `${outcome}: ${note.trim()}` }
      : null;
    this.log(b, outcome, 'admin', note.trim());
    if (strike && techId) {
      const t = fakeMarket.techs.get(techId)!;
      t.strikes++;
      if (t.strikes >= 3) {
        t.status = 'suspended';
        t.statusReason = '3 strikes';
      }
    }
    return ok(undefined);
  }
}

export function getMarketService(): MarketService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeMarket() : d === 'supabase' ? new SupabaseMarket() : null;
}
