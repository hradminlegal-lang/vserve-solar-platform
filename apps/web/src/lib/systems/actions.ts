'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { OR } from '../market/orders';
import type { FormState } from '../services/actions';
import { getSystemService } from './service';
import {
  ASSET_KIND,
  type AssetKind,
  CATEGORY,
  type Category,
  DOC_KIND,
  type DocKind,
} from './types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const err = (message: string, f: FormData): FormState => ({
  status: 'error',
  message,
  values: Object.fromEntries(
    [...f.entries()]
      .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
      .map(([k, v]) => [k, String(v)]),
  ),
});
const OFF: FormState = { status: 'error', message: 'System records are not switched on yet.' };
function finish(r: OR, f: FormData, message: string): FormState {
  if (!r.ok) return err(r.message, f);
  const back = str(f, 'back');
  if (/^\/[a-z0-9/_-]{1,200}$/i.test(back)) revalidatePath(back);
  return { status: 'ok', message };
}
const files = (f: FormData, k: string) =>
  f.getAll(k).filter((x): x is File => x instanceof File && x.size > 0);

export async function confirmAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  return svc ? finish(await svc.confirm(str(f, 'id')), f, 'Confirmed. Thank you.') : OFF;
}
export async function newSystemAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const r = await svc.create({
    name: str(f, 'name'),
    address: str(f, 'address'),
    city: str(f, 'city'),
    system_type: str(f, 'systemType'),
    kwp: str(f, 'kwp'),
    started_on: str(f, 'startedOn'),
    installer: str(f, 'installer'),
    contact: str(f, 'contact'),
    workmanship_years: str(f, 'workmanship'),
  });
  if (!r.ok) return err(r.message, f);
  redirect(`/me/system/${r.value}`);
}
export async function assetsAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const kind = str(f, 'kind');
  if (!(kind in ASSET_KIND)) return err('Choose the type.', f);
  const r = await svc.addAssets(str(f, 'id'), {
    kind: kind as AssetKind,
    item: str(f, 'item'),
    serials: str(f, 'serials')
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    supplier: str(f, 'supplier'),
    purchased: str(f, 'purchased') || null,
    years: str(f, 'years') ? Number(str(f, 'years')) : null,
  });
  return finish(r, f, 'Equipment added.');
}
export async function removeAssetAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  return svc ? finish(await svc.removeAsset(str(f, 'assetId')), f, 'Removed.') : OFF;
}
export async function productionAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const month = str(f, 'month');
  const kwh = str(f, 'kwh') ? Number(str(f, 'kwh')) : NaN;
  if (!/^\d{4}-\d{2}$/.test(month)) return err('Choose the month.', f);
  if (!Number.isFinite(kwh)) return err('Enter the kWh for the month.', f);
  return finish(await svc.logProduction(str(f, 'id'), `${month}-01`, kwh), f, 'Month saved.');
}
export async function documentAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const kind = str(f, 'kind');
  const ticket = str(f, 'ticketId') || null;
  const [file] = files(f, 'file');
  if (!file) return err('Choose a file.', f);
  if (!ticket && !(kind in DOC_KIND)) return err('Choose what it is.', f);
  const r = await svc.addDocument(str(f, 'id'), ticket, kind as DocKind, file);
  return finish(r, f, ticket ? 'Photo added.' : 'Document added.');
}
export async function shareAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const r = await svc.share(str(f, 'id'), str(f, 'company'), Number(str(f, 'days')));
  return finish(r, f, 'Shared.');
}
export async function unshareAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  return finish(await svc.unshare(str(f, 'id'), str(f, 'companyId')), f, 'Access removed.');
}
export async function stopTechnicianAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  return svc ? finish(await svc.stopTechnician(str(f, 'id')), f, 'Access removed.') : OFF;
}
export async function openTicketAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const category = str(f, 'category');
  if (!(category in CATEGORY)) return err('Choose what is wrong.', f);
  const r = await svc.openTicket(
    str(f, 'id'),
    category as Category,
    str(f, 'description'),
    str(f, 'errorCode'),
  );
  if (!r.ok) return err(r.message, f);
  // The request is already saved; a photo that fails can be added again on its page.
  let failed = false;
  for (const p of files(f, 'file')) {
    if (!(await svc.addDocument(str(f, 'id'), r.value, 'photo', p)).ok) failed = true;
  }
  redirect(`/service-requests/${r.value}${failed ? '?photo=failed' : ''}`);
}
export async function sendInstallerAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  if (f.get('agree') !== 'on')
    return err('Tick the box to share your record with the installer.', f);
  return finish(await svc.sendToInstaller(str(f, 'id')), f, 'Sent.');
}
export async function takeBackAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  return svc ? finish(await svc.takeBack(str(f, 'id')), f, 'The request is back with you.') : OFF;
}
export async function closeAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  return svc ? finish(await svc.close(str(f, 'id')), f, 'Closed.') : OFF;
}
export async function answerAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const accept = str(f, 'accept') === 'yes';
  const id = str(f, 'id');
  const r = await svc.answer(id, accept, str(f, 'note'));
  // After "no" the company cannot open the request any more.
  if (r.ok && !accept) redirect(str(f, 'desk').startsWith('/w/') ? str(f, 'desk') : '/me');
  return finish(r, f, 'Sent to the customer.');
}
/** Parts are typed one per line: "old serial, new item, new serial". The old serial may be empty. */
export async function workAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const parts = str(f, 'parts')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(',').map((x) => x.trim()));
  if (parts.some((p) => p.length !== 3))
    return err('Write each part on its own line: old serial, new item, new serial.', f);
  if (!['yes', 'no'].includes(str(f, 'fixed'))) return err('Choose if it is fixed.', f);
  const r = await svc.recordWork(
    str(f, 'id'),
    str(f, 'findings'),
    str(f, 'fixed') === 'yes',
    parts.map(([old, item, serial]) => ({ old: old!, item: item!, serial: serial! })),
  );
  return finish(r, f, 'Saved. The customer was told.');
}
export async function approveAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const fixed = str(f, 'fixed') === 'yes';
  const r = await svc.approve(str(f, 'id'), fixed, str(f, 'note'));
  return finish(r, f, fixed ? 'Thank you. Your record is updated.' : 'Sent back.');
}
export async function flagAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getSystemService();
  if (!svc) return OFF;
  const r = await svc.decideFlag(str(f, 'id'), str(f, 'confirm') === 'yes', str(f, 'note'));
  return finish(r, f, 'Saved.');
}
