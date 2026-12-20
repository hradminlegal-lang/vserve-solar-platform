'use server';

import { BOM_BASES, BOM_CATEGORIES, BomRuleSchema } from '@vserve/calc';
import { revalidatePath } from 'next/cache';
import { getCompanyService } from '../companies';
import { ROOF_TYPES } from './content';
import { getStudioService } from './service';

export type RuleFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  values?: Record<string, string>;
};

/** Adds a company parts rule (owner and admin; the database checks the role too). */
export async function addBomRuleAction(_p: RuleFormState, form: FormData): Promise<RuleFormState> {
  const company = await getCompanyService()?.bySlug(String(form.get('slug') ?? ''));
  const svc = getStudioService();
  if (!company || !svc) return { status: 'error', message: 'Not available.' };
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') values[k] = v;
  const roof = String(form.get('roofType') ?? '');
  const parsed = BomRuleSchema.omit({ id: true }).safeParse({
    item: String(form.get('item') ?? '').trim(),
    category: form.get('category'),
    basis: form.get('basis'),
    qtyPer: Number(String(form.get('qtyPer') ?? '').trim() || NaN),
    roofType: (ROOF_TYPES as readonly string[]).includes(roof) ? roof : null,
    unit: String(form.get('unit') ?? '').trim(),
    roundUp: form.get('roundUp') === 'on',
  });
  if (
    !parsed.success ||
    !(BOM_CATEGORIES as readonly string[]).includes(parsed.data.category) ||
    !(BOM_BASES as readonly string[]).includes(parsed.data.basis)
  )
    return {
      status: 'error',
      values,
      message: 'Enter the item, a quantity above 0 and a unit (for example pc or m).',
    };
  const res = await svc.addBomRule(company.id, parsed.data);
  if (!res.ok) return { status: 'error', values, message: res.message };
  revalidatePath(`/w/${company.slug}/settings/parts`);
  return { status: 'done', message: `${parsed.data.item} added.` };
}

export async function deleteBomRuleAction(form: FormData): Promise<void> {
  const company = await getCompanyService()?.bySlug(String(form.get('slug') ?? ''));
  const svc = getStudioService();
  if (!company || !svc) return;
  await svc.deleteBomRule(company.id, String(form.get('id') ?? ''));
  revalidatePath(`/w/${company.slug}/settings/parts`);
}
