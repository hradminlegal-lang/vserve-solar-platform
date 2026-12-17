'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { getCompanyService } from '../companies';
import { getLandingService } from '../landing';
import { clientIp, hashIp, parsePublicLead } from '../landing/lead-form';
import { parseOrigins, readWidgetToken } from './origin';
import { getWidgetService } from './service';

export type WidgetFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  errors?: Record<string, string>;
  values?: { origins: string; enabled: boolean };
};
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function saveWidgetAction(
  _p: WidgetFormState,
  form: FormData,
): Promise<WidgetFormState> {
  const svc = getWidgetService();
  const company = await getCompanyService()?.bySlug(str(form, 'slug'));
  if (!svc || !company) return { status: 'error', message: 'Not available.' };
  const { origins, bad } = parseOrigins(str(form, 'origins'));
  const enabled = form.get('enabled') === 'on';
  const values = { origins: str(form, 'origins'), enabled };
  if (bad.length)
    return {
      status: 'error',
      values,
      errors: { origins: `Not a website address: ${bad.join(', ')}` },
    };
  if (origins.length > 10)
    return { status: 'error', values, errors: { origins: 'Up to 10 websites.' } };
  if (enabled && origins.length === 0)
    return {
      status: 'error',
      values,
      errors: { origins: 'Add the website where you will put the widget.' },
    };
  const res = await svc.save(company.id, { enabled, origins });
  if (!res.ok) return { status: 'error', values, message: res.message };
  revalidatePath(`/w/${company.slug}/settings/widget`);
  return {
    status: 'done',
    values: { origins: origins.join('\n'), enabled },
    message: enabled ? 'Saved. The widget is on.' : 'Saved. The widget is off.',
  };
}

export type WidgetLeadState = {
  status: 'idle' | 'error' | 'sent';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};

/** The form inside the widget. Works only with a token from an allowed website. */
export async function submitWidgetLeadAction(
  _p: WidgetLeadState,
  form: FormData,
): Promise<WidgetLeadState> {
  const slug = str(form, 'slug');
  const secret = process.env.LEAD_IP_SALT ?? 'local-development-only';
  const t = readWidgetToken(str(form, 'token'), slug, secret);
  const widget = t ? await getWidgetService()?.publicWidget(slug) : null;
  if (!t || !widget || !widget.origins.includes(t.origin)) {
    return { status: 'error', message: 'This form is not set up for this website.' };
  }
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') values[k] = v.trim();
  const { lead, errors, bot } = parsePublicLead((k) => values[k] ?? '', {
    utm_source: new URL(t.origin).hostname,
    utm_medium: 'widget',
  });
  if (bot) return { status: 'sent' };
  if (!lead) return { status: 'error', errors, values, message: 'Check the fields marked below.' };
  const res = await getLandingService()!.submit(
    slug,
    'website_embed',
    hashIp(clientIp(await headers()), secret),
    lead,
  );
  if (!res.ok) return { status: 'error', message: res.message, values };
  return { status: 'sent' };
}
