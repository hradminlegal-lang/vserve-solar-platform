import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { createSupabaseServerClient } from '../supabase/server';
import type {
  AdminQueue,
  BookingDetail,
  BookingInput,
  BookingStatus,
  BookingSummary,
  DisputeKind,
  Job,
  Service,
  Technician,
  TechnicianInput,
} from './types';

export type SR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface MarketService {
  price(
    service: Service,
    kwp: number,
  ): Promise<{ priceCentavos: number; techCentavos: number } | null>;
  /** Latest published cleaning tiers, smallest first (customers see the price only). */
  priceTable(): Promise<{ maxKwp: number; priceCentavos: number }[]>;
  createBooking(i: BookingInput): Promise<SR<string>>;
  myBookings(): Promise<BookingSummary[]>;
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
  priceQuote(id: string, priceCentavos: number, techCentavos: number): Promise<SR>;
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
  'this job is outside your area': 'This job is outside your area.',
  'take at least 2 before photos': 'Take at least 2 photos before you start.',
  'take at least 2 after photos': 'Take at least 2 photos when you finish.',
  'finish the checklist': 'Tick every checklist item first.',
  'that change is not allowed now': 'That is not possible at this step.',
  'too late to reschedule': 'It is too late to change the date.',
  'one free reschedule only; contact VServe': 'You already changed the date once. Contact VServe.',
  'not the time for these photos': 'Not the time for these photos.',
  'start the job first': 'Start the job first.',
  'admins only': 'VServe admins only.',
  'give a reason': 'Give a reason.',
  'write what was decided': 'Write what was decided.',
  'refund must be between 0 and the price': 'The refund must be between ₱0 and the price.',
  'booking not found': 'That booking was not found.',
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
});
const SUMMARY_COLS =
  'id, service, status, city, barangay, declared_kwp, visit_date, visit_window, price_centavos, created_at';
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
      .select('version, max_kwp, price_centavos')
      .eq('service', 'cleaning')
      .order('version', { ascending: false })
      .order('max_kwp');
    const latest = data?.[0]?.version;
    return (data ?? [])
      .filter((r) => r.version === latest)
      .map((r) => ({ maxKwp: Number(r.max_kwp), priceCentavos: Number(r.price_centavos) }));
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
      .order('created_at', { ascending: false });
    return (data ?? []).map(summary);
  }
  async booking(id: string): Promise<BookingDetail | null> {
    const db = await this.db();
    const { data: b } = await db.from('service_bookings').select('*').eq('id', id).maybeSingle();
    if (!b) return null;
    const { data: u } = await db.auth.getUser();
    const [h, p, r, d, t] = await Promise.all([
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
    ]);
    const tr = Array.isArray(t.data) ? t.data[0] : null;
    const role: BookingDetail['role'] =
      b.customer_id === u.user?.id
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
    const [apps, quotes, disputes, refunds, payouts] = await Promise.all([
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
    ]);
    return {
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
  async priceQuote(id: string, price: number, techShare: number): Promise<SR> {
    const { error } = await (
      await this.db()
    ).rpc('price_quote_request', { p_booking: id, p_price: price, p_tech: techShare });
    return error ? { ok: false, message: friendly(error.message) } : ok(undefined);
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
interface MStore {
  bookings: Map<string, FakeBooking>;
  techs: Map<string, FakeTech>;
  files: Map<string, { type: string; owner: string }>;
}
const g = globalThis as unknown as { __vsFakeMarket?: MStore };
export const fakeMarket: MStore = (g.__vsFakeMarket ??= {
  bookings: new Map(),
  techs: new Map(),
  files: new Map(),
});
const PRICES = [
  { max: 3, price: 150000, tech: 120000 },
  { max: 5, price: 250000, tech: 200000 },
  { max: 10, price: 400000, tech: 320000 },
];
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(r(b.lat - a.lat) / 2) ** 2 +
    Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};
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
  private log(b: FakeBooking, to: BookingStatus, role: string, note: string | null = null) {
    b.history.push({ from: b.status, to, role, note, at: new Date().toISOString() });
    b.status = to;
  }
  async price(service: Service, kwp: number) {
    if (service !== 'cleaning' || !(kwp > 0)) return null;
    const p = PRICES.find((x) => kwp <= x.max);
    return p ? { priceCentavos: p.price, techCentavos: p.tech } : null;
  }
  async priceTable() {
    return PRICES.map((p) => ({ maxKwp: p.max, priceCentavos: p.price }));
  }
  async createBooking(i: BookingInput): Promise<SR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    if (i.visit_date < addDays(todayManila(), 1) || i.visit_date > addDays(todayManila(), 60))
      return fail('choose a date from tomorrow to 60 days ahead');
    const p = await this.price(i.service, i.declared_kwp);
    const id = randomUUID();
    fakeMarket.bookings.set(id, {
      id,
      customerId: uid,
      input: i,
      status: p ? 'pending_payment' : 'quote_requested',
      priceCentavos: p?.priceCentavos ?? null,
      techCentavos: p?.techCentavos ?? null,
      paymentDueAt: p ? new Date(Date.now() + 3_600_000).toISOString() : null,
      paidAt: null,
      broadcastAt: null,
      radiusKm: 20,
      technicianId: null,
      reschedules: 0,
      checklist: {},
      photos: [],
      history: [
        {
          from: null,
          to: p ? 'pending_payment' : 'quote_requested',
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
      createdAt: b.createdAt,
    };
  }
  async myBookings() {
    const uid = await this.uid();
    return [...fakeMarket.bookings.values()]
      .filter((b) => b.customerId === uid)
      .reverse()
      .map((b) => this.sum(b));
  }
  async booking(id: string): Promise<BookingDetail | null> {
    const b = fakeMarket.bookings.get(id);
    const uid = await this.uid();
    if (!b || !uid) return null;
    const t = b.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    const role =
      b.customerId === uid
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
      if (b.customerId === uid) return fail('you cannot take your own booking');
      if (km(b.input, { lat: t.lat!, lng: t.lng! }) > b.radiusKm)
        return fail('this job is outside your area');
      b.technicianId = t.id;
      this.log(b, 'accepted', 'technician', t.displayName);
      return ok(undefined);
    }
    const t = b.technicianId ? fakeMarket.techs.get(b.technicianId) : undefined;
    const role =
      b.customerId === uid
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
        ['pending_payment', 'quote_requested'].includes(s) &&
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
    if (!b || !(b.customerId === uid || this.actsFor(t, uid))) return fail('booking not found');
    if (!['broadcasted', 'accepted'].includes(b.status)) return fail('too late to reschedule');
    if (b.reschedules >= 1) return fail('one free reschedule only; contact VServe');
    if (date < addDays(todayManila(), 1) || date > addDays(todayManila(), 60))
      return fail('choose a date from tomorrow to 60 days ahead');
    b.input = { ...b.input, visit_date: date, visit_window: window };
    b.reschedules++;
    b.history.push({
      from: b.status,
      to: b.status,
      role: b.customerId === uid ? 'customer' : 'technician',
      note: `Rescheduled to ${date} ${window}`,
      at: new Date().toISOString(),
    });
    return ok(undefined);
  }
  async checkout(id: string): Promise<SR<{ url: string }>> {
    const b = fakeMarket.bookings.get(id);
    if (!b || b.customerId !== (await this.uid()) || b.status !== 'pending_payment')
      return { ok: false, message: 'This booking can no longer be paid.' };
    return {
      ok: false,
      message: 'Online payment is not switched on in test mode. Use “Pay (test)”.',
    };
  }
  async devPay(id: string): Promise<SR> {
    const b = fakeMarket.bookings.get(id);
    if (!b || b.customerId !== (await this.uid())) return fail('booking not found');
    if (b.status !== 'pending_payment') {
      b.refunds.push({
        amountCentavos: b.priceCentavos ?? 0,
        reason: 'paid twice',
        status: 'pending',
      });
      return ok(undefined);
    }
    b.paidAt = new Date().toISOString();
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
      .filter((b) => b.status === 'broadcasted' && b.customerId !== uid)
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
      return { applications: [], quoteRequests: [], disputes: [], refunds: [], payouts: [] };
    const bookings = [...fakeMarket.bookings.values()];
    return {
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
  async priceQuote(id: string, price: number, techShare: number): Promise<SR> {
    if (!(await this.isAdmin())) return fail('admins only');
    const b = fakeMarket.bookings.get(id);
    if (!b || b.status !== 'quote_requested' || !(price > 0 && techShare > 0 && techShare <= price))
      return fail('that change is not allowed now');
    b.priceCentavos = price;
    b.techCentavos = techShare;
    b.paymentDueAt = new Date(Date.now() + 3_600_000).toISOString();
    this.log(b, 'pending_payment', 'admin', `Priced at ${price} centavos`);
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
