import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountDriver } from '../auth';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import { fakeLeads } from '../crm/fake-service';
import { STAGES, type Stage } from '../crm/stages';
import { fakeCustomerOf, type OR } from '../market/orders';
import { fakeQuotes } from '../quotes/service';
import type { ProposalSnapshot } from '../quotes/snapshot';
import { createSupabaseServerClient } from '../supabase/server';
import type {
  CommissioningInput,
  Pack,
  PackInput,
  PermitStatus,
  ProjectDetail,
  ProjectRow,
} from './types';

export interface PermitUpdate {
  status: PermitStatus;
  owner: 'company' | 'customer' | null;
  reference: string;
  note: string;
  remindOn: string | null;
}
export interface DeliveryService {
  list(companyId: string): Promise<ProjectRow[]>;
  forContract(contractId: string): Promise<string | null>;
  detail(id: string): Promise<ProjectDetail | null>;
  /** Warranties and equipment from the accepted proposal. Company side only. */
  accepted(p: ProjectDetail): Promise<Pick<ProposalSnapshot, 'fields' | 'equipment'> | null>;
  setItem(itemId: string, done: boolean, note: string): Promise<OR>;
  addItem(projectId: string, label: string, photo: boolean): Promise<OR>;
  addSerials(projectId: string, item: string, serials: string[]): Promise<OR>;
  removeSerial(serialId: string): Promise<OR>;
  commission(projectId: string, r: CommissioningInput, licenceId: string): Promise<OR>;
  setPermit(permitId: string, u: PermitUpdate): Promise<OR>;
  addFile(
    p: ProjectDetail,
    to: { checklistId?: string; permitId?: string },
    file: File,
  ): Promise<OR>;
  setVisible(fileId: string, visible: boolean): Promise<OR>;
  fileUrls(paths: string[]): Promise<Map<string, string>>;
  handover(projectId: string, designVersion: number | null, pack: PackInput): Promise<OR>;
}

const TEXT: Record<string, string> = {
  'project not found': 'This project was not found.',
  'step not found': 'This step was not found.',
  "only the installer's team can do this": 'Only the installer’s team can do this.',
  'this project is already handed over': 'This project is already handed over.',
  'the tests are already recorded': 'The tests are already recorded, so this is closed.',
  'add a photo first': 'Add a photo first.',
  'describe the item in 2 to 120 characters': 'Describe the item in 2 to 120 characters.',
  'a checklist can have 40 items': 'A checklist can have 40 items.',
  'write the brand and model': 'Write the brand and model.',
  'enter at least one serial number': 'Enter at least one serial number.',
  'one of these serial numbers is already on this project':
    'One of these serial numbers is already on this project.',
  'finish the install checklist first': 'Finish the install checklist first.',
  'choose the licensed engineer or electrician': 'Choose the licensed engineer or electrician.',
  'that licence has expired': 'That licence has expired. Update it in Settings.',
  'check the test date': 'Check the test date.',
  'enter the voltage and current of every string': 'Enter the voltage and current of every string.',
  'enter every measured value': 'Enter every measured value. Each must be above 0.',
  'the polarity and grid-loss tests must pass': 'The polarity and grid-loss tests must pass.',
  'this step is not yours to update': 'This step is not yours to update.',
  'say why this step is not needed': 'Say why this step is not needed (at least 5 characters).',
  'the customer has no VServe account linked to this project; send them the onboarding link first':
    'The customer has no VServe account linked yet. Send them the onboarding link from the lead first.',
  'record the commissioning tests first': 'Record the commissioning tests first.',
  'add the serial numbers first': 'Add the serial numbers first.',
  'write how the customer opens the monitoring app':
    'Write how the customer opens the monitoring app (at least 10 characters).',
  'write the maintenance schedule': 'Write the maintenance schedule (at least 10 characters).',
  'choose the as-built design version': 'Choose the as-built design version.',
  'a project can have 300 files': 'A project can have 300 files.',
};
const fail = (m?: string): OR<never> => ({
  ok: false,
  message: (m && TEXT[m]) || 'Something went wrong. Try again.',
});
const done: OR = { ok: true, value: undefined };
export const FILE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
];
const badFile = (f: File, photo: boolean): OR<never> | null =>
  !FILE_TYPES.includes(f.type) || (photo && f.type === 'application/pdf')
    ? { ok: false, message: photo ? 'Use a JPG, PNG or WebP photo.' : 'Use a PDF or a photo.' }
    : f.size > 20 * 1024 * 1024
      ? { ok: false, message: 'Files can be up to 20 MB.' }
      : null;

class SupabaseDelivery implements DeliveryService {
  private client: Promise<SupabaseClient> | null = null;
  private db() {
    this.client ??= createSupabaseServerClient();
    return this.client;
  }
  private async run(fn: string, args: Record<string, unknown>): Promise<OR> {
    const { error } = await (await this.db()).rpc(fn, args);
    return error ? fail(error.message) : done;
  }
  async list(companyId: string) {
    const { data } = await (await this.db()).rpc('company_projects', { p_company: companyId });
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      customer: r.customer as string,
      city: (r.city as string | null) ?? null,
      kwp: Number(r.kwp),
      checklistDone: Number(r.checklist_done),
      checklistTotal: Number(r.checklist_total),
      permitsOpen: Number(r.permits_open),
      permitsDue: Number(r.permits_due),
      commissionedAt: (r.commissioned_at as string | null) ?? null,
      handedOverAt: (r.handed_over_at as string | null) ?? null,
    }));
  }
  async forContract(contractId: string) {
    const { data } = await (
      await this.db()
    ).rpc('project_for_contract', { p_contract: contractId });
    return (data as string | null) ?? null;
  }
  async detail(id: string) {
    const { data } = await (await this.db()).rpc('project_detail', { p_project: id });
    return (data as ProjectDetail | null) ?? null;
  }
  async accepted(p: ProjectDetail) {
    const { data } = await (await this.db())
      .from('contracts')
      .select('proposals(snapshot)')
      .eq('id', p.contractId)
      .maybeSingle();
    const row = data?.proposals as unknown as { snapshot: ProposalSnapshot } | null | undefined;
    return row?.snapshot ?? null;
  }
  setItem(itemId: string, d: boolean, note: string) {
    return this.run('set_checklist_item', { p_item: itemId, p_done: d, p_note: note });
  }
  addItem(projectId: string, label: string, photo: boolean) {
    return this.run('add_checklist_item', { p_project: projectId, p_label: label, p_photo: photo });
  }
  addSerials(projectId: string, item: string, serials: string[]) {
    return this.run('add_project_serials', {
      p_project: projectId,
      p_item: item,
      p_serials: serials,
    });
  }
  removeSerial(serialId: string) {
    return this.run('remove_project_serial', { p_serial: serialId });
  }
  commission(projectId: string, r: CommissioningInput, licenceId: string) {
    return this.run('commission_project', { p_project: projectId, p: r, p_licence: licenceId });
  }
  setPermit(permitId: string, u: PermitUpdate) {
    return this.run('set_project_permit', {
      p_permit: permitId,
      p_status: u.status,
      p_owner: u.owner,
      p_reference: u.reference,
      p_note: u.note,
      p_remind_on: u.remindOn,
    });
  }
  async addFile(p: ProjectDetail, to: { checklistId?: string; permitId?: string }, file: File) {
    const bad = badFile(file, Boolean(to.checklistId));
    if (bad) return bad;
    const path = `${p.companyId}/projects/${p.id}/${randomUUID()}.${file.type.split('/')[1]}`;
    const { error } = await (await this.db()).storage
      .from('company-files')
      .upload(path, file, { contentType: file.type });
    if (error) return { ok: false as const, message: 'Could not upload the file. Try again.' };
    return this.run('add_project_file', {
      p_project: p.id,
      p_checklist: to.checklistId ?? null,
      p_permit: to.permitId ?? null,
      p_path: path,
      p_name: file.name,
      p_mime: file.type,
    });
  }
  setVisible(fileId: string, visible: boolean) {
    return this.run('set_project_file_visible', { p_file: fileId, p_visible: visible });
  }
  async fileUrls(paths: string[]) {
    if (!paths.length) return new Map<string, string>();
    const { data } = await (await this.db()).storage
      .from('company-files')
      .createSignedUrls(paths, 600);
    return new Map(
      (data ?? []).flatMap((d) => (d.signedUrl && d.path ? [[d.path, d.signedUrl]] : [])),
    );
  }
  handover(projectId: string, designVersion: number | null, pack: PackInput) {
    return this.run('handover_project', {
      p_project: projectId,
      p_design_version: designVersion,
      p_pack: pack,
    });
  }
}

// ---------------------------------------------------------------- fake (tests, local dev)
type FProject = Omit<ProjectDetail, 'side' | 'hasCustomer' | 'companyName'>;
const g = globalThis as unknown as { __vsFakeProjects?: Map<string, FProject> };
export const fakeProjects: Map<string, FProject> = (g.__vsFakeProjects ??= new Map());
const CHECKLIST: [string, boolean][] = [
  ['Roof condition before work', true],
  ['Mounting and roof seals', true],
  ['Inverter installed', true],
  ['Site cleaned up', false],
];
const PERMITS = [
  'City or municipal electrical permit',
  'Certificate of Final Electrical Inspection (CFEI)',
  'Net-metering application with the electric utility',
  'Two-way meter installed',
  'First net-metered bill checked',
];
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

class FakeDelivery implements DeliveryService {
  private auth = new FakeAccountService();
  /** The database makes projects by trigger; here they appear when first looked at. */
  private sync() {
    for (const p of fakeQuotes.proposals.values()) {
      if (!p.contract || !p.accepted) continue;
      const contractId = p.contract.id;
      if ([...fakeProjects.values()].some((x) => x.contractId === contractId)) continue;
      const o = p.snapshot.options.find((x) => x.position === p.accepted!.option)!;
      const q = fakeQuotes.quotes.get(p.quoteId)?.options.find((x) => x.position === o.position);
      const id = randomUUID();
      fakeProjects.set(id, {
        id,
        companyId: p.companyId,
        contractId,
        leadId: p.leadId,
        name: p.accepted.optionName,
        systemType: o.systemType,
        kwp: o.kwp,
        designId: q?.designId ?? null,
        designVersion: q?.designVersion ?? null,
        commissioning: null,
        commissionedAt: null,
        handedOverAt: null,
        pack: null,
        createdAt: new Date().toISOString(),
        checklist: CHECKLIST.map(([label, needsPhoto]) => ({
          id: randomUUID(),
          label,
          needsPhoto,
          note: null,
          doneAt: null,
        })),
        permits: PERMITS.map((label) => ({
          id: randomUUID(),
          label,
          owner: 'company' as const,
          status: 'not_started' as const,
          filedOn: null,
          doneOn: null,
          remindOn: null,
          reference: null,
          note: null,
        })),
        files: [],
        serials: [],
      });
    }
  }
  private async side(p: FProject): Promise<ProjectDetail['side'] | null> {
    const uid = await this.auth.currentUserId();
    if (!uid) return null;
    const role = fakeCompanies.members.find(
      (m) => m.companyId === p.companyId && m.profileId === uid,
    )?.role;
    if (role && role !== 'viewer') return 'company';
    if (fakeCustomerOf(p.leadId ?? undefined) === uid) return 'customer';
    return role ? 'viewer' : null;
  }
  private stage(p: FProject, stage: Stage) {
    const lead = fakeLeads.get(p.leadId!);
    if (lead && STAGES.indexOf(lead.stage) < STAGES.indexOf(stage)) lead.stage = stage;
  }
  private async team(p: FProject | undefined, open = true): Promise<OR<FProject>> {
    const side = p && (await this.side(p));
    if (!p || !side) return fail('project not found');
    if (side !== 'company') return fail("only the installer's team can do this");
    if (open && p.handedOverAt) return fail('this project is already handed over');
    return { ok: true, value: p };
  }
  async list(companyId: string) {
    this.sync();
    const out: ProjectRow[] = [];
    for (const p of fakeProjects.values()) {
      const side = p.companyId === companyId ? await this.side(p) : null;
      if (!side || side === 'customer') continue;
      const lead = fakeLeads.get(p.leadId!);
      const open = p.permits.filter((m) => m.status === 'not_started' || m.status === 'filed');
      out.push({
        id: p.id,
        name: p.name,
        customer: lead?.fullName ?? 'Customer',
        city: lead?.city ?? null,
        kwp: p.kwp,
        checklistDone: p.checklist.filter((c) => c.doneAt).length,
        checklistTotal: p.checklist.length,
        permitsOpen: open.length,
        permitsDue: open.filter((m) => m.remindOn && m.remindOn <= today()).length,
        commissionedAt: p.commissionedAt,
        handedOverAt: p.handedOverAt,
      });
    }
    return out;
  }
  async forContract(contractId: string) {
    this.sync();
    const p = [...fakeProjects.values()].find((x) => x.contractId === contractId);
    return p && (await this.side(p)) ? p.id : null;
  }
  async detail(id: string): Promise<ProjectDetail | null> {
    this.sync();
    const p = fakeProjects.get(id);
    const side = p && (await this.side(p));
    if (!p || !side) return null;
    const c = fakeCompanies.companies.get(p.companyId);
    const customer = side === 'customer';
    return {
      ...p,
      side,
      companyName: c?.tradeName || c?.legalName || 'Installer',
      hasCustomer: Boolean(fakeCustomerOf(p.leadId ?? undefined)),
      leadId: customer ? null : p.leadId,
      designId: customer ? null : p.designId,
      checklist: p.checklist.map((x) => ({ ...x, note: customer ? null : x.note })),
      files: p.files.filter((f) => !customer || f.customerVisible),
    };
  }
  async accepted(p: ProjectDetail) {
    return (
      [...fakeQuotes.proposals.values()].find((x) => x.contract?.id === p.contractId)?.snapshot ??
      null
    );
  }
  async setItem(itemId: string, d: boolean, note: string) {
    const p = [...fakeProjects.values()].find((x) => x.checklist.some((c) => c.id === itemId));
    const t = await this.team(p);
    if (!t.ok) return t;
    if (t.value.commissionedAt) return fail('the tests are already recorded');
    const c = t.value.checklist.find((x) => x.id === itemId)!;
    if (d && c.needsPhoto && !t.value.files.some((f) => f.checklistId === itemId))
      return fail('add a photo first');
    c.note = note.trim() || null;
    c.doneAt = d ? (c.doneAt ?? new Date().toISOString()) : null;
    if (d) this.stage(t.value, 'installation');
    return done;
  }
  async addItem(projectId: string, label: string, photo: boolean) {
    const t = await this.team(fakeProjects.get(projectId));
    if (!t.ok) return t;
    if (label.trim().length < 2) return fail('describe the item in 2 to 120 characters');
    t.value.checklist.push({
      id: randomUUID(),
      label: label.trim(),
      needsPhoto: photo,
      note: null,
      doneAt: null,
    });
    return done;
  }
  async addSerials(projectId: string, item: string, serials: string[]) {
    const t = await this.team(fakeProjects.get(projectId));
    if (!t.ok) return t;
    const list = [...new Set(serials.map((s) => s.trim()).filter(Boolean))];
    if (item.trim().length < 2) return fail('write the brand and model');
    if (!list.length) return fail('enter at least one serial number');
    if (t.value.serials.some((s) => list.includes(s.serial)))
      return fail('one of these serial numbers is already on this project');
    t.value.serials.push(
      ...list.map((serial) => ({ id: randomUUID(), item: item.trim(), serial })),
    );
    return done;
  }
  async removeSerial(serialId: string) {
    const p = [...fakeProjects.values()].find((x) => x.serials.some((s) => s.id === serialId));
    const t = await this.team(p);
    if (!t.ok) return t;
    t.value.serials = t.value.serials.filter((s) => s.id !== serialId);
    return done;
  }
  async commission(projectId: string, r: CommissioningInput, licenceId: string) {
    const t = await this.team(fakeProjects.get(projectId));
    if (!t.ok) return t;
    const p = t.value;
    if (p.checklist.some((c) => !c.doneAt)) return fail('finish the install checklist first');
    const l = fakeCompanies.licences.get(p.companyId)?.find((x) => x.id === licenceId);
    if (!l || l.licenceType === 'TESDA') return fail('choose the licensed engineer or electrician');
    if (!r.strings.length || r.strings.some((s) => !(s.voc_v > 0) || !(s.isc_a > 0)))
      return fail('enter the voltage and current of every string');
    if (!(r.insulation_mohm > 0) || !(r.earth_ohm > 0) || !(r.ac_voltage_v > 0))
      return fail('enter every measured value');
    if (!r.polarity_ok || (r.grid_loss !== 'passed' && p.systemType !== 'off_grid'))
      return fail('the polarity and grid-loss tests must pass');
    p.commissioning = {
      ...r,
      engineer: { name: l.fullName, type: l.licenceType, no: l.licenceNo },
    };
    p.commissionedAt = new Date().toISOString();
    this.stage(p, 'commissioned');
    return done;
  }
  async setPermit(permitId: string, u: PermitUpdate) {
    const p = [...fakeProjects.values()].find((x) => x.permits.some((m) => m.id === permitId));
    const side = p && (await this.side(p));
    if (!p || !side) return fail('step not found');
    const m = p.permits.find((x) => x.id === permitId)!;
    if (side === 'viewer' || (side === 'customer' && m.owner !== 'customer'))
      return fail('this step is not yours to update');
    if (u.status === 'not_needed' && u.note.trim().length < 5)
      return fail('say why this step is not needed');
    const owner = side === 'company' ? (u.owner ?? m.owner) : m.owner;
    if (owner === 'customer' && !fakeCustomerOf(p.leadId ?? undefined))
      return fail(
        'the customer has no VServe account linked to this project; send them the onboarding link first',
      );
    const open = u.status === 'filed' || u.status === 'not_started';
    Object.assign(m, {
      status: u.status,
      owner,
      reference: u.reference.trim() || null,
      note: u.note.trim() || null,
      filedOn: u.status === 'not_started' ? null : (m.filedOn ?? today()),
      doneOn: u.status === 'done' ? today() : null,
      remindOn: open ? (u.remindOn ?? m.remindOn ?? (u.status === 'filed' ? today() : null)) : null,
    });
    return done;
  }
  async addFile(p: ProjectDetail, to: { checklistId?: string; permitId?: string }, file: File) {
    const bad = badFile(file, Boolean(to.checklistId));
    if (bad) return bad;
    const x = fakeProjects.get(p.id)!;
    const side = await this.side(x);
    const mine =
      side === 'customer' && x.permits.some((m) => m.id === to.permitId && m.owner === 'customer');
    if (side !== 'company' && !mine) return fail('this step is not yours to update');
    x.files.push({
      id: randomUUID(),
      checklistId: to.checklistId ?? null,
      permitId: to.permitId ?? null,
      path: `${p.companyId}/projects/${p.id}/${randomUUID()}`,
      name: file.name,
      mime: file.type,
      customerVisible: true,
    });
    return done;
  }
  async setVisible(fileId: string, visible: boolean) {
    const p = [...fakeProjects.values()].find((x) => x.files.some((f) => f.id === fileId));
    const t = await this.team(p, false);
    if (!t.ok) return t;
    t.value.files.find((f) => f.id === fileId)!.customerVisible = visible;
    return done;
  }
  async fileUrls() {
    return new Map<string, string>();
  }
  async handover(projectId: string, designVersion: number | null, pack: PackInput) {
    const t = await this.team(fakeProjects.get(projectId));
    if (!t.ok) return t;
    const p = t.value;
    if (!p.commissioning) return fail('record the commissioning tests first');
    if (!p.serials.length) return fail('add the serial numbers first');
    if (pack.monitoring.trim().length < 10)
      return fail('write how the customer opens the monitoring app');
    if (pack.maintenance.trim().length < 10) return fail('write the maintenance schedule');
    p.designVersion = designVersion ?? p.designVersion;
    p.pack = { ...pack, commissioning: p.commissioning, serials: [...p.serials] } satisfies Pack;
    p.handedOverAt = new Date().toISOString();
    this.stage(p, 'handover');
    return done;
  }
}

export function getDeliveryService(): DeliveryService | null {
  const d = accountDriver();
  return d === 'fake' ? new FakeDelivery() : d === 'supabase' ? new SupabaseDelivery() : null;
}
