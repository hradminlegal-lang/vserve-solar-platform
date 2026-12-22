'use server';

import { revalidatePath } from 'next/cache';
import { getLeadService } from '../crm';
import type { OR } from '../market/orders';
import { getCompanyService } from '../companies';
import { SYSTEM_TYPE_LABEL } from '../quotes/types';
import type { FormState } from '../services/actions';
import { layoutPlan, versionDiagram } from '../studio/drawings';
import { getStudioService } from '../studio/service';
import { getDeliveryService } from './service';
import type { PackInput, PermitStatus } from './types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const num = (f: FormData, k: string) => (str(f, k) === '' ? NaN : Number(str(f, k)));
const echo = (f: FormData) =>
  Object.fromEntries(
    [...f.entries()]
      .filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))
      .map(([k, v]) => [k, String(v)]),
  );
const OFF: FormState = { status: 'error', message: 'Projects are not switched on yet.' };
const err = (message: string, f: FormData): FormState => ({
  status: 'error',
  message,
  values: echo(f),
});
function finish(r: OR, f: FormData, message: string): FormState {
  if (!r.ok) return err(r.message, f);
  const back = str(f, 'back');
  if (/^\/[a-z0-9/_-]{1,200}$/i.test(back)) revalidatePath(back);
  return { status: 'ok', message };
}

/** One checklist line: an optional photo, a note, and done or not. */
export async function checklistAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  if (!svc) return OFF;
  const photo = f.get('photo');
  if (photo instanceof File && photo.size > 0) {
    const p = await svc.detail(str(f, 'projectId'));
    if (!p) return err('This project was not found.', f);
    const up = await svc.addFile(p, { checklistId: str(f, 'id') }, photo);
    if (!up.ok) return err(up.message, f);
  }
  return finish(
    await svc.setItem(str(f, 'id'), f.get('done') === 'on', str(f, 'note')),
    f,
    'Saved.',
  );
}
export async function addItemAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  if (!svc) return OFF;
  const r = await svc.addItem(str(f, 'projectId'), str(f, 'label'), f.get('needsPhoto') === 'on');
  return finish(r, f, 'Item added.');
}
export async function addSerialsAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  if (!svc) return OFF;
  const list = str(f, 'serials').split(/[\n,;]+/);
  return finish(
    await svc.addSerials(str(f, 'projectId'), str(f, 'item'), list),
    f,
    'Serials added.',
  );
}
export async function removeSerialAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  return svc ? finish(await svc.removeSerial(str(f, 'id')), f, 'Removed.') : OFF;
}
export async function visibleAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  if (!svc) return OFF;
  return finish(await svc.setVisible(str(f, 'id'), str(f, 'visible') === 'yes'), f, 'Saved.');
}

/** Strings are typed one per line: "A1, 480, 13.9" (name, open-circuit V, short-circuit A). */
export async function commissionAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  if (!svc) return OFF;
  const strings = str(f, 'strings')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(',').map((x) => x.trim()));
  if (
    !strings.length ||
    strings.some((s) => s.length !== 3 || !s[0] || !(+s[1]! > 0 && +s[2]! > 0))
  )
    return err('Write each string on its own line: name, volts, amps. Example: A1, 480, 13.9', f);
  const r = await svc.commission(
    str(f, 'projectId'),
    {
      tested_on: str(f, 'testedOn'),
      strings: strings.map((s) => ({ label: s[0]!, voc_v: Number(s[1]), isc_a: Number(s[2]) })),
      insulation_mohm: num(f, 'insulation') || 0,
      earth_ohm: num(f, 'earth') || 0,
      ac_voltage_v: num(f, 'acVoltage') || 0,
      ac_power_kw: num(f, 'acPower') || null,
      polarity_ok: f.get('polarity') === 'on',
      grid_loss: str(f, 'gridLoss') === 'not_applicable' ? 'not_applicable' : 'passed',
      notes: str(f, 'notes') || null,
    },
    str(f, 'licenceId'),
  );
  return finish(r, f, 'Tests recorded.');
}

export async function permitAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  if (!svc) return OFF;
  const doc = f.get('document');
  if (doc instanceof File && doc.size > 0) {
    const p = await svc.detail(str(f, 'projectId'));
    if (!p) return err('This project was not found.', f);
    const up = await svc.addFile(p, { permitId: str(f, 'id') }, doc);
    if (!up.ok) return err(up.message, f);
  }
  const owner = str(f, 'owner');
  const remind = str(f, 'remindOn');
  const r = await svc.setPermit(str(f, 'id'), {
    status: str(f, 'status') as PermitStatus,
    owner: owner === 'company' || owner === 'customer' ? owner : null,
    reference: str(f, 'reference').slice(0, 120),
    note: str(f, 'note').slice(0, 500),
    remindOn: /^\d{4}-\d{2}-\d{2}$/.test(remind) ? remind : null,
  });
  return finish(r, f, 'Saved.');
}

/** Builds the pack from the as-built design and the accepted proposal, then freezes it. */
export async function handoverAction(_: FormState, f: FormData): Promise<FormState> {
  const svc = getDeliveryService();
  const p = await svc?.detail(str(f, 'projectId'));
  if (!svc || !p || p.side !== 'company' || !p.leadId) return OFF;
  const studio = getStudioService();
  const vn = num(f, 'designVersion');
  const [accepted, version, equipment, licences, lead] = await Promise.all([
    svc.accepted(p),
    p.designId && Number.isInteger(vn) ? (studio?.version(p.designId, vn) ?? null) : null,
    studio?.equipment(p.companyId) ?? null,
    getCompanyService()?.licences(p.companyId) ?? [],
    getLeadService()?.lead(p.leadId) ?? null,
  ]);
  if (!lead) return err('This project was not found.', f);
  const panel = equipment?.panels.find((x) => x.id === version?.content.panelModelId);
  const q = accepted?.fields;
  const years = (n: number | null | undefined) => (n ? `${n} years` : null);
  const signer = version?.signedOff;
  const pack: PackInput = {
    companyName: p.companyName,
    issuedOn: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()),
    systemLabel: SYSTEM_TYPE_LABEL[p.systemType],
    kwp: p.kwp,
    designVersion: version?.version ?? null,
    signedBy: signer
      ? `${licences.find((l) => l.licenceNo === signer.prcNo)?.fullName ?? 'Licensed engineer'}, PRC No. ${signer.prcNo}`
      : null,
    layoutSvg: version
      ? layoutPlan(
          version.content,
          panel ? { widthM: panel.widthM, heightM: panel.heightM, watts: panel.watts } : null,
        )
      : null,
    sldSvg: version ? versionDiagram(version, panel ?? null) : null,
    strings:
      version?.strings.map(
        (s) =>
          `Inverter ${s.inverter + 1}, MPPT ${s.mppt + 1}: ${s.parallel} × ${s.panelsInSeries} panels`,
      ) ?? [],
    equipment: accepted?.equipment.map((e) => ({ kind: e.kind, name: e.name })) ?? [],
    warranties: [
      { label: 'Panels, product', value: years(q?.panelWarrantyYears) },
      { label: 'Panels, performance', value: q?.panelPerformanceWarranty || null },
      { label: 'Inverter', value: years(q?.inverterWarrantyYears) },
      { label: 'Workmanship', value: years(q?.workmanshipWarrantyYears) },
    ].map((w) => ({ label: w.label, value: w.value ?? 'Not stated in the quote' })),
    monitoring: str(f, 'monitoring').slice(0, 2000),
    maintenance: str(f, 'maintenance').slice(0, 2000),
    serviceContact: str(f, 'serviceContact').slice(0, 200),
  };
  const r = await svc.handover(p.id, version?.version ?? null, pack);
  return finish(r, f, 'Handed over. The customer can open the pack.');
}
