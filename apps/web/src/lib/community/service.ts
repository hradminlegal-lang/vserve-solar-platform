import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService, fakeState } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeMarket } from '../services/service';
import { createSupabaseServerClient } from '../supabase/server';
import type {
  AnswerInput,
  Answer,
  AskInput,
  MyPost,
  Question,
  QueueItem,
  Topic,
  Writer,
} from './types';

export type CR<T = void> = { ok: true; value: T } | { ok: false; message: string };
export const PAGE_SIZE = 20;

export interface CommunityService {
  questions(topic: Topic | null, page: number): Promise<Question[]>;
  thread(id: string): Promise<{ question: Question; answers: Answer[] } | null>;
  ask(i: AskInput): Promise<CR<string>>;
  answer(i: AnswerInput): Promise<CR<string>>;
  report(id: string, reason: string): Promise<CR>;
  mine(): Promise<MyPost[]>;
  remove(id: string): Promise<CR>;
  // VServe staff
  queue(): Promise<QueueItem[]>;
  moderate(id: string, publish: boolean, note: string): Promise<CR>;
}

const MESSAGES: Record<string, string> = {
  'sign in first': 'Sign in first.',
  'agree to the privacy notice first': 'Agree to the privacy notice first.',
  'leave phone numbers, emails and links out':
    'Leave phone numbers, emails and links out. Everyone can read this.',
  'that is enough for today': 'You have posted 5 times today. Come back tomorrow.',
  'question not found': 'That question is not open any more.',
  'post not found': 'That post is not there any more.',
  'give a reason': 'Give a reason (at least 5 letters).',
  'admins only': 'Only VServe staff can do this.',
};
const ok = <T>(value: T): CR<T> => ({ ok: true, value });
const fail = (m: string | undefined): CR<never> => ({
  ok: false,
  message: MESSAGES[m ?? ''] ?? 'Something went wrong. Try again.',
});
type Row = Record<string, unknown>;
const text = (v: unknown) => (v as string | null) ?? null;
const writer = (r: Row): Writer => ({
  name: r.shown_as as string,
  badge: r.badge as Writer['badge'],
  company: text(r.company),
  sample: Boolean(r.sample),
});
const question = (r: Row, answers: number): Question => ({
  id: r.id as string,
  topic: r.topic as Topic,
  title: r.title as string,
  body: r.body as string,
  by: writer(r),
  answers,
  createdAt: r.created_at as string,
});
const UUID = /^[0-9a-f-]{36}$/i;

class SupabaseCommunity implements CommunityService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async rpc<T>(fn: string, args: Row): Promise<CR<T>> {
    const { data, error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : ok(data as T);
  }
  async questions(topic: Topic | null, page: number) {
    const r = await this.rpc<Row[]>('community_questions', {
      p_topic: topic,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    });
    return r.ok ? r.value.map((x) => question(x, Number(x.answers))) : [];
  }
  async thread(id: string) {
    if (!UUID.test(id)) return null;
    const r = await this.rpc<Row[]>('community_thread', { p_question: id });
    const q = r.ok ? r.value.find((x) => x.is_question) : null;
    if (!r.ok || !q) return null;
    const answers = r.value
      .filter((x) => !x.is_question)
      .map((x) => ({
        id: x.id as string,
        body: x.body as string,
        by: writer(x),
        createdAt: x.created_at as string,
      }));
    return { question: question(q, answers.length), answers };
  }
  ask(i: AskInput) {
    return this.rpc<string>('community_ask', {
      p_topic: i.topic,
      p_title: i.title,
      p_body: i.body,
      p_name: i.name,
    });
  }
  answer(i: AnswerInput) {
    return this.rpc<string>('community_answer', {
      p_question: i.question,
      p_body: i.body,
      p_name: i.name,
    });
  }
  report(id: string, reason: string) {
    return this.rpc<void>('community_report', { p_post: id, p_reason: reason });
  }
  async mine() {
    const db = await this.db();
    const { data: u } = await db.auth.getUser();
    if (!u.user) return [];
    const { data } = await db
      .from('community_posts')
      .select('id, parent_id, title, body, status, moderation_note, created_at')
      .eq('author_id', u.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    return ((data as Row[] | null) ?? []).map((r) => ({
      id: r.id as string,
      questionId: (r.parent_id ?? r.id) as string,
      title: text(r.title),
      body: r.body as string,
      status: r.status as MyPost['status'],
      note: text(r.moderation_note),
      createdAt: r.created_at as string,
    }));
  }
  remove(id: string) {
    return this.rpc<void>('community_remove', { p_post: id });
  }
  async queue() {
    const r = await this.rpc<Row[]>('community_queue', {});
    return r.ok
      ? r.value.map((x) => ({
          id: x.id as string,
          question: text(x.question),
          topic: x.topic as Topic | null,
          title: text(x.title),
          body: x.body as string,
          by: writer(x),
          status: x.status as QueueItem['status'],
          reports: (x.reports as string[]) ?? [],
          createdAt: x.created_at as string,
        }))
      : [];
  }
  moderate(id: string, publish: boolean, note: string) {
    return this.rpc<void>('community_moderate', { p_post: id, p_publish: publish, p_note: note });
  }
}

// ---------------------------------------------------------------- fake, for local browser tests
interface FPost {
  id: string;
  authorId: string;
  parentId: string | null;
  topic: Topic | null;
  title: string | null;
  body: string;
  name: string;
  status: 'pending' | 'published' | 'hidden';
  note: string | null;
  createdAt: string;
  reports: Map<string, string>;
}
const g = globalThis as unknown as { __vsFakeCommunity?: Map<string, FPost> };
const posts: Map<string, FPost> = (g.__vsFakeCommunity ??= new Map());
const hasContact = (s: string) => /([0-9][ ().+-]?){9,}/.test(s) || /(https?:|www\.|@)/i.test(s);

class FakeCommunity implements CommunityService {
  private auth = new FakeAccountService();
  private by(p: FPost): Writer {
    const base = { name: p.name, company: null, sample: false };
    if (fakeState.accounts.get(p.authorId)?.isAdmin) return { ...base, badge: 'vserve' };
    if (
      [...fakeMarket.techs.values()].some(
        (t) => t.profileId === p.authorId && t.status === 'approved',
      )
    )
      return { ...base, badge: 'technician' };
    const c = fakeCompanies.members
      .filter((m) => m.profileId === p.authorId)
      .map((m) => fakeCompanies.companies.get(m.companyId))
      .find((x) => x && x.verificationLevel !== 'unverified');
    return c
      ? { ...base, badge: 'company', company: c.tradeName ?? c.legalName }
      : { ...base, badge: 'customer' };
  }
  private answersOf(id: string) {
    return [...posts.values()].filter((p) => p.parentId === id && p.status === 'published');
  }
  private view(p: FPost): Question {
    return {
      id: p.id,
      topic: p.topic!,
      title: p.title!,
      body: p.body,
      by: this.by(p),
      answers: this.answersOf(p.id).length,
      createdAt: p.createdAt,
    };
  }
  private async add(p: Pick<FPost, 'parentId' | 'topic' | 'title' | 'body' | 'name'>) {
    const me = await this.auth.getAccount();
    if (!me) return fail('sign in first');
    if (!me.privacyConsentAt) return fail('agree to the privacy notice first');
    if ([...posts.values()].filter((x) => x.authorId === me.id).length >= 5)
      return fail('that is enough for today');
    if (hasContact(`${p.title ?? ''} ${p.body} ${p.name}`))
      return fail('leave phone numbers, emails and links out');
    const id = randomUUID();
    posts.set(id, {
      ...p,
      id,
      authorId: me.id,
      status: 'pending',
      note: null,
      createdAt: new Date().toISOString(),
      reports: new Map(),
    });
    return ok(id);
  }
  async questions(topic: Topic | null, page: number) {
    return [...posts.values()]
      .filter((p) => !p.parentId && p.status === 'published' && (!topic || p.topic === topic))
      .reverse()
      .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
      .map((p) => this.view(p));
  }
  async thread(id: string) {
    const q = posts.get(id);
    if (!q || q.parentId || q.status !== 'published') return null;
    return {
      question: this.view(q),
      answers: this.answersOf(id).map((p) => ({
        id: p.id,
        body: p.body,
        by: this.by(p),
        createdAt: p.createdAt,
      })),
    };
  }
  ask(i: AskInput) {
    return this.add({ parentId: null, topic: i.topic, title: i.title, body: i.body, name: i.name });
  }
  async answer(i: AnswerInput) {
    if (!(await this.thread(i.question))) return fail('question not found');
    return this.add({
      parentId: i.question,
      topic: null,
      title: null,
      body: i.body,
      name: i.name,
    });
  }
  async report(id: string, reason: string) {
    const uid = await this.auth.currentUserId();
    if (!uid) return fail('sign in first');
    const p = posts.get(id);
    if (p?.status !== 'published') return fail('post not found');
    p.reports.set(uid, reason);
    return ok(undefined);
  }
  async mine() {
    const uid = await this.auth.currentUserId();
    return [...posts.values()]
      .filter((p) => p.authorId === uid)
      .reverse()
      .map((p) => ({
        id: p.id,
        questionId: p.parentId ?? p.id,
        title: p.title,
        body: p.body,
        status: p.status,
        note: p.note,
        createdAt: p.createdAt,
      }));
  }
  async remove(id: string) {
    const uid = await this.auth.currentUserId();
    const p = posts.get(id);
    if (!p || p.authorId !== uid) return fail('post not found');
    if ([...posts.values()].some((a) => a.parentId === id && a.authorId !== uid))
      Object.assign(p, {
        status: 'hidden',
        title: 'Taken back by the writer',
        body: '',
        name: 'Removed',
        note: 'Taken back by the writer',
      });
    else posts.delete(id);
    return ok(undefined);
  }
  private async staff() {
    return (await this.auth.getAccount())?.isAdmin ?? false;
  }
  async queue() {
    if (!(await this.staff())) return [];
    return [...posts.values()]
      .filter((p) => p.status === 'pending' || p.reports.size)
      .map((p) => ({
        id: p.id,
        question: p.parentId ? (posts.get(p.parentId)?.title ?? null) : null,
        topic: p.topic,
        title: p.title,
        body: p.body,
        by: this.by(p),
        status: p.status,
        reports: [...p.reports.values()],
        createdAt: p.createdAt,
      }));
  }
  async moderate(id: string, publish: boolean, note: string) {
    if (!(await this.staff())) return fail('admins only');
    if (!publish && note.trim().length < 5) return fail('give a reason');
    const p = posts.get(id);
    if (!p) return fail('post not found');
    p.status = publish ? 'published' : 'hidden';
    p.note = note.trim() || null;
    p.reports.clear();
    return ok(undefined);
  }
}

export function getCommunityService(): CommunityService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeCommunity() : d === 'supabase' ? new SupabaseCommunity() : null;
}
