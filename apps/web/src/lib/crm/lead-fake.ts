import { randomUUID } from 'node:crypto';
import { claude } from '@vserve/integrations';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import type { MemberRole } from '../companies/rules';
import type {
  LeadDetail,
  LeadEvent,
  LeadFile,
  LeadPatch,
  LeadService,
  LeadTask,
  R,
  Template,
} from './detail-types';
import { fakeLeads } from './fake-service';
import { computeScore } from './score';

/** In-memory stand-in for the lead screen (AUTH_DRIVER=fake). Mirrors the database rules. */
interface Store {
  details: Map<string, Partial<LeadDetail>>;
  events: Map<string, LeadEvent[]>;
  tasks: Map<string, LeadTask[]>;
  files: Map<string, (LeadFile & { leadId: string })[]>;
  reads: Map<string, number[]>;
  templates: Map<string, Template[]>;
}
const g = globalThis as unknown as { __vsFakeLeadDetail?: Store };
export const fakeDetail: Store = (g.__vsFakeLeadDetail ??= {
  details: new Map(),
  events: new Map(),
  tasks: new Map(),
  files: new Map(),
  reads: new Map(),
  templates: new Map(),
});

const EDITORS: MemberRole[] = ['owner', 'admin', 'sales'];
const ok = (): R => ({ ok: true, value: undefined });
const DAY = 86_400_000;

const BLANK: Omit<
  LeadDetail,
  | 'id'
  | 'companyId'
  | 'fullName'
  | 'city'
  | 'source'
  | 'stage'
  | 'stageChangedAt'
  | 'lostReason'
  | 'score'
  | 'valueCentavos'
  | 'assignedTo'
  | 'nextTaskAt'
  | 'monthlyBillCentavos'
> = {
  phoneE164: null,
  email: null,
  preferredChannel: null,
  address: null,
  barangay: null,
  province: null,
  lat: null,
  lng: null,
  propertyType: null,
  occupancy: null,
  roofType: null,
  roofAgeYears: null,
  roofSuitable: null,
  utility: null,
  monthlyKwh: null,
  daytimeSharePct: null,
  appliances: null,
  plannedAdditions: null,
  goal: null,
  budgetCentavos: null,
  estimateLowCentavos: null,
  financingInterest: false,
  timelineMonths: null,
  consentAt: null,
  financingShareConsent: false,
  createdAt: new Date(0).toISOString(),
};

export class FakeLeadService implements LeadService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }
  private async uid() {
    return this.auth.currentUserId();
  }
  private async editor(companyId: string) {
    const r = await this.role(companyId);
    return !!r && EDITORS.includes(r);
  }
  private push(leadId: string, e: Omit<LeadEvent, 'id' | 'createdAt'>) {
    const list = fakeDetail.events.get(leadId) ?? [];
    list.unshift({ ...e, id: randomUUID(), createdAt: new Date().toISOString() });
    fakeDetail.events.set(leadId, list);
  }

  async lead(id: string): Promise<LeadDetail | null> {
    const b = fakeLeads.get(id);
    if (!b || !(await this.role(b.companyId))) return null;
    const d = { ...BLANK, ...b, ...fakeDetail.details.get(id) } as LeadDetail;
    d.score = computeScore(d);
    b.score = d.score;
    return d;
  }

  async update(id: string, patch: LeadPatch): Promise<R> {
    const b = fakeLeads.get(id);
    if (!b || !(await this.editor(b.companyId)))
      return { ok: false, message: 'Only the owner, an admin or sales can edit leads.' };
    if (
      patch.assignedTo &&
      !fakeCompanies.members.some(
        (m) => m.companyId === b.companyId && m.profileId === patch.assignedTo,
      )
    )
      return { ok: false, message: 'Choose someone on your team.' };
    fakeDetail.details.set(id, { ...fakeDetail.details.get(id), ...patch });
    for (const k of [
      'fullName',
      'city',
      'monthlyBillCentavos',
      'valueCentavos',
      'assignedTo',
    ] as const)
      if (k in patch) (b as Record<string, unknown>)[k] = patch[k] ?? null;
    await this.lead(id);
    return ok();
  }

  async events(id: string) {
    const l = await this.lead(id);
    return l ? (fakeDetail.events.get(id) ?? []) : [];
  }

  async addNote(lead: LeadDetail, kind: 'note' | 'call', body: string): Promise<R> {
    const role = await this.role(lead.companyId);
    const allowed =
      kind === 'note' ? !!role && role !== 'viewer' : !!role && EDITORS.includes(role);
    if (!allowed)
      return {
        ok: false,
        message:
          kind === 'call'
            ? 'Only the owner, an admin or sales can log calls.'
            : 'You cannot add notes here.',
      };
    this.push(lead.id, { kind, body, data: {}, actorId: await this.uid() });
    return ok();
  }

  async tasks(id: string) {
    return ((await this.lead(id)) ? (fakeDetail.tasks.get(id) ?? []) : [])
      .slice()
      .sort((a, b) => Number(!!a.doneAt) - Number(!!b.doneAt) || a.dueAt.localeCompare(b.dueAt));
  }
  private syncNext(leadId: string) {
    const b = fakeLeads.get(leadId);
    const open = (fakeDetail.tasks.get(leadId) ?? [])
      .filter((t) => !t.doneAt)
      .map((t) => t.dueAt)
      .sort();
    if (b) b.nextTaskAt = open[0] ?? null;
  }
  async addTask(
    lead: LeadDetail,
    title: string,
    dueAt: string,
    assignedTo: string | null,
  ): Promise<R> {
    if (!(await this.editor(lead.companyId)))
      return { ok: false, message: 'Only the owner, an admin or sales can do that.' };
    const list = fakeDetail.tasks.get(lead.id) ?? [];
    list.push({ id: randomUUID(), title, dueAt, assignedTo, doneAt: null });
    fakeDetail.tasks.set(lead.id, list);
    this.syncNext(lead.id);
    return ok();
  }
  async completeTask(taskId: string): Promise<R> {
    for (const [leadId, list] of fakeDetail.tasks) {
      const t = list.find((x) => x.id === taskId);
      if (!t) continue;
      const b = fakeLeads.get(leadId);
      if (!b || !(await this.editor(b.companyId)) || t.doneAt)
        return { ok: false, message: 'Could not update the task.' };
      t.doneAt = new Date().toISOString();
      this.push(leadId, {
        kind: 'task',
        body: `Done: ${t.title}`,
        data: {},
        actorId: await this.uid(),
      });
      this.syncNext(leadId);
      return ok();
    }
    return { ok: false, message: 'Could not update the task.' };
  }

  async files(id: string): Promise<LeadFile[]> {
    if (!(await this.lead(id))) return [];
    return (fakeDetail.files.get(id) ?? []).map(({ leadId, ...f }) => (void leadId, f));
  }
  async uploadFile(lead: LeadDetail, kind: LeadFile['kind'], file: File): Promise<R<string>> {
    if (!(await this.editor(lead.companyId)))
      return { ok: false, message: 'Only the owner, an admin or sales can do that.' };
    const id = randomUUID();
    const list = fakeDetail.files.get(lead.id) ?? [];
    list.unshift({
      id,
      leadId: lead.id,
      kind,
      name: file.name,
      mime: file.type,
      sizeBytes: file.size,
      createdAt: new Date().toISOString(),
      url: null,
    });
    fakeDetail.files.set(lead.id, list);
    this.push(lead.id, {
      kind: 'file',
      body: file.name,
      data: { file_id: id, kind },
      actorId: await this.uid(),
    });
    return { ok: true, value: id };
  }

  async templates(companyId: string): Promise<Template[]> {
    if (!(await this.role(companyId))) return [];
    if (!fakeDetail.templates.has(companyId)) {
      fakeDetail.templates.set(companyId, [
        {
          id: randomUUID(),
          name: 'First reply',
          channel: 'viber',
          subject: null,
          body: 'Hi {name}, thanks for asking about solar. When is a good time to call?',
        },
        {
          id: randomUUID(),
          name: 'Site visit reminder',
          channel: 'sms',
          subject: null,
          body: 'Hi {name}, this is a reminder of our site visit tomorrow.',
        },
      ]);
    }
    return fakeDetail.templates.get(companyId)!;
  }

  private async manager(companyId: string) {
    const r = await this.role(companyId);
    return r === 'owner' || r === 'admin';
  }

  async saveTemplate(
    companyId: string,
    t: Omit<Template, 'id'> & { id: string | null },
  ): Promise<R> {
    if (!(await this.manager(companyId)))
      return { ok: false, message: 'Only the owner or an admin can change templates.' };
    const list = await this.templates(companyId);
    if (t.id) {
      const i = list.findIndex((x) => x.id === t.id);
      if (i < 0) return { ok: false, message: 'Only the owner or an admin can change templates.' };
      list[i] = { ...t, id: t.id };
    } else list.push({ ...t, id: randomUUID() });
    list.sort((a, b) => a.name.localeCompare(b.name));
    return ok();
  }

  async deleteTemplate(companyId: string, id: string): Promise<R> {
    if (!(await this.manager(companyId)))
      return { ok: false, message: 'Only the owner or an admin can change templates.' };
    const list = await this.templates(companyId);
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) return { ok: false, message: 'Only the owner or an admin can change templates.' };
    list.splice(i, 1);
    return ok();
  }

  async logMessage(lead: LeadDetail, m: Parameters<LeadService['logMessage']>[1]): Promise<R> {
    if (!(await this.editor(lead.companyId)))
      return { ok: false, message: 'Only the owner, an admin or sales can message leads.' };
    this.push(lead.id, {
      kind: 'message',
      body: m.body.slice(0, 280),
      data: { channel: m.channel, direction: 'out', status: m.status },
      actorId: await this.uid(),
    });
    return ok();
  }

  async readBill(lead: LeadDetail, fileId: string) {
    if (!(await this.editor(lead.companyId)))
      return { ok: false as const, message: 'Only the owner, an admin or sales can read bills.' };
    const f = (fakeDetail.files.get(lead.id) ?? []).find(
      (x) => x.id === fileId && x.kind === 'bill',
    );
    if (!f)
      return { ok: false as const, message: 'Could not read the bill. Type the values instead.' };
    const now = Date.now();
    const recent = (fakeDetail.reads.get(lead.id) ?? []).filter((t) => now - t < DAY);
    if (recent.length >= 3)
      return {
        ok: false as const,
        message: 'This lead has had 3 bill reads today. Try again tomorrow or type the values.',
      };
    fakeDetail.reads.set(lead.id, [...recent, now]);
    this.push(lead.id, {
      kind: 'bill_read',
      body: null,
      data: { file_id: fileId },
      actorId: await this.uid(),
    });
    const reading = await new claude.FakeClaude().readBill('', f.mime);
    return { ok: true as const, value: { reading, readsLeftToday: 2 - recent.length } };
  }
}
