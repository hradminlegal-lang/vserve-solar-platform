'use server';

import { revalidatePath } from 'next/cache';
import type { FormState } from '../services/actions';
import type { OR } from './orders';
import { getSaleService, type SaleKind } from './sales';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const echo = (f: FormData) =>
  Object.fromEntries(
    [...f.entries()]
      .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
      .map(([k, v]) => [k, String(v)]),
  );
const err = (message: string, values?: Record<string, string>): FormState => ({
  status: 'error',
  message,
  values,
});
const NO_SERVICE = 'The marketplace is not switched on yet.';
const KINDS: SaleKind[] = ['order', 'po', 'milestone'];
const kindOf = (f: FormData) => KINDS.find((k) => k === str(f, 'kind')) ?? 'order';

function finish(r: OR, f: FormData, message: string): FormState {
  if (!r.ok) return err(r.message, echo(f));
  const back = str(f, 'back');
  if (/^\/[a-z0-9/_-]{1,200}$/i.test(back)) revalidatePath(back);
  return { status: 'ok', message };
}

export async function shipOrderAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  const serials: Record<string, string[]> = {};
  for (const [k, v] of f.entries())
    if (k.startsWith('serials:') && typeof v === 'string') serials[k.slice(8)] = v.split(/[\n,;]+/);
  const r = await svc.ship(str(f, 'id'), str(f, 'tracking'), serials);
  return finish(r, f, 'Saved. The buyer gets an email.');
}

export async function markDoneAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  return finish(await svc.markDone(kindOf(f), str(f, 'id')), f, 'Saved. The buyer gets an email.');
}

export async function confirmSaleAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  const kind = kindOf(f) === 'milestone' ? 'milestone' : 'order';
  return finish(await svc.confirm(kind, str(f, 'id')), f, 'Confirmed. Thank you.');
}

export async function cancelOrderAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.cancel(str(f, 'id'), str(f, 'reason'));
  return finish(r, f, 'Order cancelled. The full amount is refunded.');
}

export async function openDisputeAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  const kind = kindOf(f);
  const id = str(f, 'id');
  const reason = str(f, 'reason');
  const files = f.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0);
  if (reason.length < 10) return err('Describe the problem in 10 to 2,000 characters.', { reason });
  if (files.length > 5) return err('Add up to 5 photos.', { reason });
  const photos: string[] = [];
  for (const file of files) {
    const up = await svc.uploadPhoto(kind, id, file);
    if (!up.ok) return err(up.message, { reason });
    photos.push(up.value);
  }
  return finish(await svc.dispute(kind, id, reason, photos), f, 'Reported. VServe will decide.');
}

// ---------------------------------------------------------------- VServe staff
const ADMIN = '/admin/sales';

export async function resolveDisputeAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  const text = str(f, 'refund').replace(/[₱,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text))
    return err('Enter the refund in pesos (0 for no refund).', echo(f));
  const r = await svc.resolve(str(f, 'id'), Math.round(Number(text) * 100), str(f, 'note'));
  if (!r.ok) return err(r.message, echo(f));
  revalidatePath(ADMIN);
  return { status: 'ok', message: 'Decision saved. Both sides get an email.' };
}

async function staff(run: (id: string) => Promise<OR> | undefined, f: FormData, message: string) {
  const r = await run(str(f, 'id'));
  if (!r) return err(NO_SERVICE);
  if (!r.ok) return err(r.message, echo(f));
  revalidatePath(ADMIN);
  return { status: 'ok', message } satisfies FormState;
}
export async function payoutPaidAction(_: FormState, f: FormData): Promise<FormState> {
  const ref = str(f, 'reference');
  return staff((id) => getSaleService()?.payoutPaid(id, ref), f, 'Marked as sent.');
}
export async function refundDoneAction(_: FormState, f: FormData): Promise<FormState> {
  const ref = str(f, 'reference');
  return staff((id) => getSaleService()?.refundDone(id, ref), f, 'Marked as refunded.');
}
export async function refundRetryAction(_: FormState, f: FormData): Promise<FormState> {
  return staff((id) => getSaleService()?.refundRetry(id), f, 'The refund will be tried again.');
}
export async function odooRetryAction(_: FormState, f: FormData): Promise<FormState> {
  return staff((id) => getSaleService()?.odooRetry(id), f, 'It will be sent to Odoo again.');
}

export async function setOdooSkuAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSaleService();
  if (!svc) return err(NO_SERVICE);
  return finish(await svc.setOdooSku(str(f, 'id'), str(f, 'sku')), f, 'Odoo SKU saved.');
}
