'use server';

import { revalidatePath } from 'next/cache';
import { getCompanyService } from '../companies';
import { parseFieldMap } from './field-map';
import { getAdsService } from './service';

export type AdsFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  key?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

async function ctx(form: FormData) {
  const company = await getCompanyService()?.bySlug(str(form, 'slug'));
  const svc = getAdsService();
  return company && svc ? { company, svc } : null;
}

export async function createGoogleKeyAction(
  _p: AdsFormState,
  form: FormData,
): Promise<AdsFormState> {
  const c = await ctx(form);
  if (!c) return { status: 'error', message: 'Not available.' };
  const res = await c.svc.createGoogleKey(c.company.id);
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${c.company.slug}/settings/ads`);
  return { status: 'done', key: res.value, message: 'Copy the key now. It is shown only once.' };
}

export async function connectMetaAction(_p: AdsFormState, form: FormData): Promise<AdsFormState> {
  const c = await ctx(form);
  if (!c) return { status: 'error', message: 'Not available.' };
  const pageId = str(form, 'pageId');
  const token = str(form, 'token');
  const values = { pageId };
  if (!/^[0-9]{5,30}$/.test(pageId))
    return {
      status: 'error',
      values,
      errors: { pageId: 'The Page ID is the number in your Page’s About section.' },
    };
  if (token && (token.length < 20 || /\s/.test(token)))
    return {
      status: 'error',
      values,
      errors: { token: 'That does not look like a Page access token.' },
    };
  const res = await c.svc.connectMeta(c.company.id, pageId, token || null);
  if (!res.ok) return { status: 'error', values, message: res.message };
  revalidatePath(`/w/${c.company.slug}/settings/ads`);
  return { status: 'done', values, message: 'Facebook Page saved.' };
}

export async function saveFieldMapAction(_p: AdsFormState, form: FormData): Promise<AdsFormState> {
  const c = await ctx(form);
  if (!c) return { status: 'error', message: 'Not available.' };
  const provider = str(form, 'provider') === 'meta' ? 'meta' : 'google';
  const text = String(form.get('map') ?? '');
  const { map, bad } = parseFieldMap(text);
  if (bad.length)
    return {
      status: 'error',
      values: { map: text },
      errors: { map: `Check these lines: ${bad.join('; ')}` },
    };
  const res = await c.svc.saveFieldMap(c.company.id, provider, map);
  if (!res.ok) return { status: 'error', values: { map: text }, message: res.message };
  revalidatePath(`/w/${c.company.slug}/settings/ads`);
  return { status: 'done', values: { map: text }, message: 'Field mapping saved.' };
}
