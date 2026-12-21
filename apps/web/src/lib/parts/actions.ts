'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { normalizePhMobile } from '../auth/validation';
import type { FormState } from '../services/actions';
import { getPartsService } from './service';
import {
  type AwardChoice,
  QuoteInputSchema,
  RfqDraftSchema,
  RfqLineSchema,
  SupplierProfileSchema,
} from './types';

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
/** Pesos typed in a form → integer centavos. Empty → null. */
const centavos = (v: string): number | null | 'bad' => {
  if (v.trim() === '') return null;
  const n = Number(v.replace(/[,₱\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 'bad';
};
const optNum = (v: string): number | null | 'bad' => {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 'bad';
};
const NO_SERVICE = 'Parts requests are not switched on yet.';
const paths = (company: string, extra: string[] = []) => {
  revalidatePath(`/w/${company}/parts`);
  revalidatePath(`/w/${company}/supplier`);
  for (const p of extra) revalidatePath(p);
};

// ---------------------------------------------------------------- supplier profile
export async function saveSupplierProfileAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const values = { ...echo(f), regions: f.getAll('regions').map(String).join(',') };
  const phoneRaw = str(f, 'contactPhone');
  const phone = phoneRaw ? normalizePhMobile(phoneRaw) : null;
  if (phoneRaw && !phone) return err('Enter a mobile number like 0917 123 4567.', values);
  const parsed = SupplierProfileSchema.safeParse({
    active: f.get('active') === 'on',
    kind: str(f, 'kind'),
    regions: f.getAll('regions').map(String),
    brands: str(f, 'brands')
      .split(/[,\n]/)
      .map((b) => b.trim())
      .filter(Boolean),
    contactName: str(f, 'contactName') || null,
    contactEmail: str(f, 'contactEmail') || null,
    contactPhone: phone,
  });
  if (!parsed.success) return err(parsed.error.issues[0]?.message ?? 'Check the form.', values);
  const res = await svc.saveSupplierProfile(str(f, 'companyId'), parsed.data);
  if (!res.ok) return err(res.message, values);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/settings/supplier`]);
  return { status: 'ok', message: 'Saved.', values };
}

// ---------------------------------------------------------------- buyer
export async function saveRfqAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  let lines: unknown;
  try {
    lines = JSON.parse(str(f, 'lines'));
  } catch {
    return err('Check the lines.');
  }
  const lineCheck = RfqLineSchema.array().safeParse(lines);
  if (!lineCheck.success) {
    const i = Number(lineCheck.error.issues[0]?.path[0] ?? 0);
    return err(`Check line ${i + 1}: item, unit and a quantity above zero are needed.`);
  }
  const parsed = RfqDraftSchema.safeParse({
    title: str(f, 'title'),
    leadId: str(f, 'leadId') || null,
    designId: str(f, 'designId') || null,
    designVersion: str(f, 'designVersion') ? Number(str(f, 'designVersion')) : null,
    deliveryAddress: str(f, 'deliveryAddress'),
    deliveryRegion: str(f, 'deliveryRegion'),
    neededBy: str(f, 'neededBy'),
    notes: str(f, 'notes'),
    lines: lineCheck.data,
  });
  if (!parsed.success) return err(parsed.error.issues[0]?.message ?? 'Check the form.');
  const id = str(f, 'rfqId') || null;
  const res = await svc.save(id, str(f, 'companyId'), parsed.data);
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/${res.value}`]);
  if (!id) redirect(`/w/${str(f, 'company')}/parts/${res.value}`);
  return { status: 'ok', message: 'Draft saved.' };
}

export async function sendRfqAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const suppliers = f.getAll('suppliers').map(String);
  const values = { ...echo(f), suppliers: suppliers.join(',') };
  const local = str(f, 'deadline');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return err('Choose a deadline.', values);
  const res = await svc.send(
    str(f, 'rfqId'),
    suppliers,
    new Date(`${local}:00+08:00`).toISOString(),
  );
  if (!res.ok) return err(res.message, values);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/${str(f, 'rfqId')}`]);
  return { status: 'ok', message: 'Sent. Suppliers get an email.' };
}

export async function cancelRfqAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.cancel(str(f, 'rfqId'));
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/${str(f, 'rfqId')}`]);
  return { status: 'ok', message: 'Request cancelled.' };
}

export async function requestHoldAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.requestHold(str(f, 'quoteId'));
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/${str(f, 'rfqId')}`]);
  return {
    status: 'ok',
    message: 'Hold asked. The supplier confirms or declines; it ends after 72 hours.',
  };
}

export async function awardAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const choices: AwardChoice[] = [];
  for (const [k, v] of f.entries()) {
    if (!k.startsWith('pick:') || typeof v !== 'string' || v === '') continue;
    const line = k.slice(5);
    choices.push({
      rfqLineId: line,
      quoteLineId: v,
      confirmAlternative: f.get(`alt:${line}:${v}`) === 'on',
    });
  }
  const res = await svc.award(str(f, 'rfqId'), choices);
  if (!res.ok) return err(res.message, values);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/${str(f, 'rfqId')}`]);
  redirect(`/w/${str(f, 'company')}/parts/${str(f, 'rfqId')}?ordered=${res.value}`);
}

// ---------------------------------------------------------------- supplier
export async function submitQuoteAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const fee = centavos(str(f, 'deliveryFee'));
  if (fee === 'bad') return err('Enter the delivery fee in pesos (0 if free).', values);
  const lineIds = f.getAll('lineId').map(String);
  const lines = [];
  for (const [n, id] of lineIds.entries()) {
    const price = centavos(str(f, `price:${id}`));
    const qty = optNum(str(f, `qty:${id}`));
    const lead = optNum(str(f, `lead:${id}`));
    if (price === 'bad' || qty === 'bad' || lead === 'bad')
      return err(`Check line ${n + 1}: numbers only, zero or more.`, values);
    lines.push({
      rfqLineId: id,
      unitPriceCentavos: price,
      qtyAvailable: qty ?? 0,
      leadTimeDays: lead === null ? null : Math.round(lead),
      alternative: str(f, `alt:${id}`) || null,
      alternativeChangesSpecs: f.get(`specs:${id}`) === 'on',
      authorised: f.get(`auth:${id}`) === 'on',
      warrantyTerms: str(f, `warranty:${id}`) || null,
    });
  }
  const parsed = QuoteInputSchema.safeParse({
    validUntil: str(f, 'validUntil'),
    deliveryFeeCentavos: fee ?? 0,
    deliveryDate: str(f, 'deliveryDate'),
    notes: str(f, 'notes'),
    lines,
  });
  if (!parsed.success)
    return err('Set the delivery date and how long the prices are valid.', values);
  const res = await svc.submitQuote(str(f, 'inviteId'), parsed.data);
  if (!res.ok) return err(res.message, values);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/supplier/${str(f, 'inviteId')}`]);
  return { status: 'ok', message: 'Prices sent. You can change them until the deadline.', values };
}

export async function declineAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.decline(str(f, 'inviteId'), str(f, 'reason'));
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/supplier/${str(f, 'inviteId')}`]);
  return { status: 'ok', message: 'Declined. The buyer is told.' };
}

export async function respondHoldAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const confirm = str(f, 'answer') === 'confirm';
  const res = await svc.respondHold(str(f, 'quoteId'), confirm);
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/supplier/${str(f, 'inviteId')}`]);
  return { status: 'ok', message: confirm ? 'Stock held for the buyer.' : 'Hold declined.' };
}

// ---------------------------------------------------------------- purchase orders
export async function dispatchAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.dispatch(str(f, 'poId'), str(f, 'tracking'));
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/po/${str(f, 'poId')}`]);
  return { status: 'ok', message: 'Marked as dispatched. The buyer is told.' };
}

export async function deliveryAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const poId = str(f, 'poId');
  const photo = f.get('photo');
  if (!(photo instanceof File) || photo.size === 0)
    return err('Add a photo of the delivery.', values);
  const serials: Record<string, string[]> = {};
  for (const [k, v] of f.entries())
    if (k.startsWith('serials:') && typeof v === 'string')
      serials[k.slice(8)] = v
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  const up = await svc.uploadPodPhoto(poId, photo);
  if (!up.ok) return err(up.message, values);
  const res = await svc.confirmDelivery(poId, str(f, 'receivedBy'), up.value, serials);
  if (!res.ok) return err(res.message, values);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/po/${poId}`]);
  return { status: 'ok', message: 'Delivery confirmed. Serial numbers are saved to the project.' };
}

export async function markPaidAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getPartsService();
  if (!svc) return err(NO_SERVICE);
  const res = await svc.markPaid(str(f, 'poId'), str(f, 'note'));
  if (!res.ok) return err(res.message);
  paths(str(f, 'company'), [`/w/${str(f, 'company')}/parts/po/${str(f, 'poId')}`]);
  return { status: 'ok', message: 'Payment recorded.' };
}
