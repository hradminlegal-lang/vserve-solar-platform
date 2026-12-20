import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { FakeLeadService } from '../crm/lead-fake';
import { createSupabaseServerClient } from '../supabase/server';
import { type Content, type PanelProduct, type PanelSpecs, readContent } from './content';
import type { EnergyReport } from './energy';

export interface DesignSettings {
  edgeSetbackM: number;
  ridgeSetbackM: number;
  gapM: number;
}
/** Starting values until a company sets its own (docs/design-studio.md: 0.4 m edges, 0.6 m ridge). */
export const DEFAULT_SETTINGS: DesignSettings = {
  edgeSetbackM: 0.4,
  ridgeSetbackM: 0.6,
  gapM: 0.02,
};

export interface DesignSummary {
  id: string;
  name: string;
  status: 'draft' | 'ready' | 'signed_off';
  currentVersion: number;
  updatedAt: string;
}
export interface Design extends DesignSummary {
  companyId: string;
  leadId: string;
  origin: { lat: number; lng: number } | null;
  draft: Content;
  draftSavedAt: string | null;
  versions: { version: number; createdAt: string; panelCount: number; kwp: number }[];
  /** Energy saved with the latest version, if any. */
  latestEnergy: EnergyReport | null;
}
export type DR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface StudioService {
  designsForLead(leadId: string): Promise<DesignSummary[]>;
  designsForCompany(companyId: string): Promise<(DesignSummary & { leadId: string })[]>;
  create(leadId: string, name: string): Promise<DR<string>>;
  get(designId: string, gapM: number): Promise<Design | null>;
  autosave(designId: string, content: Content): Promise<DR<string>>;
  saveVersion(
    designId: string,
    content: Content,
    panelCount: number,
    kwp: number,
    energy: EnergyReport | null,
  ): Promise<DR<number>>;
  panels(companyId: string): Promise<PanelProduct[]>;
  addPanel(
    companyId: string,
    brand: string,
    model: string,
    specs: PanelSpecs,
    datasheetUrl: string | null,
  ): Promise<DR<string>>;
  settings(companyId: string): Promise<DesignSettings>;
}

export const SHADING_METHOD =
  'Obstruction heights and sun positions (15th of each month, every hour), weighted by the hourly energy profile; direct light only, string mismatch not modelled.';

/** Energy stored on a version: the report with the panel losses from the shading column. */
function readEnergy(raw: unknown, shading: unknown): EnergyReport | null {
  const e = raw as Partial<EnergyReport> | null;
  const s = shading as { panelLossPct?: unknown } | null;
  return e && Array.isArray(e.monthlyKwh) && e.monthlyKwh.length === 12 && Array.isArray(e.planes)
    ? ({ ...e, panelLossPct: Array.isArray(s?.panelLossPct) ? s.panelLossPct : [] } as EnergyReport)
    : null;
}

const ROLE = 'Only the owner, an admin, sales or an engineer can change designs.';
const msg = (m: string | undefined) =>
  m?.startsWith('only owner')
    ? ROLE
    : m === 'panel not in catalogue'
      ? 'Choose a panel from the catalogue.'
      : 'Could not save the design.';

class SupabaseStudioService implements StudioService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  async designsForLead(leadId: string) {
    const { data } = await (await this.db())
      .from('designs')
      .select('id, name, status, current_version, updated_at')
      .eq('lead_id', leadId)
      .order('created_at');
    return (data ?? []).map((d) => ({
      id: d.id,
      name: d.name,
      status: d.status,
      currentVersion: d.current_version,
      updatedAt: d.updated_at,
    }));
  }
  async designsForCompany(companyId: string) {
    const { data } = await (await this.db())
      .from('designs')
      .select('id, name, status, current_version, updated_at, lead_id')
      .eq('company_id', companyId)
      .order('updated_at', { ascending: false })
      .limit(100);
    return (data ?? []).map((d) => ({
      id: d.id,
      name: d.name,
      status: d.status,
      currentVersion: d.current_version,
      updatedAt: d.updated_at,
      leadId: d.lead_id,
    }));
  }
  async create(leadId: string, name: string): Promise<DR<string>> {
    const { data, error } = await (
      await this.db()
    ).rpc('create_design', { p_lead: leadId, p_name: name });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as string };
  }
  async get(designId: string, gapM: number): Promise<Design | null> {
    const db = await this.db();
    const { data: d } = await db.from('designs').select('*').eq('id', designId).maybeSingle();
    if (!d) return null;
    const { data: v } = await db
      .from('design_versions')
      .select('version, created_at, panel_count, kwp')
      .eq('design_id', designId)
      .order('version', { ascending: false })
      .limit(20);
    const { data: latest } = d.current_version
      ? await db
          .from('design_versions')
          .select('energy, shading')
          .eq('design_id', designId)
          .eq('version', d.current_version)
          .maybeSingle()
      : { data: null };
    return {
      id: d.id,
      name: d.name,
      status: d.status,
      currentVersion: d.current_version,
      updatedAt: d.updated_at,
      companyId: d.company_id,
      leadId: d.lead_id,
      origin:
        d.origin_lat != null && d.origin_lng != null
          ? { lat: d.origin_lat, lng: d.origin_lng }
          : null,
      draft: readContent(d.draft, gapM),
      draftSavedAt: d.draft_saved_at,
      versions: (v ?? []).map((x) => ({
        version: x.version,
        createdAt: x.created_at,
        panelCount: x.panel_count,
        kwp: Number(x.kwp),
      })),
      latestEnergy: readEnergy(latest?.energy, latest?.shading),
    };
  }
  async autosave(designId: string, content: Content): Promise<DR<string>> {
    const { data, error } = await (
      await this.db()
    ).rpc('autosave_design', { p_design: designId, p_draft: content });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as string };
  }
  async saveVersion(
    designId: string,
    content: Content,
    panelCount: number,
    kwp: number,
    energy: EnergyReport | null,
  ): Promise<DR<number>> {
    const { data, error } = await (
      await this.db()
    ).rpc('save_design_version', {
      p_design: designId,
      p: {
        ...content,
        roof_planes: content.roofPlanes,
        obstructions: content.obstructions,
        panel_model_id: content.panelModelId,
        panels: content.panels,
        settings: { gapM: content.gapM },
        data_sources: {
          roof: 'manual drawing',
          imagery: 'none yet',
          ...(energy ? { energy: energy.sources, shading: SHADING_METHOD } : {}),
        },
        energy: energy ? { ...energy, panelLossPct: undefined } : {},
        shading: energy ? { method: SHADING_METHOD, panelLossPct: energy.panelLossPct } : {},
        panel_count: panelCount,
        kwp,
      },
    });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as number };
  }
  async panels(companyId: string): Promise<PanelProduct[]> {
    const { data } = await (await this.db())
      .from('products')
      .select('id, company_id, brand, model, specs')
      .eq('category', 'panel')
      .order('brand');
    return (data ?? [])
      .filter((p) => p.company_id === null || p.company_id === companyId)
      .map((p) => ({
        id: p.id,
        companyId: p.company_id,
        brand: p.brand,
        model: p.model,
        watts: p.specs.watts,
        widthM: p.specs.width_m,
        heightM: p.specs.height_m,
      }));
  }
  async addPanel(
    companyId: string,
    brand: string,
    model: string,
    specs: PanelSpecs,
    datasheetUrl: string | null,
  ): Promise<DR<string>> {
    const { data, error } = await (
      await this.db()
    )
      .from('products')
      .insert({
        company_id: companyId,
        category: 'panel',
        brand,
        model,
        specs,
        datasheet_url: datasheetUrl,
      })
      .select('id')
      .single();
    if (error)
      return {
        ok: false,
        message: error.code === '23505' ? 'That panel is already in your list.' : ROLE,
      };
    return { ok: true, value: data.id as string };
  }
  async settings(companyId: string): Promise<DesignSettings> {
    const { data } = await (await this.db())
      .from('design_settings')
      .select('edge_setback_m, ridge_setback_m, panel_gap_m')
      .eq('company_id', companyId)
      .maybeSingle();
    return data
      ? {
          edgeSetbackM: Number(data.edge_setback_m),
          ridgeSetbackM: Number(data.ridge_setback_m),
          gapM: Number(data.panel_gap_m),
        }
      : DEFAULT_SETTINGS;
  }
}

// ---------------------------------------------------------------- local test stand-in
interface FakeDesign extends Omit<Design, 'versions' | 'latestEnergy'> {
  versions: (Design['versions'][number] & { content: Content; energy: EnergyReport | null })[];
}
interface Store {
  designs: Map<string, FakeDesign>;
  products: Map<string, PanelProduct>;
}
const g = globalThis as unknown as { __vsFakeStudio?: Store };
export const fakeStudio: Store = (g.__vsFakeStudio ??= { designs: new Map(), products: new Map() });

class FakeStudioService implements StudioService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async designer(companyId: string) {
    const r = await this.role(companyId);
    return r === 'owner' || r === 'admin' || r === 'sales' || r === 'engineer';
  }
  async designsForLead(leadId: string) {
    const lead = fakeLeads.get(leadId);
    if (!lead || !(await this.role(lead.companyId))) return [];
    return [...fakeStudio.designs.values()]
      .filter((d) => d.leadId === leadId)
      .map(({ id, name, status, currentVersion, updatedAt }) => ({
        id,
        name,
        status,
        currentVersion,
        updatedAt,
      }));
  }
  async designsForCompany(companyId: string) {
    if (!(await this.role(companyId))) return [];
    return [...fakeStudio.designs.values()]
      .filter((d) => d.companyId === companyId)
      .map(({ id, name, status, currentVersion, updatedAt, leadId }) => ({
        id,
        name,
        status,
        currentVersion,
        updatedAt,
        leadId,
      }));
  }
  async create(leadId: string, name: string): Promise<DR<string>> {
    const lead = fakeLeads.get(leadId);
    if (!lead || !(await this.designer(lead.companyId))) return { ok: false, message: ROLE };
    const detail = await new FakeLeadService().lead(leadId);
    const id = randomUUID();
    const now = new Date().toISOString();
    fakeStudio.designs.set(id, {
      id,
      name: name || 'Design',
      status: 'draft',
      currentVersion: 0,
      updatedAt: now,
      companyId: lead.companyId,
      leadId,
      origin:
        detail?.lat != null && detail.lng != null ? { lat: detail.lat, lng: detail.lng } : null,
      draft: readContent(null, 0.02),
      draftSavedAt: null,
      versions: [],
    });
    return { ok: true, value: id };
  }
  async get(designId: string): Promise<Design | null> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.role(d.companyId))) return null;
    return {
      ...d,
      versions: [...d.versions]
        .reverse()
        .map(({ content: _c, energy: _e, ...v }) => (void _c, void _e, v)),
      latestEnergy: d.versions.at(-1)?.energy ?? null,
    };
  }
  async autosave(designId: string, content: Content): Promise<DR<string>> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.designer(d.companyId))) return { ok: false, message: ROLE };
    d.draft = content;
    d.draftSavedAt = new Date().toISOString();
    d.updatedAt = d.draftSavedAt;
    return { ok: true, value: d.draftSavedAt };
  }
  async saveVersion(
    designId: string,
    content: Content,
    panelCount: number,
    kwp: number,
    energy: EnergyReport | null,
  ): Promise<DR<number>> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.designer(d.companyId))) return { ok: false, message: ROLE };
    const p = content.panelModelId ? fakeStudio.products.get(content.panelModelId) : null;
    if (content.panelModelId && (!p || (p.companyId && p.companyId !== d.companyId)))
      return { ok: false, message: 'Choose a panel from the catalogue.' };
    d.currentVersion += 1;
    d.status = 'draft';
    d.draft = content;
    d.versions.push({
      version: d.currentVersion,
      createdAt: new Date().toISOString(),
      panelCount,
      kwp,
      content,
      energy,
    });
    return { ok: true, value: d.currentVersion };
  }
  async panels(companyId: string) {
    return [...fakeStudio.products.values()].filter(
      (p) => p.companyId === null || p.companyId === companyId,
    );
  }
  async addPanel(
    companyId: string,
    brand: string,
    model: string,
    specs: PanelSpecs,
  ): Promise<DR<string>> {
    if (!(await this.designer(companyId))) return { ok: false, message: ROLE };
    if (
      [...fakeStudio.products.values()].some(
        (p) =>
          p.companyId === companyId &&
          p.brand.toLowerCase() === brand.toLowerCase() &&
          p.model.toLowerCase() === model.toLowerCase(),
      )
    )
      return { ok: false, message: 'That panel is already in your list.' };
    const id = randomUUID();
    fakeStudio.products.set(id, {
      id,
      companyId,
      brand,
      model,
      watts: specs.watts,
      widthM: specs.width_m,
      heightM: specs.height_m,
    });
    return { ok: true, value: id };
  }
  async settings() {
    return DEFAULT_SETTINGS;
  }
}

export function getStudioService(): StudioService | null {
  const d = accountDriver();
  return d === 'fake'
    ? new FakeStudioService()
    : d === 'supabase'
      ? new SupabaseStudioService()
      : null;
}
