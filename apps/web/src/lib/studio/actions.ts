'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCompanyService } from '../companies';
import { getLeadService } from '../crm';
import { type Content, ContentSchema, PanelSpecsSchema } from './content';
import { buildEnergyReport, type EnergyReport, type ER, getEnergyProvider } from './energy';
import { type Design, getStudioService, type StudioService } from './service';

const UUID = /^[0-9a-f-]{36}$/i;

export async function createDesignAction(form: FormData): Promise<void> {
  const slug = String(form.get('slug') ?? '');
  const leadId = String(form.get('leadId') ?? '');
  const svc = getStudioService();
  if (!svc || !UUID.test(leadId)) return;
  const res = await svc.create(leadId, String(form.get('name') ?? '').trim() || 'Design');
  if (res.ok) redirect(`/w/${slug}/designs/${res.value}`);
}

export async function autosaveDesignAction(
  designId: string,
  raw: unknown,
): Promise<{ ok: boolean; savedAt?: string; message?: string }> {
  const svc = getStudioService();
  const parsed = ContentSchema.safeParse(raw);
  if (!svc || !UUID.test(designId) || !parsed.success)
    return { ok: false, message: 'Could not save the design.' };
  const res = await svc.autosave(designId, parsed.data);
  return res.ok ? { ok: true, savedAt: res.value } : { ok: false, message: res.message };
}

/** Saves a version. Panel count and kWp are worked out here from the panel model, not taken from the page. */
export async function saveDesignVersionAction(
  slug: string,
  designId: string,
  raw: unknown,
): Promise<
  { ok: true; version: number; energy: EnergyReport | null } | { ok: false; message: string }
> {
  const svc = getStudioService();
  const parsed = ContentSchema.safeParse(raw);
  if (!svc || !UUID.test(designId) || !parsed.success)
    return { ok: false, message: 'Could not save the design.' };
  const design = await svc.get(designId, parsed.data.gapM);
  if (!design) return { ok: false, message: 'That design no longer exists.' };
  const content = parsed.data;
  const panel = content.panelModelId
    ? (await svc.panels(design.companyId)).find((p) => p.id === content.panelModelId)
    : null;
  if (content.panels.length && !panel)
    return { ok: false, message: 'Choose a panel model before saving panels.' };
  const planeIds = new Set(content.roofPlanes.map((p) => p.id));
  const panels = content.panels.filter((p) => planeIds.has(p.planeId));
  const kwp = panel ? (panels.length * panel.watts) / 1000 : 0;
  const saved = { ...content, panels };
  // The energy estimate goes with the version when it can be worked out (cache hits: no API calls).
  const energy = panels.length && design.origin ? await computeEnergy(svc, design, saved) : null;
  const res = await svc.saveVersion(
    designId,
    saved,
    panels.length,
    kwp,
    energy?.ok ? energy.value : null,
  );
  if (!res.ok) return res;
  revalidatePath(`/w/${slug}/designs/${designId}`);
  revalidatePath(`/w/${slug}/leads/${design.leadId}`);
  return { ok: true, version: res.value, energy: energy?.ok ? energy.value : null };
}

/** Server-side energy and shading for a layout. */
async function computeEnergy(
  svc: StudioService,
  design: Design,
  content: Content,
): Promise<ER<EnergyReport>> {
  const provider = getEnergyProvider();
  if (!provider) return { ok: false, message: 'Not available.' };
  const panel = content.panelModelId
    ? (await svc.panels(design.companyId)).find((p) => p.id === content.panelModelId)
    : null;
  if (!panel) return { ok: false, message: 'Choose a panel model first.' };
  const used = new Set(content.panels.map((p) => p.planeId));
  const planes = content.roofPlanes
    .filter((p) => used.has(p.id))
    .map((p) => ({ id: p.id, tiltDeg: p.pitchDeg, azimuthDeg: p.azimuthDeg }));
  if (!planes.length) return { ok: false, message: 'Add panels first.' };
  const res = await provider.profiles(design.id, planes);
  if (!res.ok) return res;
  const lead = await getLeadService()?.lead(design.leadId);
  return {
    ok: true,
    value: buildEnergyReport({
      content,
      panel,
      response: res.value,
      usageMonthlyKwh: lead?.monthlyKwh ?? null,
      daytimeSharePct: lead?.daytimeSharePct ?? null,
      now: new Date().toISOString(),
    }),
  };
}

/** Runs the energy estimate on the current layout. Nothing is stored until a version is saved. */
export async function runEnergyAction(designId: string, raw: unknown): Promise<ER<EnergyReport>> {
  const svc = getStudioService();
  const parsed = ContentSchema.safeParse(raw);
  if (!svc || !UUID.test(designId) || !parsed.success)
    return { ok: false, message: 'Could not run the estimate.' };
  const design = await svc.get(designId, parsed.data.gapM);
  if (!design) return { ok: false, message: 'That design no longer exists.' };
  if (!design.origin)
    return {
      ok: false,
      message: 'This design has no location. Add the map pin on the lead, then start a new design.',
    };
  return computeEnergy(svc, design, parsed.data);
}

export type PanelFormState = {
  status: 'idle' | 'error' | 'done';
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
  id?: string;
};

/** Adds a company panel model. Every datasheet field is required. */
export async function addPanelAction(_p: PanelFormState, form: FormData): Promise<PanelFormState> {
  const company = await getCompanyService()?.bySlug(String(form.get('slug') ?? ''));
  const svc = getStudioService();
  if (!company || !svc) return { status: 'error', message: 'Not available.' };
  const num = (k: string) => {
    const v = String(form.get(k) ?? '').trim();
    return v === '' ? undefined : Number(v);
  };
  const brand = String(form.get('brand') ?? '').trim();
  const model = String(form.get('model') ?? '').trim();
  const url = String(form.get('datasheetUrl') ?? '').trim();
  const specs = {
    watts: num('watts'),
    width_m: (num('widthMm') ?? NaN) / 1000,
    height_m: (num('heightMm') ?? NaN) / 1000,
    voc_v: num('voc'),
    isc_a: num('isc'),
    vmp_v: num('vmp'),
    imp_a: num('imp'),
    temp_coeff_pmax_pct: num('tcPmax'),
    temp_coeff_voc_pct: num('tcVoc'),
    max_system_voltage_v: num('maxV'),
    max_series_fuse_a: num('fuse'),
  };
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') values[k] = v;
  const errors: Record<string, string> = {};
  if (!brand) errors.brand = 'Enter the brand.';
  if (!model) errors.model = 'Enter the model.';
  if (url && !/^https:\/\/\S+$/.test(url)) errors.datasheetUrl = 'Use an https:// link.';
  const parsed = PanelSpecsSchema.safeParse(specs);
  if (!parsed.success)
    errors.specs =
      'Fill every datasheet value. Temperature coefficients are negative (for example −0.29).';
  else if (parsed.data.voc_v <= parsed.data.vmp_v || parsed.data.isc_a <= parsed.data.imp_a)
    errors.specs = 'Voc must be above Vmp, and Isc above Imp.';
  if (Object.keys(errors).length)
    return { status: 'error', errors, values, message: 'Check the fields marked below.' };
  const res = await svc.addPanel(
    company.id,
    brand.slice(0, 80),
    model.slice(0, 120),
    parsed.data!,
    url || null,
  );
  if (!res.ok) return { status: 'error', values, message: res.message };
  revalidatePath(`/w/${company.slug}/designs`, 'layout');
  return { status: 'done', message: `${brand} ${model} added.`, id: res.value };
}
