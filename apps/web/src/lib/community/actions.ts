'use server';

import { revalidatePath } from 'next/cache';
import type { FormState } from '../services/actions';
import { getCommunityService } from './service';
import { AnswerSchema, AskSchema } from './types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const err = (message: string, values?: Record<string, string>): FormState => ({
  status: 'error',
  message,
  values,
});
const OFF = 'The community is not switched on yet.';
const WAITS = 'Sent. VServe reads every post before others can see it.';

export async function askAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getCommunityService();
  if (!svc) return err(OFF);
  const values = {
    topic: str(f, 'topic'),
    title: str(f, 'title'),
    body: str(f, 'body'),
    name: str(f, 'name'),
  };
  const p = AskSchema.safeParse(values);
  if (!p.success) return err(p.error.issues[0]?.message ?? 'Check the form.', values);
  const r = await svc.ask(p.data);
  if (!r.ok) return err(r.message, values);
  revalidatePath('/community/mine');
  return { status: 'ok', message: WAITS };
}

export async function answerAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getCommunityService();
  if (!svc) return err(OFF);
  const values = { body: str(f, 'body'), name: str(f, 'name') };
  const p = AnswerSchema.safeParse({ ...values, question: str(f, 'question') });
  if (!p.success) return err(p.error.issues[0]?.message ?? 'Check the form.', values);
  const r = await svc.answer(p.data);
  if (!r.ok) return err(r.message, values);
  revalidatePath('/community/mine');
  return { status: 'ok', message: WAITS };
}

export async function reportAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getCommunityService();
  if (!svc) return err(OFF);
  const reason = str(f, 'reason');
  if (reason.length < 5 || reason.length > 300)
    return err('Tell us what is wrong, in 5 to 300 letters.', { reason });
  const r = await svc.report(str(f, 'post'), reason);
  return r.ok
    ? { status: 'ok', message: 'Thank you. VServe will look at it.' }
    : err(r.message, { reason });
}

export async function removePostAction(_: FormState, f: FormData): Promise<FormState> {
  const r = await getCommunityService()?.remove(str(f, 'post'));
  if (!r?.ok) return err(r?.message ?? OFF);
  revalidatePath('/community', 'layout');
  return { status: 'ok', message: 'Taken back.' };
}

export async function moderatePostAction(_: FormState, f: FormData): Promise<FormState> {
  const note = str(f, 'note');
  const r = await getCommunityService()?.moderate(
    str(f, 'post'),
    str(f, 'decision') === 'publish',
    note,
  );
  if (!r?.ok) return err(r?.message ?? OFF, { note, decision: str(f, 'decision') });
  revalidatePath('/community', 'layout');
  revalidatePath('/admin/community');
  return { status: 'ok', message: 'Saved.' };
}
