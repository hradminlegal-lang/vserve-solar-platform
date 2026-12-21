import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { FakeLeadService } from '../crm/lead-fake';
import { createSupabaseServerClient } from '../supabase/server';
import {
  type BatterySpecs,
  type Content,
  type Equipment,
  type InverterSpecs,
  type PanelProduct,
  type PanelSpecs,
  readContent,
} from './content';
import type { BomLine, BomRule } from '@vserve/calc';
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
/** Electrical data saved with a version; warnings are worked out by the server action. */
export interface SavedElectrical {
  inverters: { product_id: string; brand: string; model: string; specs: InverterSpecs }[];
  battery: { product_id: string; brand: string; model: string; specs: BatterySpecs } | null;
  strings: Content['electrical']['strings'];
  warnings: { code: string; key: string; data: Record<string, unknown> }[];
  overrides: Content['electrical']['overrides'];
  bom: BomLine[];
}

export type NewBomRule = Omit<BomRule, 'id'>;

/** A saved version as the report shows it. */
export interface VersionDetail {
  version: number;
  createdAt: string;
  content: Content;
  inverters: SavedElectrical['inverters'];
  battery: SavedElectrical['battery'];
  strings: SavedElectrical['strings'];
  warnings: SavedElectrical['warnings'];
  overrides: SavedElectrical['overrides'];
  bom: BomLine[];
  energy: EnergyReport | null;
  signedOff: { at: string; prcNo: string } | null;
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
    electrical: SavedElectrical | null,
  ): Promise<DR<number>>;
  markReady(designId: string): Promise<DR>;
  bomRules(companyId: string): Promise<BomRule[]>;
  version(designId: string, version: number): Promise<VersionDetail | null>;
  signOff(designId: string, licenceId: string): Promise<DR<number>>;
  addBomRule(companyId: string, rule: NewBomRule): Promise<DR<string>>;
  deleteBomRule(companyId: string, id: string): Promise<DR>;
  equipment(companyId: string): Promise<Equipment>;
  addEquipment(
    companyId: string,
    category: 'inverter' | 'battery',
    brand: string,
    model: string,
    specs: InverterSpecs | BatterySpecs,
    datasheetUrl: string | null,
  ): Promise<DR<string>>;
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
      : m === 'inverter not in catalogue' || m === 'battery not in catalogue'
        ? 'Choose equipment from the catalogue.'
        : m?.startsWith('each override')
          ? 'Each override needs a reason of at least 10 characters.'
          : m === 'fix or override every warning first'
            ? 'Fix or override every warning, then save a version, before marking it ready.'
            : m?.startsWith('save a version')
              ? 'Save a version with panels and an inverter first.'
              : m === 'design is signed off'
                ? 'This design is signed off.'
                : m?.startsWith('only a PRC REE')
                  ? 'Only a PRC Registered Electrical Engineer on the team can sign off, with their own licence.'
                  : m?.startsWith('licence has no valid')
                    ? 'Your licence has expired or has no expiry date. Update it in Company settings.'
                    : m?.startsWith('mark the design ready')
                      ? 'Mark the design ready for quote first.'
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
    electrical: SavedElectrical | null,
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
        ...(electrical ?? {}),
        shading: energy ? { method: SHADING_METHOD, panelLossPct: energy.panelLossPct } : {},
        panel_count: panelCount,
        kwp,
      },
    });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as number };
  }
  async panels(companyId: string): Promise<PanelProduct[]> {
    return (await this.equipment(companyId)).panels;
  }
  async equipment(companyId: string): Promise<Equipment> {
    const { data } = await (await this.db())
      .from('products')
      .select('id, company_id, category, brand, model, specs, datasheet_url')
      .order('brand')
      .order('model');
    const rows = (data ?? []).filter((p) => p.company_id === null || p.company_id === companyId);
    const base = (p: (typeof rows)[number]) => ({
      id: p.id as string,
      companyId: p.company_id as string | null,
      brand: p.brand as string,
      model: p.model as string,
      datasheetUrl: (p.datasheet_url as string | null) ?? null,
    });
    return {
      panels: rows
        .filter((p) => p.category === 'panel')
        .map((p) => ({
          ...base(p),
          watts: p.specs.watts,
          widthM: p.specs.width_m,
          heightM: p.specs.height_m,
          specs: p.specs as PanelSpecs,
        })),
      inverters: rows
        .filter((p) => p.category === 'inverter')
        .map((p) => ({ ...base(p), specs: p.specs as InverterSpecs })),
      batteries: rows
        .filter((p) => p.category === 'battery')
        .map((p) => ({ ...base(p), specs: p.specs as BatterySpecs })),
    };
  }
  async addEquipment(
    companyId: string,
    category: 'inverter' | 'battery',
    brand: string,
    model: string,
    specs: InverterSpecs | BatterySpecs,
    datasheetUrl: string | null,
  ): Promise<DR<string>> {
    const { data, error } = await (await this.db())
      .from('products')
      .insert({ company_id: companyId, category, brand, model, specs, datasheet_url: datasheetUrl })
      .select('id')
      .single();
    if (error)
      return {
        ok: false,
        message: error.code === '23505' ? 'That model is already in your list.' : ROLE,
      };
    return { ok: true, value: data.id as string };
  }
  async version(designId: string, version: number): Promise<VersionDetail | null> {
    const { data: v } = await (await this.db())
      .from('design_versions')
      .select('*')
      .eq('design_id', designId)
      .eq('version', version)
      .maybeSingle();
    if (!v) return null;
    const gapM = Number(v.settings?.gapM ?? DEFAULT_SETTINGS.gapM);
    return {
      version: v.version,
      createdAt: v.created_at,
      content: readContent(
        {
          roofPlanes: v.roof_planes,
          obstructions: v.obstructions,
          panelModelId: v.panel_model_id,
          panels: v.panels,
          gapM,
        },
        gapM,
      ),
      inverters: v.inverters ?? [],
      battery: v.battery ?? null,
      strings: v.strings ?? [],
      warnings: v.warnings ?? [],
      overrides: v.overrides ?? [],
      bom: v.bom ?? [],
      energy: readEnergy(v.energy, v.shading),
      signedOff: v.signed_off_at ? { at: v.signed_off_at, prcNo: v.prc_no } : null,
    };
  }
  async signOff(designId: string, licenceId: string): Promise<DR<number>> {
    const { data, error } = await (
      await this.db()
    ).rpc('sign_off_design', { p_design: designId, p_licence: licenceId });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: data as number };
  }
  async bomRules(companyId: string): Promise<BomRule[]> {
    const { data } = await (await this.db())
      .from('bom_rules')
      .select('id, item, category, basis, qty_per, roof_type, unit, round_up')
      .eq('company_id', companyId)
      .order('sort')
      .order('created_at');
    return (data ?? []).map((r) => ({
      id: r.id,
      item: r.item,
      category: r.category,
      basis: r.basis,
      qtyPer: Number(r.qty_per),
      roofType: r.roof_type,
      unit: r.unit,
      roundUp: r.round_up,
    }));
  }
  async addBomRule(companyId: string, r: NewBomRule): Promise<DR<string>> {
    const { data, error } = await (
      await this.db()
    )
      .from('bom_rules')
      .insert({
        company_id: companyId,
        item: r.item,
        category: r.category,
        basis: r.basis,
        qty_per: r.qtyPer,
        roof_type: r.roofType,
        unit: r.unit,
        round_up: r.roundUp,
      })
      .select('id')
      .single();
    return error
      ? { ok: false, message: 'Only the owner or an admin can change parts rules.' }
      : { ok: true, value: data.id as string };
  }
  async deleteBomRule(companyId: string, id: string): Promise<DR> {
    const { data, error } = await (await this.db())
      .from('bom_rules')
      .delete()
      .eq('company_id', companyId)
      .eq('id', id)
      .select('id');
    return error || !data?.length
      ? { ok: false, message: 'Only the owner or an admin can change parts rules.' }
      : { ok: true, value: undefined };
  }
  async markReady(designId: string): Promise<DR> {
    const { error } = await (await this.db()).rpc('mark_design_ready', { p_design: designId });
    return error ? { ok: false, message: msg(error.message) } : { ok: true, value: undefined };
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
  versions: (Design['versions'][number] & {
    content: Content;
    energy: EnergyReport | null;
    electrical: SavedElectrical | null;
    signedOff: { at: string; prcNo: string } | null;
  })[];
}
interface Store {
  designs: Map<string, FakeDesign>;
  products: Map<string, PanelProduct>;
  bomRules: Map<string, BomRule[]>;
  equipment: Map<
    string,
    {
      category: 'inverter' | 'battery';
      item: Equipment['inverters'][number] | Equipment['batteries'][number];
    }
  >;
}
const g = globalThis as unknown as { __vsFakeStudio?: Store };
export const fakeStudio: Store = (g.__vsFakeStudio ??= {
  designs: new Map(),
  products: new Map(),
  equipment: new Map(),
  bomRules: new Map(),
});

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
        .map(
          ({ content: _c, energy: _e, electrical: _x, signedOff: _s, ...v }) => (
            void _c,
            void _e,
            void _x,
            void _s,
            v
          ),
        ),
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
    electrical: SavedElectrical | null,
  ): Promise<DR<number>> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.designer(d.companyId))) return { ok: false, message: ROLE };
    const p = content.panelModelId ? fakeStudio.products.get(content.panelModelId) : null;
    if (content.panelModelId && (!p || (p.companyId && p.companyId !== d.companyId)))
      return { ok: false, message: 'Choose a panel from the catalogue.' };
    if (electrical?.overrides.some((o) => o.reason.trim().length < 10))
      return { ok: false, message: 'Each override needs a reason of at least 10 characters.' };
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
      electrical,
      signedOff: null,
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
      specs,
    });
    return { ok: true, value: id };
  }
  async settings() {
    return DEFAULT_SETTINGS;
  }
  async equipment(companyId: string): Promise<Equipment> {
    const mine = [...fakeStudio.equipment.values()].filter(
      (e) => e.item.companyId === null || e.item.companyId === companyId,
    );
    return {
      panels: await this.panels(companyId),
      inverters: mine
        .filter((e) => e.category === 'inverter')
        .map((e) => e.item) as Equipment['inverters'],
      batteries: mine
        .filter((e) => e.category === 'battery')
        .map((e) => e.item) as Equipment['batteries'],
    };
  }
  async addEquipment(
    companyId: string,
    category: 'inverter' | 'battery',
    brand: string,
    model: string,
    specs: InverterSpecs | BatterySpecs,
  ): Promise<DR<string>> {
    if (!(await this.designer(companyId))) return { ok: false, message: ROLE };
    if (
      [...fakeStudio.equipment.values()].some(
        (e) =>
          e.category === category &&
          e.item.companyId === companyId &&
          e.item.brand.toLowerCase() === brand.toLowerCase() &&
          e.item.model.toLowerCase() === model.toLowerCase(),
      )
    )
      return { ok: false, message: 'That model is already in your list.' };
    const id = randomUUID();
    fakeStudio.equipment.set(id, {
      category,
      item: { id, companyId, brand, model, specs } as Equipment['inverters'][number],
    });
    return { ok: true, value: id };
  }
  async version(designId: string, version: number): Promise<VersionDetail | null> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.role(d.companyId))) return null;
    const v = d.versions.find((x) => x.version === version);
    if (!v) return null;
    return {
      version: v.version,
      createdAt: v.createdAt,
      content: v.content,
      inverters: v.electrical?.inverters ?? [],
      battery: v.electrical?.battery ?? null,
      strings: v.electrical?.strings ?? [],
      warnings: v.electrical?.warnings ?? [],
      overrides: v.electrical?.overrides ?? [],
      bom: v.electrical?.bom ?? [],
      energy: v.energy,
      signedOff: v.signedOff,
    };
  }
  async signOff(designId: string, licenceId: string): Promise<DR<number>> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.role(d.companyId)))
      return { ok: false, message: 'That design no longer exists.' };
    const uid = await this.auth.currentUserId();
    const me = fakeCompanies.members.find(
      (m) => m.companyId === d.companyId && m.profileId === uid,
    );
    const l = (fakeCompanies.licences.get(d.companyId) ?? []).find((x) => x.id === licenceId);
    if (!me || !l || l.memberId !== me.id || l.licenceType !== 'PRC REE')
      return {
        ok: false,
        message:
          'Only a PRC Registered Electrical Engineer on the team can sign off, with their own licence.',
      };
    const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
    if (!l.expiry || l.expiry < today)
      return {
        ok: false,
        message: 'Your licence has expired or has no expiry date. Update it in Company settings.',
      };
    if (d.status !== 'ready')
      return { ok: false, message: 'Mark the design ready for quote first.' };
    const v = d.versions.at(-1)!;
    v.signedOff = { at: new Date().toISOString(), prcNo: l.licenceNo };
    d.status = 'signed_off';
    return { ok: true, value: v.version };
  }
  async bomRules(companyId: string): Promise<BomRule[]> {
    return (await this.role(companyId)) ? (fakeStudio.bomRules.get(companyId) ?? []) : [];
  }
  async addBomRule(companyId: string, r: NewBomRule): Promise<DR<string>> {
    const role = await this.role(companyId);
    if (role !== 'owner' && role !== 'admin')
      return { ok: false, message: 'Only the owner or an admin can change parts rules.' };
    const id = randomUUID();
    fakeStudio.bomRules.set(companyId, [
      ...(fakeStudio.bomRules.get(companyId) ?? []),
      { id, ...r },
    ]);
    return { ok: true, value: id };
  }
  async deleteBomRule(companyId: string, id: string): Promise<DR> {
    const role = await this.role(companyId);
    if (role !== 'owner' && role !== 'admin')
      return { ok: false, message: 'Only the owner or an admin can change parts rules.' };
    fakeStudio.bomRules.set(
      companyId,
      (fakeStudio.bomRules.get(companyId) ?? []).filter((r) => r.id !== id),
    );
    return { ok: true, value: undefined };
  }
  async markReady(designId: string): Promise<DR> {
    const d = fakeStudio.designs.get(designId);
    if (!d || !(await this.designer(d.companyId))) return { ok: false, message: ROLE };
    const v = d.versions.at(-1);
    if (!v || !v.panelCount || !v.electrical?.inverters.length)
      return { ok: false, message: 'Save a version with panels and an inverter first.' };
    const ok = new Set(
      v.electrical.overrides.filter((o) => o.reason.trim().length >= 10).map((o) => o.key),
    );
    if (v.electrical.warnings.some((w) => !ok.has(w.key)))
      return {
        ok: false,
        message: 'Fix or override every warning, then save a version, before marking it ready.',
      };
    d.status = 'ready';
    return { ok: true, value: undefined };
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
