'use server';

import { revalidatePath } from 'next/cache';
import { CHANNELS, type Channel } from './campaign-types';
import { getCampaignService } from './index';

export type CampaignFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export async function createCampaignAction(
  _p: CampaignFormState,
  form: FormData,
): Promise<CampaignFormState> {
  const svc = getCampaignService();
  if (!svc) return { status: 'error', message: 'Not available.' };
  const values = {
    name: str(form, 'name'),
    channel: str(form, 'channel'),
    utm: str(form, 'utm').toLowerCase(),
    startsOn: str(form, 'startsOn'),
    endsOn: str(form, 'endsOn'),
  };
  const errors: Record<string, string> = {};
  if (values.name.length < 2 || values.name.length > 120) errors.name = 'Give the campaign a name.';
  if (!CHANNELS.includes(values.channel as Channel)) errors.channel = 'Choose where it runs.';
  if (values.utm && !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(values.utm))
    errors.utm = 'Use lowercase letters, numbers, dots, dashes or underscores.';
  if (values.startsOn && !isDate(values.startsOn)) errors.startsOn = 'Choose a date.';
  if (values.endsOn && !isDate(values.endsOn)) errors.endsOn = 'Choose a date.';
  if (!errors.endsOn && values.startsOn && values.endsOn && values.endsOn < values.startsOn)
    errors.endsOn = 'The end is before the start.';
  if (Object.keys(errors).length) return { status: 'error', errors, values };
  const res = await svc.create(str(form, 'companyId'), {
    name: values.name,
    channel: values.channel as Channel,
    utmCampaign: values.utm || null,
    startsOn: values.startsOn || null,
    endsOn: values.endsOn || null,
  });
  if (!res.ok) return { status: 'error', message: res.message, values };
  revalidatePath(`/w/${str(form, 'slug')}/campaigns`);
  return { status: 'done', message: 'Campaign added.' };
}

export async function setSpendAction(
  _p: CampaignFormState,
  form: FormData,
): Promise<CampaignFormState> {
  const svc = getCampaignService();
  if (!svc) return { status: 'error', message: 'Not available.' };
  const month = str(form, 'month');
  const amount = str(form, 'amount').replace(/[,₱\s]/g, '');
  const errors: Record<string, string> = {};
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) errors.month = 'Choose a month.';
  const pesos = Number(amount);
  if (amount === '' || !Number.isFinite(pesos) || pesos < 0 || pesos > 100_000_000)
    errors.amount = 'Enter the amount spent in pesos (0 removes the month).';
  if (Object.keys(errors).length) return { status: 'error', errors, values: { month, amount } };
  const res = await svc.setSpend(
    str(form, 'companyId'),
    str(form, 'campaignId'),
    month,
    Math.round(pesos * 100),
  );
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${str(form, 'slug')}/campaigns`);
  revalidatePath(`/w/${str(form, 'slug')}/reports`);
  return { status: 'done', message: 'Spend saved.' };
}
