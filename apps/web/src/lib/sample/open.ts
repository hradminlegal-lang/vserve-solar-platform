'use server';

import { redirect } from 'next/navigation';
import { getAccountService } from '../auth';
import { getCompanyService } from '../companies';
import { isDemo } from '../demo';
import { PEOPLE, type Person } from '../tools';

/** Opens a sample account from the private link: no code, no password. */
export async function openSampleAction(form: FormData) {
  const key = String(form.get('key') ?? '');
  const person = PEOPLE.find((p) => p === form.get('person')) as Person | undefined;
  const page = `/sample/open/${encodeURIComponent(key)}`;
  const svc = getAccountService();
  if (!svc || !person) redirect('/sample');
  const res = await svc.openSample(key, person);
  // An ended link explains itself on the page; anything else is worth another try.
  if (!res.ok) redirect(res.reason === 'invalid_code' ? page : `${page}?error=1`);
  if (person !== 'company') redirect('/me');
  const mine = (await getCompanyService()?.myCompanies()) ?? [];
  const sample = mine.find((c) => isDemo(c.slug));
  redirect(sample ? `/w/${sample.slug}` : '/w');
}
