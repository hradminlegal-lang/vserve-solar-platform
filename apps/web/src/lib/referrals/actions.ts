'use server';

import { revalidatePath } from 'next/cache';
import type { OR } from '../market/orders';
import type { FormState } from '../services/actions';
import { getReferralService, type ReferralService } from './service';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
async function run(
  f: FormData,
  path: string,
  message: string,
  go: (s: ReferralService) => Promise<OR>,
): Promise<FormState> {
  const svc = getReferralService();
  if (!svc) return { status: 'error', message: 'Referrals are not switched on yet.' };
  const r = await go(svc);
  if (!r.ok)
    return {
      status: 'error',
      message: r.message,
      values: Object.fromEntries(
        [...f.entries()]
          .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
          .map(([k, v]) => [k, String(v)]),
      ),
    };
  revalidatePath(path);
  return { status: 'ok', message };
}
const ME = '/me/referrals';
const ADMIN = '/admin/referrals';

export async function getCodeAction(_: FormState, f: FormData) {
  return run(f, ME, 'Your code is ready.', (s) => s.getCode());
}
export async function applyAmbassadorAction(_: FormState, f: FormData) {
  return run(f, ME, 'Sent. VServe will email you.', (s) => s.apply(str(f, 'note')));
}
export async function payoutDetailsAction(_: FormState, f: FormData) {
  return run(f, ME, 'Saved.', (s) =>
    s.saveDetails({
      method: str(f, 'method'),
      bank: str(f, 'bank'),
      name: str(f, 'name'),
      number: str(f, 'number'),
    }),
  );
}
export async function companyReferralsAction(_: FormState, f: FormData) {
  const slug = str(f, 'slug').replace(/[^a-z0-9-]/g, '');
  const on = str(f, 'on') === 'yes';
  return run(f, `/w/${slug}/settings`, on ? 'You joined.' : 'You left.', (s) =>
    s.setCompany(str(f, 'companyId'), on),
  );
}
export async function decideAmbassadorAction(_: FormState, f: FormData) {
  return run(f, ADMIN, 'Saved.', (s) => s.decide(str(f, 'id'), str(f, 'approve') === 'yes'));
}
export async function payReferrerAction(_: FormState, f: FormData) {
  return run(f, ADMIN, 'Marked as sent.', (s) => s.pay(str(f, 'id'), str(f, 'reference')));
}
export async function reverseReferralAction(_: FormState, f: FormData) {
  return run(f, ADMIN, 'Reversed.', (s) => s.reverse(str(f, 'id'), str(f, 'reason')));
}
