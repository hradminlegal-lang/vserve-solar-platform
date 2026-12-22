'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { type Category, isDesignCategory, parseSpecs } from '../catalog/specs';
import { getCompanyService } from '../companies';
import type { FormState } from '../services/actions';
import { getMarketService } from './service';
import { ListingInputSchema } from './types';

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
/** "₱12,345.50" → 1234550 centavos; null when blank; NaN when not a number. */
const centavos = (v: string): number | null => {
  if (!v) return null;
  const n = Number(v.replace(/[,₱\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};
const NO_SERVICE = 'The marketplace is not switched on yet.';

/** "10: 9,500" per line → quantity prices. */
function parseTiers(text: string): { minQty: number; priceCentavos: number }[] | null {
  const out = [];
  for (const line of text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)) {
    const m = /^(\d+)\s*(?:\+|or more)?\s*[:=]\s*₱?\s*([\d,]+(?:\.\d{1,2})?)$/i.exec(line);
    if (!m) return null;
    out.push({
      minQty: Number(m[1]),
      priceCentavos: Math.round(Number(m[2]!.replace(/,/g, '')) * 100),
    });
  }
  return out;
}

export async function saveListingAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const company = await getCompanyService()?.bySlug(str(f, 'slug'));
  if (!company) return err('Company not found.', values);
  const price = centavos(str(f, 'price'));
  const tiers = parseTiers(str(f, 'tiers'));
  const fee = centavos(str(f, 'deliveryFee')) ?? 0;
  if (price === null || Number.isNaN(price)) return err('Enter the price in pesos.', values);
  if (Number.isNaN(fee))
    return err('Enter the delivery fee in pesos (0 for free delivery).', values);
  if (!tiers) return err('Write each quantity price on its own line, like “10: 9,500”.', values);
  const warranty = str(f, 'warranty');
  const parsed = ListingInputSchema.safeParse({
    productId: str(f, 'productId'),
    priceCentavos: price,
    tiers,
    stock: Number(str(f, 'stock') || 0),
    leadTimeDays: Number(str(f, 'leadTime')),
    warrantyYears: warranty === '' ? null : Number(warranty),
    shipsFrom: str(f, 'shipsFrom'),
    returnsPolicy: str(f, 'returnsPolicy'),
    active: f.get('active') === 'on',
    deliveryFeeCentavos: fee,
    pickupOk: f.get('pickup') === 'on',
  });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    const field = String(i?.path[0] ?? '');
    const text: Record<string, string> = {
      deliveryFeeCentavos: 'The delivery fee is ₱0 to ₱100,000.',
      stock: 'Stock is a whole number, 0 or more.',
      leadTimeDays: 'Lead time is 0 to 180 days.',
      warrantyYears: 'Warranty is 0 to 40 years.',
    };
    return err(text[field] ?? i?.message ?? 'Check the form.', values);
  }
  const id = str(f, 'id');
  const r = await svc.saveListing(company.id, /^[0-9a-f-]{36}$/i.test(id) ? id : null, parsed.data);
  if (!r.ok) return err(r.message, values);
  revalidatePath(`/w/${company.slug}/store`);
  revalidatePath('/shop');
  redirect(`/w/${company.slug}/store?saved=1`);
}

const SHOP_ONLY: Category[] = ['mounting', 'cable', 'protection', 'kit', 'accessory'];

export async function addShopProductAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err(NO_SERVICE);
  const values = echo(f);
  const company = await getCompanyService()?.bySlug(str(f, 'slug'));
  if (!company) return err('Company not found.', values);
  const category = str(f, 'category') as Category;
  if (!SHOP_ONLY.includes(category) || isDesignCategory(category))
    return err('Choose a category.', values);
  const brand = str(f, 'brand');
  const model = str(f, 'model');
  const url = str(f, 'datasheetUrl');
  if (brand.length < 1 || model.length < 1) return err('Enter the brand and model.', values);
  if (url && !/^https:\/\/\S+$/.test(url))
    return err('Use an https:// link for the datasheet.', values);
  const num = (k: string) => (str(f, k) === '' ? undefined : Number(str(f, k)));
  const txt = (k: string) => str(f, k) || undefined;
  const specs: Record<string, unknown> =
    category === 'mounting'
      ? { roof_type: txt('roofType'), material: txt('material'), length_m: num('lengthM') }
      : category === 'cable'
        ? { type: txt('cableType'), size_mm2: num('sizeMm2'), length_m: num('lengthM') }
        : category === 'protection'
          ? { type: txt('protectionType'), rating_a: num('ratingA'), voltage_v: num('voltageV') }
          : category === 'kit'
            ? { kwp: num('kwp'), contents: txt('contents') }
            : { description: txt('description') };
  const parsed = parseSpecs(category, specs);
  if (!parsed.success) return err('Fill in the product details for this category.', values);
  const r = await svc.addProduct(company.id, {
    category,
    brand: brand.slice(0, 80),
    model: model.slice(0, 120),
    specs: parsed.data as Record<string, unknown>,
    datasheetUrl: url || null,
  });
  if (!r.ok) return err(r.message, values);
  revalidatePath(`/w/${company.slug}/store`);
  return { status: 'ok', message: `${brand} ${model} added. You can list it now.` };
}

export async function setVserveCompanyAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getMarketService();
  if (!svc) return err(NO_SERVICE);
  const r = await svc.setVserveCompany(str(f, 'slug'));
  if (!r.ok) return err(r.message, echo(f));
  revalidatePath('/admin/marketplace');
  revalidatePath('/shop');
  return {
    status: 'ok',
    message: r.value ? 'Saved. Its listings now show “Sold by VServe”.' : 'Cleared.',
  };
}
