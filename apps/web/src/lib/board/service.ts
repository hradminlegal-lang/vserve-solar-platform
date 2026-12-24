import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { isDemo } from '../demo';
import { fakeOrders } from '../market/orders';
import { fakeShop } from '../market/service';
import { fakeRequests } from '../requests/service';
import { fakeMarket } from '../services/service';
import { createSupabaseServerClient } from '../supabase/server';
import { samplePhoto } from './sample-photos';
import type {
  CompanyCard,
  CompanyQuery,
  MyAnswer,
  MyPost,
  OrderReview,
  OwnPhoto,
  PostAnswer,
  PostBlock,
  PostCard,
  PostInput,
  PostService,
  Serves,
  StaffPost,
} from './types';

export type BR<T = void> = { ok: true; value: T } | { ok: false; message: string };
export interface PostQuery {
  home?: boolean;
  city?: string;
  page?: number;
}
export const PAGE_SIZE = 20;

export interface BoardService {
  posts(q: PostQuery): Promise<PostCard[]>;
  post(id: string): Promise<PostCard | null>;
  createPost(i: PostInput): Promise<BR<string>>;
  /** price: centavos for one person, a day. Ignored when the post has a fixed pay. */
  answer(postId: string, price: number | null, note: string): Promise<BR>;
  takeBack(postId: string): Promise<BR>;
  answers(postId: string): Promise<PostAnswer[]>;
  /** Returns the booking to pay. */
  pick(answerId: string): Promise<BR<string>>;
  close(postId: string): Promise<BR>;
  /** Of the signed-in homeowner (null), or of one company. */
  myPosts(companyId: string | null): Promise<MyPost[]>;
  myAnswers(): Promise<MyAnswer[]>;
  // company list
  companies(q: CompanyQuery): Promise<CompanyCard[]>;
  profile(companyId: string): Promise<{ about: string; serves: Serves[]; photos: OwnPhoto[] }>;
  saveProfile(companyId: string, about: string, serves: Serves[]): Promise<BR>;
  addPhoto(companyId: string, file: File, ext: string, caption: string): Promise<BR>;
  deletePhoto(id: string): Promise<BR>;
  // reviews of a shop order
  orderReview(orderId: string): Promise<OrderReview | null>;
  reviewOrder(orderId: string, rating: number, body: string): Promise<BR<'published' | 'pending'>>;
  // VServe staff
  staffPosts(): Promise<StaffPost[]>;
  staffPhotos(): Promise<OwnPhoto[]>;
  removePost(id: string, note: string): Promise<BR>;
  removePhoto(id: string, note: string): Promise<BR>;
}

const MESSAGES: Record<string, string> = {
  'sign in first': 'Sign in first.',
  'agree to the privacy notice first': 'Agree to the privacy notice first (on Me).',
  'only the company owner or an admin can hire': 'Only the company owner or an admin can do this.',
  'VServe checks your company first':
    'VServe checks your company first. Upload its papers, then post.',
  'VServe checks your licence first':
    'VServe checks your licence first. You can answer after that.',
  'apply as a technician first': 'Join as a technician first. It is free.',
  'say what needs to be done': 'Say what needs to be done, in 10 to 1,000 letters.',
  'leave phone numbers, emails and links out':
    'Leave phone numbers, emails and links out. You share those after the payment.',
  'location must be in the Philippines': 'The location must be in the Philippines.',
  'choose a date from tomorrow to 60 days ahead': 'Choose a date from tomorrow to 60 days ahead.',
  'that is enough for today': 'You posted 10 times today. Come back tomorrow.',
  'post not found': 'That post is not there any more.',
  'answer not found': 'That answer is not there any more.',
  'you are already picked': 'They already picked you. See your jobs.',
  'you cannot take your own booking': 'This is your own post.',
  'this is a sample': 'This is a sample. It shows how the marketplace looks.',
  'this post is closed': 'This post is closed.',
  'someone is already picked': 'Someone is already picked.',
  'this post has enough prices': 'This post already has 5 prices.',
  'keep the message short': 'Keep the message under 300 letters.',
  'enter your price': 'Enter your price, at least ₱100.',
  'you already picked this person': 'You already picked this person.',
  'the visit date is too close; book again with a new date':
    'The date is too close now. Post again with a new date.',
  'you already have enough people': 'You already picked enough people.',
  'this technician is not taking requests': 'This technician takes no jobs now. Pick someone else.',
  'admins only': 'Only VServe staff can do this.',
  'give a reason': 'Give a reason (5 to 300 letters).',
  'photo not found': 'That photo is not there any more.',
  'you have 12 photos already': 'You have 12 photos already. Remove one first.',
  'order not found': 'That order was not found.',
  'you cannot review your own company': 'You cannot review your own company.',
  'you already reviewed this order': 'You already reviewed this order.',
  'reviews open after the order arrives': 'You can review after your order arrives.',
  'choose 1 to 5 stars': 'Choose 1 to 5 stars.',
  'write 20 to 2000 characters': 'Write 20 to 2,000 letters.',
};
const ok = <T>(value: T): BR<T> => ({ ok: true, value });
const fail = (m: string | undefined): BR<never> => ({
  ok: false,
  message: MESSAGES[m ?? ''] ?? 'Something went wrong. Try again.',
});
type Row = Record<string, unknown>;
const text = (v: unknown) => (v as string | null) ?? null;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const UUID = /^[0-9a-f-]{36}$/i;

const readPost = (r: Row): PostCard => ({
  id: r.id as string,
  home: Boolean(r.home),
  service: r.service as PostService,
  company: text(r.company),
  companySlug: text(r.company_slug),
  details: text(r.details),
  photoPath: text(r.photo_path),
  barangay: text(r.barangay),
  kwp: Number(r.declared_kwp),
  city: r.city as string,
  province: text(r.province),
  people: Number(r.people),
  days: Number(r.days),
  startDate: r.start_date as string,
  visitWindow: r.visit_window as PostCard['visitWindow'],
  dayPriceCentavos: num(r.day_price_centavos),
  techDayCentavos: num(r.tech_day_centavos),
  answers: Number(r.answers),
  placesLeft: Number(r.places_left),
  maxAnswers: num(r.max_answers),
  status: r.status as PostCard['status'],
  removedNote: text(r.moderation_note),
  sample: Boolean(r.sample),
  onBoard: Boolean(r.on_board),
  mine: Boolean(r.mine),
  distanceKm: num(r.distance_km),
  blocked: text(r.blocked) as PostBlock | null,
  myAnswer:
    r.my_price_centavos === null
      ? null
      : {
          priceCentavos: Number(r.my_price_centavos),
          note: text(r.my_note),
          picked: Boolean(r.my_pick_alive),
        },
});

class SupabaseBoard implements BoardService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async rpc<T>(fn: string, args: Row = {}): Promise<BR<T>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : ok(data as T);
  }
  private async rows(fn: string, args: Row = {}): Promise<Row[]> {
    const r = await this.rpc<Row[] | null>(fn, args);
    return r.ok ? (r.value ?? []) : [];
  }
  async posts(q: PostQuery) {
    const rows = await this.rows('market_cards', {
      p_home: q.home ?? null,
      p_city: q.city ?? null,
      p_limit: PAGE_SIZE,
      p_offset: (q.page ?? 0) * PAGE_SIZE,
    });
    return rows.map(readPost);
  }
  async post(id: string) {
    if (!UUID.test(id)) return null;
    const r = (await this.rows('market_cards', { p_id: id }))[0];
    return r ? readPost(r) : null;
  }
  createPost(i: PostInput) {
    return this.rpc<string>('create_market_post', { p: i });
  }
  answer(postId: string, price: number | null, note: string) {
    return this.rpc<void>('answer_market_post', { p_post: postId, p_price: price, p_note: note });
  }
  takeBack(postId: string) {
    return this.rpc<void>('take_back_market_answer', { p_post: postId });
  }
  async answers(postId: string): Promise<PostAnswer[]> {
    return (await this.rows('market_answer_list', { p_post: postId })).map((r) => ({
      id: r.id as string,
      technicianId: r.technician_id as string,
      name: r.name as string,
      city: text(r.city),
      licenceType: text(r.licence_type),
      listed: Boolean(r.listed),
      jobsDone: Number(r.jobs_done),
      ratingAvg: num(r.rating_avg),
      ratingCount: Number(r.rating_count),
      distanceKm: num(r.distance_km),
      dayPriceCentavos: Number(r.day_price_centavos),
      totalCentavos: Number(r.total_centavos),
      note: text(r.note),
      bookingId: text(r.booking_id),
      bookingStatus: text(r.booking_status) as PostAnswer['bookingStatus'],
      picked: Boolean(r.picked),
    }));
  }
  pick(answerId: string) {
    return this.rpc<string>('pick_market_answer', { p_answer: answerId });
  }
  close(postId: string) {
    return this.rpc<void>('close_market_post', { p_post: postId });
  }
  async myPosts(companyId: string | null): Promise<MyPost[]> {
    return (await this.rows('my_market_posts', { p_company: companyId })).map((r) => ({
      id: r.id as string,
      service: r.service as PostService,
      city: r.city as string,
      startDate: r.start_date as string,
      days: Number(r.days),
      people: Number(r.people),
      placesLeft: Number(r.places_left),
      answers: Number(r.answers),
      status: r.status as MyPost['status'],
    }));
  }
  async myAnswers(): Promise<MyAnswer[]> {
    return (await this.rows('my_market_answers')).map((r) => ({
      postId: r.post_id as string,
      service: r.service as PostService,
      company: text(r.company),
      city: r.city as string,
      startDate: r.start_date as string,
      days: Number(r.days),
      techCentavos: Number(r.tech_centavos),
      state: r.state as MyAnswer['state'],
      bookingId: text(r.booking_id),
    }));
  }
  private async photoUrl(path: string) {
    if (path.startsWith('sample/')) return samplePhoto(path);
    return (await this.db()).storage.from('company-logos').getPublicUrl(path).data.publicUrl;
  }
  async companies(q: CompanyQuery): Promise<CompanyCard[]> {
    const rows = await this.rows('market_companies', {
      p_kind: q.kind ?? null,
      p_city: q.city ?? null,
      p_serves: q.serves ?? null,
      p_slug: q.slug ?? null,
    });
    return Promise.all(
      rows.map(async (r) => ({
        slug: r.slug as string,
        name: r.name as string,
        type: r.type as CompanyCard['type'],
        level: r.level as CompanyCard['level'],
        cities: (r.cities as string[]) ?? [],
        about: text(r.about),
        serves: (r.serves as Serves[]) ?? [],
        ratingAvg: num(r.rating_avg),
        ratingCount: Number(r.rating_count),
        finished: Number(r.finished),
        brands: (r.brands as string[]) ?? [],
        items: Number(r.items),
        photos: (
          await Promise.all(
            ((r.photos as { path: string; caption: string }[]) ?? []).map(async (p) => ({
              url: await this.photoUrl(p.path),
              caption: p.caption,
            })),
          )
        ).filter((p): p is { url: string; caption: string } => Boolean(p.url)),
        takesCustomers: Boolean(r.takes_customers),
      })),
    );
  }
  private async ownPhotos(rows: Row[] | null): Promise<OwnPhoto[]> {
    return Promise.all(
      (rows ?? []).map(async (p) => {
        const c = p.companies as { legal_name: string; trade_name: string | null } | undefined;
        return {
          id: p.id as string,
          url: (await this.photoUrl(p.path as string)) ?? '',
          caption: p.caption as string,
          ...(c ? { company: c.trade_name ?? c.legal_name } : {}),
        };
      }),
    );
  }
  async profile(companyId: string) {
    const db = await this.db();
    const [m, p] = await Promise.all([
      db
        .from('company_marketplace')
        .select('about, serves')
        .eq('company_id', companyId)
        .maybeSingle(),
      db
        .from('company_photos')
        .select('id, path, caption')
        .eq('company_id', companyId)
        .eq('status', 'shown')
        .order('created_at', { ascending: false }),
    ]);
    return {
      about: (m.data?.about as string | null) ?? '',
      serves: (m.data?.serves as Serves[] | null) ?? [],
      photos: await this.ownPhotos(p.data),
    };
  }
  async saveProfile(companyId: string, about: string, serves: Serves[]): Promise<BR> {
    const { error } = await (await this.db())
      .from('company_marketplace')
      .upsert({ company_id: companyId, about: about || null, serves });
    if (!error) return ok(undefined);
    return fail(
      error.message in MESSAGES ? error.message : 'only the company owner or an admin can hire',
    );
  }
  async addPhoto(companyId: string, file: File, ext: string, caption: string): Promise<BR> {
    const db = await this.db();
    const path = `${companyId}/work-${randomUUID()}.${ext}`;
    const up = await db.storage
      .from('company-logos')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) return { ok: false, message: 'Could not upload the photo. Try again.' };
    const { error } = await db
      .from('company_photos')
      .insert({ company_id: companyId, path, caption });
    if (!error) return ok(undefined);
    await db.storage.from('company-logos').remove([path]);
    return fail(error.message);
  }
  async deletePhoto(id: string): Promise<BR> {
    const db = await this.db();
    const { data } = await db.from('company_photos').delete().eq('id', id).select('path');
    if (!data?.length) return fail('photo not found');
    await db.storage.from('company-logos').remove(data.map((x) => x.path as string));
    return ok(undefined);
  }
  async orderReview(orderId: string): Promise<OrderReview | null> {
    const r = (await this.rows('my_order_review', { p_order: orderId }))[0];
    if (!r) return null;
    return {
      canReview: Boolean(r.can_review),
      review:
        r.rating === null
          ? null
          : {
              rating: Number(r.rating),
              body: r.body as string,
              status: r.status as 'pending' | 'published' | 'hidden',
              reply: text(r.reply),
            },
    };
  }
  reviewOrder(orderId: string, rating: number, body: string) {
    return this.rpc<'published' | 'pending'>('submit_order_review', {
      p_order: orderId,
      p_rating: rating,
      p_body: body,
    });
  }
  async staffPosts(): Promise<StaffPost[]> {
    const { data } = await (await this.db())
      .from('market_posts')
      .select(
        'id, service, city, details, created_at, company_id, companies(legal_name, trade_name)',
      )
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(100);
    return ((data as Row[] | null) ?? []).map((r) => {
      const c = r.companies as { legal_name: string; trade_name: string | null } | null;
      return {
        id: r.id as string,
        by: c ? (c.trade_name ?? c.legal_name) : 'Homeowner',
        service: r.service as PostService,
        city: r.city as string,
        details: r.details as string,
        createdAt: r.created_at as string,
      };
    });
  }
  async staffPhotos() {
    const { data } = await (await this.db())
      .from('company_photos')
      .select('id, path, caption, companies(legal_name, trade_name)')
      .eq('status', 'shown')
      .order('created_at', { ascending: false })
      .limit(60);
    return this.ownPhotos(data as Row[] | null);
  }
  removePost(id: string, note: string) {
    return this.rpc<void>('remove_market_post', { p_post: id, p_note: note });
  }
  async removePhoto(id: string, note: string): Promise<BR> {
    const db = await this.db();
    const { data } = await db.from('company_photos').select('path').eq('id', id).maybeSingle();
    const r = await this.rpc<void>('remove_company_photo', { p_photo: id, p_note: note });
    // The file itself too, so an old link stops working.
    if (r.ok && data) await db.storage.from('company-logos').remove([data.path as string]);
    return r;
  }
}

// ================================================================ local test stand-in
interface FPost extends PostInput {
  id: string;
  authorId: string;
  status: PostCard['status'];
  note: string | null;
  createdAt: string;
}
interface FAnswer {
  id: string;
  postId: string;
  technicianId: string;
  price: number;
  note: string | null;
  bookingId: string | null;
}
interface BStore {
  posts: Map<string, FPost>;
  answers: Map<string, FAnswer>;
  profiles: Map<string, { about: string; serves: Serves[] }>;
  photos: Map<string, OwnPhoto & { companyId: string }>;
}
const g = globalThis as unknown as { __vsFakeBoard?: BStore };
export const fakeBoard: BStore = (g.__vsFakeBoard ??= {
  posts: new Map(),
  answers: new Map(),
  profiles: new Map(),
  photos: new Map(),
});
const today = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const share = (price: number) => price - Math.round(price * 0.05);
const contact = (s: string) =>
  /([0-9][ ().+-]?){9,}/.test(s) || /(https?:|www\.|@)/i.test(s)
    ? 'leave phone numbers, emails and links out'
    : null;
const LEVELS = ['unverified', 'basic', 'verified', 'pro'];

class FakeBoard implements BoardService {
  private auth = new FakeAccountService();
  private uid() {
    return this.auth.currentUserId();
  }
  private async isAdmin() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  private manages(companyId: string, uid: string | null) {
    return fakeCompanies.members.some(
      (m) =>
        m.companyId === companyId && m.profileId === uid && ['owner', 'admin'].includes(m.role),
    );
  }
  private owns(p: FPost, uid: string | null) {
    return p.company_id ? this.manages(p.company_id, uid) : p.authorId === uid;
  }
  private tech(uid: string | null) {
    if (!uid) return null;
    return (
      [...fakeMarket.techs.values()].find((t) =>
        t.companyId
          ? fakeCompanies.members.some((m) => m.companyId === t.companyId && m.profileId === uid)
          : t.profileId === uid,
      ) ?? null
    );
  }
  private checked(t: ReturnType<FakeBoard['tech']>) {
    return Boolean(t && t.status === 'approved' && (t.licenceExpiry ?? '') >= today());
  }
  private alive(a: FAnswer) {
    const b = a.bookingId ? fakeMarket.bookings.get(a.bookingId) : undefined;
    return Boolean(b && !['cancelled', 'payment_expired', 'no_technician'].includes(b.status));
  }
  private of(postId: string) {
    return [...fakeBoard.answers.values()].filter((a) => a.postId === postId);
  }
  private left(p: FPost) {
    return Math.max(p.people - this.of(p.id).filter((a) => this.alive(a)).length, 0);
  }
  private block(p: FPost, uid: string | null): PostBlock | null {
    const t = this.tech(uid);
    if (!uid) return 'sign_in';
    if (this.owns(p, uid)) return 'own';
    if (!t) return 'not_technician';
    if (!this.checked(t)) return 'not_checked';
    if (p.company_id && t.companyId === p.company_id) return 'own';
    if (p.status !== 'open' || p.start_date <= today()) return 'closed';
    if (this.left(p) <= 0) return 'full';
    if (!p.company_id && this.of(p.id).filter((a) => a.technicianId !== t.id).length >= 5)
      return 'enough';
    return null;
  }
  private async card(p: FPost): Promise<PostCard> {
    const uid = await this.uid();
    const t = this.tech(uid);
    const mine = this.owns(p, uid);
    const full = mine || this.checked(t) || (await this.isAdmin());
    const c = p.company_id ? fakeCompanies.companies.get(p.company_id) : null;
    const a = this.of(p.id).find((x) => x.technicianId === t?.id);
    return {
      id: p.id,
      home: !p.company_id,
      service: p.service,
      company: c ? (c.tradeName ?? c.legalName) : null,
      companySlug: c?.slug ?? null,
      details: p.company_id || full ? p.details : null,
      photoPath: full ? p.photo_path : null,
      barangay: full ? p.barangay || null : null,
      kwp: p.declared_kwp,
      city: p.city,
      province: p.province || null,
      people: p.people,
      days: p.days,
      startDate: p.start_date,
      visitWindow: p.visit_window,
      dayPriceCentavos: p.day_price_centavos,
      techDayCentavos: p.day_price_centavos === null ? null : share(p.day_price_centavos),
      answers: this.of(p.id).length,
      placesLeft: this.left(p),
      maxAnswers: p.company_id ? null : 5,
      status: p.status,
      removedNote: mine ? p.note : null,
      sample: Boolean(c && isDemo(c.slug)),
      onBoard: p.on_board,
      mine,
      distanceKm: this.checked(t) ? 1 : null,
      blocked: this.block(p, uid),
      myAnswer: a ? { priceCentavos: a.price, note: a.note, picked: this.alive(a) } : null,
    };
  }
  async posts(q: PostQuery) {
    const uid = await this.uid();
    const see = this.checked(this.tech(uid)) || (await this.isAdmin());
    const list = [...fakeBoard.posts.values()]
      .filter(
        (p) =>
          p.status === 'open' &&
          p.start_date > today() &&
          this.left(p) > 0 &&
          (p.on_board || see || this.owns(p, uid)) &&
          (q.home === undefined || q.home === !p.company_id) &&
          p.city.toLowerCase().includes((q.city ?? '').trim().toLowerCase()),
      )
      .reverse()
      .slice((q.page ?? 0) * PAGE_SIZE, ((q.page ?? 0) + 1) * PAGE_SIZE);
    return Promise.all(list.map((p) => this.card(p)));
  }
  async post(id: string) {
    const p = fakeBoard.posts.get(id);
    if (!p) return null;
    const c = await this.card(p);
    const see = c.mine || c.myAnswer || (await this.isAdmin());
    return see || (p.status === 'open' && (p.on_board || c.details !== null)) ? c : null;
  }
  async createPost(i: PostInput): Promise<BR<string>> {
    const uid = await this.uid();
    if (!uid) return fail('sign in first');
    if (!fakeState.accounts.get(uid)?.privacyConsentAt)
      return fail('agree to the privacy notice first');
    if (i.company_id) {
      if (!this.manages(i.company_id, uid))
        return fail('only the company owner or an admin can hire');
      if (fakeCompanies.companies.get(i.company_id)?.verificationLevel === 'unverified')
        return fail('VServe checks your company first');
    } else if (i.service === 'crew') return fail(undefined);
    const bad = contact(i.details);
    if (bad) return fail(bad);
    const max = new Date(Date.now() + 8 * 3_600_000 + 60 * 86_400_000).toISOString().slice(0, 10);
    if (i.start_date <= today() || i.start_date > max)
      return fail('choose a date from tomorrow to 60 days ahead');
    const id = randomUUID();
    fakeBoard.posts.set(id, {
      ...i,
      ...(i.company_id ? { on_board: true } : { people: 1, days: 1, day_price_centavos: null }),
      id,
      authorId: uid,
      status: 'open',
      note: null,
      createdAt: new Date().toISOString(),
    });
    return ok(id);
  }
  async answer(postId: string, price: number | null, note: string): Promise<BR> {
    const p = fakeBoard.posts.get(postId);
    const uid = await this.uid();
    const t = this.tech(uid);
    if (!p) return fail('post not found');
    const mine = this.of(postId).find((a) => a.technicianId === t?.id);
    if (mine && this.alive(mine)) return fail('you are already picked');
    const why = this.block(p, uid);
    if (why)
      return fail(
        {
          sign_in: 'sign in first',
          own: 'you cannot take your own booking',
          not_technician: 'apply as a technician first',
          not_checked: 'VServe checks your licence first',
          sample: 'this is a sample',
          closed: 'this post is closed',
          full: 'someone is already picked',
          enough: 'this post has enough prices',
        }[why],
      );
    const bad = contact(note);
    if (bad) return fail(bad);
    const day = p.day_price_centavos ?? price;
    if (!day || day < 10_000) return fail('enter your price');
    const id = mine?.id ?? randomUUID();
    fakeBoard.answers.set(id, {
      id,
      postId,
      technicianId: t!.id,
      price: day,
      note: note.trim() || null,
      bookingId: null,
    });
    return ok(undefined);
  }
  async takeBack(postId: string): Promise<BR> {
    const t = this.tech(await this.uid());
    const a = this.of(postId).find((x) => x.technicianId === t?.id);
    if (!a) return fail('post not found');
    if (this.alive(a)) return fail('you are already picked');
    fakeBoard.answers.delete(a.id);
    return ok(undefined);
  }
  async answers(postId: string): Promise<PostAnswer[]> {
    const p = fakeBoard.posts.get(postId);
    if (!p || !(this.owns(p, await this.uid()) || (await this.isAdmin()))) return [];
    return this.of(postId)
      .sort((a, b) => a.price - b.price)
      .map((a) => {
        const t = fakeMarket.techs.get(a.technicianId)!;
        const rs = [...fakeMarket.reviews.values()].filter(
          (r) => r.technicianId === t.id && r.status === 'published',
        );
        const b = a.bookingId ? fakeMarket.bookings.get(a.bookingId) : undefined;
        return {
          id: a.id,
          technicianId: t.id,
          name: t.displayName,
          city: t.baseCity,
          licenceType: t.licenceType,
          listed: t.listing.listed,
          jobsDone: [...fakeMarket.bookings.values()].filter(
            (x) => x.technicianId === t.id && x.status === 'completed',
          ).length,
          ratingAvg: rs.length ? rs.reduce((s, r) => s + r.rating, 0) / rs.length : null,
          ratingCount: rs.length,
          distanceKm: 1,
          dayPriceCentavos: a.price,
          totalCentavos: a.price * p.days,
          note: a.note,
          bookingId: a.bookingId,
          bookingStatus: b?.status ?? null,
          picked: this.alive(a),
        };
      });
  }
  async pick(answerId: string): Promise<BR<string>> {
    const a = fakeBoard.answers.get(answerId);
    const p = a ? fakeBoard.posts.get(a.postId) : undefined;
    const uid = await this.uid();
    if (!a || !p || !uid || !this.owns(p, uid)) return fail('answer not found');
    if (this.alive(a)) return fail('you already picked this person');
    if (p.status !== 'open') return fail('this post is closed');
    if (this.left(p) <= 0) return fail('you already have enough people');
    const id = randomUUID();
    const now = new Date().toISOString();
    const total = a.price * p.days;
    const t = fakeMarket.techs.get(a.technicianId)!;
    fakeMarket.bookings.set(id, {
      id,
      customerId: uid,
      input: {
        service: p.service,
        declared_kwp: p.declared_kwp,
        address: p.address,
        barangay: p.barangay,
        city: p.city,
        province: p.province,
        lat: p.lat,
        lng: p.lng,
        visit_date: p.start_date,
        visit_window: p.visit_window,
        contact_phone: p.contact_phone,
        notes: p.details,
        roof_photo_path: p.photo_path,
        technician_id: t.id,
        company_id: p.company_id,
        work_days: p.days,
      },
      status: 'pending_payment',
      priceCentavos: total,
      techCentavos: share(total),
      paymentDueAt: new Date(Date.now() + 86_400_000).toISOString(),
      paidAt: null,
      broadcastAt: null,
      radiusKm: 20,
      technicianId: null,
      requestedId: t.id,
      requestedAt: now,
      reschedules: 0,
      checklist: {},
      photos: [],
      history: [
        {
          from: null,
          to: 'pending_payment',
          role: 'customer',
          note: `Picked ${t.displayName} in the marketplace`,
          at: now,
        },
      ],
      refunds: [],
      dispute: null,
      payout: null,
      createdAt: now,
    });
    a.bookingId = id;
    return ok(id);
  }
  async close(postId: string): Promise<BR> {
    const p = fakeBoard.posts.get(postId);
    if (!p || !this.owns(p, await this.uid())) return fail('post not found');
    if (p.status !== 'open') return fail('this post is closed');
    p.status = 'closed';
    return ok(undefined);
  }
  async myPosts(companyId: string | null): Promise<MyPost[]> {
    const uid = await this.uid();
    return [...fakeBoard.posts.values()]
      .filter((p) => p.company_id === companyId && this.owns(p, uid))
      .reverse()
      .map((p) => ({
        id: p.id,
        service: p.service,
        city: p.city,
        startDate: p.start_date,
        days: p.days,
        people: p.people,
        placesLeft: this.left(p),
        answers: this.of(p.id).length,
        status: p.status === 'open' && p.start_date <= today() ? 'closed' : p.status,
      }));
  }
  async myAnswers(): Promise<MyAnswer[]> {
    const t = this.tech(await this.uid());
    if (!t) return [];
    return [...fakeBoard.answers.values()]
      .filter((a) => a.technicianId === t.id)
      .reverse()
      .map((a) => {
        const p = fakeBoard.posts.get(a.postId)!;
        const b = a.bookingId ? fakeMarket.bookings.get(a.bookingId) : undefined;
        const c = p.company_id ? fakeCompanies.companies.get(p.company_id) : null;
        return {
          postId: p.id,
          service: p.service,
          company: c ? (c.tradeName ?? c.legalName) : null,
          city: p.city,
          startDate: p.start_date,
          days: p.days,
          techCentavos: share(a.price * p.days),
          state:
            b?.status === 'pending_payment'
              ? ('picked' as const)
              : this.alive(a)
                ? ('job' as const)
                : p.status !== 'open' || p.start_date <= today()
                  ? ('closed' as const)
                  : this.left(p) <= 0
                    ? ('other' as const)
                    : ('waiting' as const),
          bookingId: b && b.technicianId === t.id ? b.id : null,
        };
      });
  }
  async companies(q: CompanyQuery): Promise<CompanyCard[]> {
    const city = (q.city ?? '').trim().toLowerCase();
    return [...fakeCompanies.companies.values()]
      .filter((c) => c.verificationLevel !== 'unverified' && (!q.slug || c.slug === q.slug))
      .map((c) => {
        const rs = [...fakeRequests.reviews.values()].filter(
          (r) => r.companyId === c.id && r.status === 'published',
        );
        const sells =
          LEVELS.indexOf(c.verificationLevel) >= 2
            ? [...fakeShop.listings.values()].filter((l) => l.companyId === c.id && l.active)
            : [];
        const m = fakeBoard.profiles.get(c.id);
        const installs = c.type !== 'distributor';
        return {
          slug: c.slug,
          name: c.tradeName ?? c.legalName,
          type: c.type,
          level: c.verificationLevel as CompanyCard['level'],
          cities: c.cities,
          about: m?.about || null,
          serves: m?.serves ?? [],
          ratingAvg: rs.length ? rs.reduce((s, r) => s + r.rating, 0) / rs.length : null,
          ratingCount: rs.length,
          finished: installs
            ? [...fakeRequests.invites.values()].filter(
                (i) => i.companyId === c.id && i.completedAt,
              ).length
            : [...fakeOrders.orders.values()].filter(
                (o) => o.sellerId === c.id && ['delivered', 'released'].includes(o.status),
              ).length,
          brands: [],
          items: sells.length,
          photos: [...fakeBoard.photos.values()]
            .filter((p) => p.companyId === c.id)
            .reverse()
            .map(({ url, caption }) => ({ url, caption })),
          takesCustomers: installs && (fakeRequests.market.get(c.id)?.accepting ?? true),
        };
      })
      .filter(
        (c) =>
          (!q.kind ||
            (q.kind === 'installer'
              ? c.type !== 'distributor'
              : c.type === 'distributor' || c.items > 0)) &&
          (!q.serves || c.serves.includes(q.serves)) &&
          (!city || c.cities.some((x) => x.toLowerCase().includes(city))),
      )
      .sort(
        (a, b) =>
          LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) ||
          (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) ||
          a.name.localeCompare(b.name),
      );
  }
  async profile(companyId: string) {
    const m = fakeBoard.profiles.get(companyId);
    return {
      about: m?.about ?? '',
      serves: m?.serves ?? [],
      photos: [...fakeBoard.photos.values()].filter((p) => p.companyId === companyId).reverse(),
    };
  }
  async saveProfile(companyId: string, about: string, serves: Serves[]): Promise<BR> {
    if (!this.manages(companyId, await this.uid()))
      return fail('only the company owner or an admin can hire');
    const bad = contact(about);
    if (bad) return fail(bad);
    fakeBoard.profiles.set(companyId, { about, serves });
    return ok(undefined);
  }
  async addPhoto(companyId: string, file: File, _ext: string, caption: string): Promise<BR> {
    if (!this.manages(companyId, await this.uid()))
      return fail('only the company owner or an admin can hire');
    const bad = contact(caption);
    if (bad) return fail(bad);
    const id = randomUUID();
    const data = Buffer.from(await file.arrayBuffer()).toString('base64');
    fakeBoard.photos.set(id, { id, companyId, caption, url: `data:${file.type};base64,${data}` });
    return ok(undefined);
  }
  async deletePhoto(id: string): Promise<BR> {
    const p = fakeBoard.photos.get(id);
    if (!p || !this.manages(p.companyId, await this.uid())) return fail('photo not found');
    fakeBoard.photos.delete(id);
    return ok(undefined);
  }
  async orderReview(orderId: string): Promise<OrderReview | null> {
    const o = fakeOrders.orders.get(orderId);
    if (!o || o.buyerId !== (await this.uid())) return null;
    const v = [...fakeRequests.reviews.values()].find((r) => r.orderId === orderId);
    return {
      canReview: !v && ['delivered', 'released'].includes(o.status),
      review: v ? { rating: v.rating, body: v.body, status: v.status, reply: v.reply } : null,
    };
  }
  async reviewOrder(
    orderId: string,
    rating: number,
    body: string,
  ): Promise<BR<'published' | 'pending'>> {
    const s = await this.orderReview(orderId);
    const o = fakeOrders.orders.get(orderId);
    if (!s || !o) return fail('order not found');
    if (s.review) return fail('you already reviewed this order');
    if (!s.canReview) return fail('reviews open after the order arrives');
    const flags = contact(body) ? ['contact_or_link'] : [];
    const status = flags.length ? 'pending' : 'published';
    const id = randomUUID();
    fakeRequests.reviews.set(id, {
      id,
      companyId: o.sellerId,
      inviteId: null,
      orderId,
      reviewerId: o.buyerId,
      rating,
      body,
      reviewer: fakeState.accounts.get(o.buyerId)?.fullName ?? 'Customer',
      status,
      flags,
      systemKwp: null,
      billBeforeCentavos: null,
      billAfterCentavos: null,
      reply: null,
      createdAt: new Date().toISOString(),
    });
    return ok(status);
  }
  async staffPosts(): Promise<StaffPost[]> {
    if (!(await this.isAdmin())) return [];
    return [...fakeBoard.posts.values()]
      .filter((p) => p.status === 'open')
      .reverse()
      .map((p) => ({
        id: p.id,
        by: p.company_id
          ? (fakeCompanies.companies.get(p.company_id)?.legalName ?? 'Company')
          : 'Homeowner',
        service: p.service,
        city: p.city,
        details: p.details,
        createdAt: p.createdAt,
      }));
  }
  async staffPhotos(): Promise<OwnPhoto[]> {
    if (!(await this.isAdmin())) return [];
    return [...fakeBoard.photos.values()].map((p) => ({
      ...p,
      company: fakeCompanies.companies.get(p.companyId)?.legalName,
    }));
  }
  async removePost(id: string, note: string): Promise<BR> {
    if (!(await this.isAdmin())) return fail('admins only');
    if (note.trim().length < 5) return fail('give a reason');
    const p = fakeBoard.posts.get(id);
    if (!p) return fail('post not found');
    p.status = 'removed';
    p.note = note.trim();
    return ok(undefined);
  }
  async removePhoto(id: string, note: string): Promise<BR> {
    if (!(await this.isAdmin())) return fail('admins only');
    if (note.trim().length < 5) return fail('give a reason');
    return fakeBoard.photos.delete(id) ? ok(undefined) : fail('photo not found');
  }
}

export function getBoardService(): BoardService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeBoard() : d === 'supabase' ? new SupabaseBoard() : null;
}
