'use server';

import { cookies, headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getCompanyService } from '../companies';
import type { Company } from '../companies/types';
import { getLeadService } from '../crm';
import { loadCalcSettings } from '../settings';
import { layoutPlan } from '../studio/drawings';
import { getStudioService, type VersionDetail } from '../studio/service';
import { linesFromVersion, priceOption, refreshCosts } from './pricing';
import { getProposalPublic, getQuoteService, type QuoteDraft } from './service';
import { pinCookie } from './pin-cookie';
import { buildSnapshot } from './snapshot';
import {
  AssumptionsSchema,
  MilestoneSchema,
  type PriceItem,
  type Quote,
  QuoteFieldsSchema,
  QuoteLineSchema,
  SYSTEM_TYPES,
} from './types';

const UUID = /^[0-9a-f-]{36}$/i;
type AR<T = void> = { ok: true; value: T } | { ok: false; message: string };
const todayManila = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const addDays = (iso: string, d: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

async function company(slug: string): Promise<Company | null> {
  return (await getCompanyService()?.bySlug(slug)) ?? null;
}

/** A signed design version turned into quote lines, with costs from the price list. */
async function optionFromVersion(companyId: string, designId: string, version: number) {
  const studio = getStudioService()!;
  const svc = getQuoteService()!;
  const v = await studio.version(designId, version);
  if (!v || !v.signedOff) return null;
  const [eq, prices] = await Promise.all([studio.equipment(companyId), svc.prices(companyId)]);
  const panel = eq.panels.find((p) => p.id === v.content.panelModelId);
  const panelCount = v.bom.find((l) => l.key === 'panel')?.qty ?? v.content.panels.length;
  return {
    v,
    panelCount,
    kwp: panel ? (panelCount * panel.watts) / 1000 : 0,
    systemType: v.battery ? ('hybrid' as const) : ('grid_tied' as const),
    lines: linesFromVersion(v, prices),
  };
}

export async function createQuoteAction(form: FormData): Promise<void> {
  const slug = String(form.get('slug') ?? '');
  const leadId = String(form.get('leadId') ?? '');
  const [designId, version] = String(form.get('version') ?? '').split('|');
  const c = await company(slug);
  const svc = getQuoteService();
  if (!c || !svc || !UUID.test(leadId) || !designId || !UUID.test(designId)) return;
  const opt = await optionFromVersion(c.id, designId, Number(version));
  if (!opt) return;
  const settings = await svc.settings(c.id);
  const calc = await loadCalcSettings();
  const margin = c.defaultMarginPct ?? 0;
  const priced = priceOption(opt.lines, margin, c.vatRegistered, opt.kwp, 0, calc.config);
  const res = await svc.create(c.id, leadId, c.vatRegistered, {
    validUntil: addDays(todayManila(), settings.validityDays),
    marginPct: margin,
    milestones: settings.milestones,
    fields: QuoteFieldsSchema.parse(settings.fieldDefaults ?? {}),
    assumptions: AssumptionsSchema.parse({}),
    notes: '',
    options: [
      {
        position: 1,
        name: opt.systemType === 'hybrid' ? 'Hybrid' : 'Grid-tied',
        designId,
        designVersion: Number(version),
        systemType: opt.systemType,
        lines: priced.lines,
        discountCentavos: 0,
        discountReason: null,
        ...priced.totals,
      },
    ],
  });
  if (res.ok) redirect(`/w/${slug}/quotes/${res.value}`);
}

/** Lines for another option from a signed design version (the page adds them, then saves). */
export async function optionLinesAction(
  slug: string,
  designId: string,
  version: number,
): Promise<
  AR<{ lines: z.infer<typeof QuoteLineSchema>[]; kwp: number; systemType: 'grid_tied' | 'hybrid' }>
> {
  const c = await company(slug);
  if (!c || !UUID.test(designId)) return { ok: false, message: 'Not available.' };
  const o = await optionFromVersion(c.id, designId, version);
  if (!o) return { ok: false, message: 'Choose a signed-off design version.' };
  return { ok: true, value: { lines: o.lines, kwp: o.kwp, systemType: o.systemType } };
}

const DraftSchema = z.object({
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marginPct: z.number().min(0).max(95),
  milestones: z.array(MilestoneSchema).min(1).max(8),
  fields: QuoteFieldsSchema,
  assumptions: AssumptionsSchema,
  notes: z.string().max(4000),
  options: z
    .array(
      z.object({
        position: z.number().int().min(1).max(3),
        name: z.string().trim().min(1).max(60),
        designId: z.string().uuid().nullable(),
        designVersion: z.number().int().positive().nullable(),
        systemType: z.enum(SYSTEM_TYPES),
        lines: z.array(QuoteLineSchema).max(300),
        discountCentavos: z.number().int().min(0),
        discountReason: z.string().max(200).nullable(),
      }),
    )
    .min(1)
    .max(3),
});
export type DraftInput = z.infer<typeof DraftSchema>;

/**
 * Saves a draft. Prices, VAT and totals are worked out here from the costs and margin; the costs
 * typed in are kept in the company price list for the next quote.
 */
export async function saveQuoteAction(
  slug: string,
  quoteId: string,
  raw: unknown,
): Promise<AR<Quote>> {
  const svc = getQuoteService();
  const c = await company(slug);
  const parsed = DraftSchema.safeParse(raw);
  if (!svc || !c || !UUID.test(quoteId)) return { ok: false, message: 'Not available.' };
  if (!parsed.success) return { ok: false, message: 'Check the quote: some values are not valid.' };
  const d = parsed.data;
  if (Math.abs(d.milestones.reduce((a, m) => a + m.pct, 0) - 100) > 0.001)
    return { ok: false, message: 'Payment milestones must add up to 100%.' };
  if (new Set(d.options.map((o) => o.position)).size !== d.options.length)
    return { ok: false, message: 'Each option needs its own number.' };
  const q = await svc.get(quoteId);
  if (!q || q.companyId !== c.id) return { ok: false, message: 'That quote no longer exists.' };
  const calc = await loadCalcSettings();
  const signed = await svc.signedVersions(q.leadId);
  const options: QuoteDraft['options'] = [];
  for (const o of d.options) {
    if (o.discountCentavos > 0 && (o.discountReason ?? '').trim().length < 3)
      return { ok: false, message: `${o.name}: give a reason for the discount.` };
    const sv = signed.find((s) => s.designId === o.designId && s.version === o.designVersion);
    const kwp = sv?.kwp ?? q.options.find((x) => x.position === o.position)?.kwp ?? 0;
    const priced = priceOption(o.lines, d.marginPct, q.vat, kwp, o.discountCentavos, calc.config);
    options.push({
      ...o,
      discountReason: o.discountReason?.trim() || null,
      lines: priced.lines,
      ...priced.totals,
    });
  }
  const res = await svc.save(quoteId, { ...d, options });
  if (!res.ok) return res;
  const priceItems: PriceItem[] = [];
  for (const o of d.options)
    for (const l of o.lines)
      if (l.unitCostCentavos !== null)
        priceItems.push({
          matchKey: l.matchKey,
          item: l.item,
          unit: l.unit,
          unitCostCentavos: l.unitCostCentavos,
        });
  await svc.savePrices(c.id, priceItems);
  revalidatePath(`/w/${slug}/quotes/${quoteId}`);
  const fresh = await svc.get(quoteId);
  return fresh
    ? { ok: true, value: fresh }
    : { ok: false, message: 'That quote no longer exists.' };
}

/** Sends the saved draft: builds the customer's copy (no costs, no margin) and returns the link. */
export async function sendQuoteAction(
  slug: string,
  quoteId: string,
  pin: string,
): Promise<AR<{ url: string }>> {
  const svc = getQuoteService();
  const studio = getStudioService();
  const c = await company(slug);
  if (!svc || !studio || !c || !UUID.test(quoteId)) return { ok: false, message: 'Not available.' };
  const q = await svc.get(quoteId);
  if (!q || q.companyId !== c.id) return { ok: false, message: 'That quote no longer exists.' };
  if (q.options.some((o) => o.missingCosts > 0))
    return { ok: false, message: 'Some lines have no cost yet. Enter every cost first.' };
  const [lead, eq, licences, calc] = await Promise.all([
    getLeadService()!.lead(q.leadId),
    studio.equipment(c.id),
    getCompanyService()!.licences(c.id),
    loadCalcSettings(),
  ]);
  const versions = new Map<string, VersionDetail>();
  for (const o of q.options)
    if (o.designId && o.designVersion) {
      const v = await studio.version(o.designId, o.designVersion);
      if (v) versions.set(`${o.designId}:${o.designVersion}`, v);
    }
  const signedBy = [...versions.values()].find((v) => v.signedOff)?.signedOff ?? null;
  const engineer = signedBy ? licences.find((l) => l.licenceNo === signedBy.prcNo) : null;
  const equipment = new Map<
    string,
    { kind: string; name: string; detail: string; datasheetUrl: string | null }
  >();
  for (const v of versions.values()) {
    const panel = eq.panels.find((p) => p.id === v.content.panelModelId);
    if (panel)
      equipment.set(panel.id, {
        kind: 'Panels',
        name: `${panel.brand} ${panel.model}`,
        detail: `${panel.watts} W`,
        datasheetUrl: panel.datasheetUrl ?? null,
      });
    for (const i of v.inverters)
      equipment.set(i.product_id, {
        kind: 'Inverter',
        name: `${i.brand} ${i.model}`,
        detail: `${i.specs.ac_kw} kW ${i.specs.type === 'hybrid' ? 'hybrid' : 'grid-tied'}`,
        datasheetUrl: eq.inverters.find((x) => x.id === i.product_id)?.datasheetUrl ?? null,
      });
    if (v.battery)
      equipment.set(v.battery.product_id, {
        kind: 'Battery',
        name: `${v.battery.brand} ${v.battery.model}`,
        detail: `${v.battery.specs.usable_kwh} kWh usable`,
        datasheetUrl:
          eq.batteries.find((x) => x.id === v.battery!.product_id)?.datasheetUrl ?? null,
      });
  }
  const snapshot = buildSnapshot({
    quote: q,
    options: q.options.map((o) => {
      const v =
        o.designId && o.designVersion
          ? versions.get(`${o.designId}:${o.designVersion}`)
          : undefined;
      const panel = v ? eq.panels.find((p) => p.id === v.content.panelModelId) : undefined;
      return {
        position: o.position,
        name: o.name,
        systemType: o.systemType,
        kwp: o.kwp,
        panelCount: o.lines.find((l) => l.key === 'panel')?.qty ?? 0,
        totalCentavos: o.totalCentavos,
        batteryCentavos: o.batteryCentavos,
        lines: o.lines.map((l) => ({ item: l.item, qty: l.qty, unit: l.unit })),
        layoutSvg: v
          ? layoutPlan(
              v.content,
              panel ? { widthM: panel.widthM, heightM: panel.heightM, watts: panel.watts } : null,
            )
          : null,
        energy: v?.energy ?? null,
      };
    }),
    company: {
      name: c.tradeName ?? c.legalName,
      slug: c.slug,
      level: c.verificationLevel,
      engineer: engineer && signedBy ? { name: engineer.fullName, prcNo: signedBy.prcNo } : null,
    },
    customer: {
      name: lead?.fullName ?? 'Customer',
      place: lead
        ? [lead.barangay, lead.city, lead.province].filter(Boolean).join(', ') || null
        : null,
    },
    equipment: [...equipment.values()],
    settings: calc,
    issuedOn: todayManila(),
  });
  const p = pin.trim();
  const res = await svc.send(quoteId, snapshot, p === '' ? null : p);
  if (!res.ok) return res;
  revalidatePath(`/w/${slug}/quotes/${quoteId}`);
  revalidatePath(`/w/${slug}/leads/${q.leadId}`);
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return { ok: true, value: { url: `${proto}://${host}/p/${res.value}` } };
}

/** A new draft version of a sent quote, with costs re-checked against the price list. */
export async function reviseQuoteAction(slug: string, quoteId: string): Promise<AR> {
  const svc = getQuoteService();
  const c = await company(slug);
  if (!svc || !c || !UUID.test(quoteId)) return { ok: false, message: 'Not available.' };
  const res = await svc.revise(quoteId);
  if (!res.ok) return res;
  const q = await svc.get(res.value);
  if (q) {
    const prices = await svc.prices(c.id);
    const calc = await loadCalcSettings();
    const options = q.options.map(({ id: _id, ...o }) => {
      void _id;
      const priced = priceOption(
        refreshCosts(o.lines, prices),
        q.marginPct,
        q.vat,
        o.kwp,
        o.discountCentavos,
        calc.config,
      );
      return { ...o, lines: priced.lines, ...priced.totals };
    });
    await svc.save(q.id, { ...q, options });
  }
  redirect(`/w/${slug}/quotes/${res.value}`);
}

export async function attachContractAction(form: FormData): Promise<void> {
  const slug = String(form.get('slug') ?? '');
  const quoteId = String(form.get('quoteId') ?? '');
  const contractId = String(form.get('contractId') ?? '');
  const fileId = String(form.get('fileId') ?? '');
  if (!UUID.test(contractId) || !UUID.test(fileId)) return;
  await getQuoteService()?.attachSignedContract(contractId, fileId);
  revalidatePath(`/w/${slug}/quotes/${quoteId}`);
}

export type SettingsFormState = { status: 'idle' | 'error' | 'done'; message?: string };

export async function saveQuoteSettingsAction(
  _p: SettingsFormState,
  form: FormData,
): Promise<SettingsFormState> {
  const c = await company(String(form.get('slug') ?? ''));
  const svc = getQuoteService();
  if (!c || !svc) return { status: 'error', message: 'Not available.' };
  const labels = form.getAll('mLabel').map(String);
  const pcts = form.getAll('mPct').map((x) => Number(String(x).trim() || NaN));
  const milestones = labels
    .map((label, i) => ({ label: label.trim(), pct: pcts[i]! }))
    .filter((m) => m.label !== '' || Number.isFinite(m.pct));
  if (
    !milestones.length ||
    milestones.some((m) => !m.label || !(m.pct > 0 && m.pct <= 100)) ||
    Math.abs(milestones.reduce((a, m) => a + m.pct, 0) - 100) > 0.001
  )
    return {
      status: 'error',
      message: 'Each milestone needs a name and a percent; together 100%.',
    };
  const days = Number(form.get('validityDays'));
  if (!(Number.isInteger(days) && days >= 1 && days <= 30))
    return { status: 'error', message: 'Quotes stay valid 1 to 30 days.' };
  const num = (k: string) => {
    const v = String(form.get(k) ?? '').trim();
    return v === '' ? null : Number(v);
  };
  const f = QuoteFieldsSchema.safeParse({
    mounting: String(form.get('mounting') ?? '').trim(),
    protection: String(form.get('protection') ?? '').trim(),
    labourDays: num('labourDays'),
    permitsIncluded: String(form.get('permitsIncluded') ?? ''),
    permitsFiledBy: String(form.get('permitsFiledBy') ?? '').trim(),
    panelWarrantyYears: num('panelWarrantyYears'),
    panelPerformanceWarranty: String(form.get('panelPerformanceWarranty') ?? '').trim(),
    inverterWarrantyYears: num('inverterWarrantyYears'),
    workmanshipWarrantyYears: num('workmanshipWarrantyYears'),
  });
  if (!f.success) return { status: 'error', message: 'Years must be whole numbers.' };
  const terms = String(form.get('contractTerms') ?? '').trim();
  const res = await svc.saveSettings(c.id, {
    milestones,
    validityDays: days,
    fieldDefaults: f.data,
    contractTerms: terms ? terms.slice(0, 20000) : null,
  });
  if (!res.ok) return { status: 'error', message: res.message };
  revalidatePath(`/w/${c.slug}/settings/quotes`);
  return { status: 'done', message: 'Quote settings saved.' };
}

// ---------------------------------------------------------------- customer side
const SECTIONS = [
  'cover',
  'roof',
  'energy',
  'savings',
  'equipment',
  'price',
  'financing',
  'company',
  'accept',
];

export async function trackProposalAction(
  token: string,
  kind: 'opened' | 'section' | 'time',
  section?: string,
  seconds?: number,
): Promise<void> {
  if (!/^[0-9a-f]{48}$/.test(token)) return;
  if (kind === 'section' && !SECTIONS.includes(section ?? '')) return;
  await getProposalPublic()?.track(token, kind, section, seconds ? Math.round(seconds) : undefined);
}

export async function acceptProposalAction(
  token: string,
  option: number,
  name: string,
  terms: boolean,
): Promise<AR> {
  const svc = getProposalPublic();
  if (!svc || !/^[0-9a-f]{48}$/.test(token))
    return { ok: false, message: 'This link does not work.' };
  const h = await headers();
  const pin = (await cookies()).get(pinCookie(token))?.value ?? null;
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || h.get('x-real-ip') || null;
  const res = await svc.accept(
    token,
    pin,
    option,
    name.slice(0, 120),
    terms,
    ip,
    h.get('user-agent'),
  );
  if (res.ok) revalidatePath(`/p/${token}`);
  return res;
}
