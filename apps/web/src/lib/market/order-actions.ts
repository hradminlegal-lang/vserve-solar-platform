'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getAccountService } from '../auth';
import { normalizePhMobile } from '../auth/validation';
import type { FormState } from '../services/actions';
import { getOrderService } from './orders';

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
const UUID = /^[0-9a-f-]{36}$/i;
/** Only paths on this site may be used to come back after paying. */
const safePath = (p: string, fallback: string) =>
  /^\/[a-z0-9/_-]{1,200}$/i.test(p) ? p : fallback;
const checkoutUrl = (chargeId: string, back: string) =>
  `/checkout/${chargeId}?${new URLSearchParams({ back }).toString()}`;

export async function addToCartAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const listingId = str(f, 'listingId');
  if (!UUID.test(listingId)) return err('Item not found.');
  if (!(await getAccountService()?.currentUserId()))
    redirect(`/sign-in?${new URLSearchParams({ next: `/shop/${listingId}` }).toString()}`);
  const qty = Number(str(f, 'qty'));
  if (!Number.isInteger(qty) || qty < 1) return err('Enter a quantity of 1 or more.', echo(f));
  const r = await svc.cartSet(listingId, qty);
  if (!r.ok) return err(r.message, echo(f));
  revalidatePath('/cart');
  redirect('/cart');
}

export async function updateCartAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const qty = f.get('remove') === '1' ? 0 : Number(str(f, 'qty'));
  if (!Number.isInteger(qty) || qty < 0) return err('Enter a whole number.');
  const r = await svc.cartSet(str(f, 'listingId'), qty);
  if (!r.ok) return err(r.message);
  revalidatePath('/cart');
  return { status: 'ok', message: qty ? 'Quantity updated.' : 'Removed.' };
}

export async function checkoutAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const phone = normalizePhMobile(str(f, 'phone'));
  if (!phone) return err('Enter a mobile number like 0917 123 4567.', values);
  const fulfilment = str(f, 'fulfilment') === 'pickup' ? 'pickup' : 'delivery';
  const company = str(f, 'company');
  const r = await svc.checkout({
    fulfilment,
    address: fulfilment === 'delivery' ? str(f, 'address') : null,
    phone,
    note: str(f, 'note') || null,
    companyId: UUID.test(company) ? company : null,
  });
  if (!r.ok) return err(r.message, values);
  revalidatePath('/cart');
  redirect(checkoutUrl(r.value, '/me/orders'));
}

export async function payChargeAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.startPayment(str(f, 'chargeId'), safePath(str(f, 'back'), '/me/orders'));
  if (!r.ok) return err(r.message);
  redirect(r.value.url);
}

/** Test mode only: stands in for the verified PayMongo webhook. The real path never uses it. */
export async function devPayChargeAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc?.devPay) return err('Not available.');
  const r = await svc.devPay(str(f, 'chargeId'));
  if (!r.ok) return err(r.message);
  redirect(`${safePath(str(f, 'back'), '/me/orders')}?paid=1`);
}

export async function payPurchaseOrderAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.payPurchaseOrder(str(f, 'poId'));
  if (!r.ok) return err(r.message);
  redirect(checkoutUrl(r.value, safePath(str(f, 'back'), '/')));
}

export async function requestMilestoneAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.requestMilestone(str(f, 'contractId'), Number(str(f, 'pos')));
  if (!r.ok) return err(r.message);
  revalidatePath(safePath(str(f, 'back'), '/'));
  return { status: 'ok', message: 'Payment requested. The customer gets an email.' };
}

export async function payMilestoneAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getOrderService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.payMilestone(str(f, 'milestoneId'));
  if (!r.ok) return err(r.message);
  redirect(checkoutUrl(r.value, '/me/projects'));
}
