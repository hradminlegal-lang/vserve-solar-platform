import { randomUUID } from 'node:crypto';
import { FakeAccountService } from '../auth/fake-service';
import { fakeCompanies } from '../companies/fake-service';
import type { MemberRole } from '../companies/rules';
import {
  DEFAULT_SLA_HOURS,
  DEFAULT_WORKING_HOURS,
  type LostReason,
  SOURCES,
  type Stage,
  STAGES,
} from './stages';
import type { BoardFilters, BoardLead, CrmResult, CrmService, NewLead } from './types';

/** In-memory stand-in for local tests (AUTH_DRIVER=fake). Mirrors the database rules. */
const g = globalThis as unknown as { __vsFakeCrm?: Map<string, BoardLead & { companyId: string }> };
export const fakeLeads = (g.__vsFakeCrm ??= new Map());
const EDITORS: MemberRole[] = ['owner', 'admin', 'sales'];

export class FakeCrmService implements CrmService {
  private auth = new FakeAccountService();
  private async role(companyId: string) {
    const uid = await this.auth.currentUserId();
    return (
      fakeCompanies.members.find((m) => m.companyId === companyId && m.profileId === uid)?.role ??
      null
    );
  }

  async board(companyId: string, f: BoardFilters) {
    if (!(await this.role(companyId))) return [];
    return [...fakeLeads.values()]
      .filter((l) => l.companyId === companyId)
      .filter((l) =>
        f.assignee === 'none' ? !l.assignedTo : f.assignee ? l.assignedTo === f.assignee : true,
      )
      .filter((l) => (f.source ? l.source === f.source : true))
      .map((l) => {
        const { companyId, ...rest } = l;
        void companyId;
        return rest;
      });
  }

  async settings() {
    return { stageLabels: {}, slaHours: DEFAULT_SLA_HOURS, workingHours: DEFAULT_WORKING_HOURS };
  }

  async createLead(companyId: string, l: NewLead): Promise<CrmResult<string>> {
    const role = await this.role(companyId);
    if (!role || !EDITORS.includes(role))
      return { ok: false, message: 'Only the owner, an admin or sales can do that.' };
    if (
      l.assignedTo &&
      !fakeCompanies.members.some((m) => m.companyId === companyId && m.profileId === l.assignedTo)
    ) {
      return { ok: false, message: 'Choose someone on your team.' };
    }
    const id = randomUUID();
    fakeLeads.set(id, {
      id,
      companyId,
      fullName: l.fullName,
      city: l.city,
      stage: 'new',
      stageChangedAt: new Date().toISOString(),
      score: null,
      source: l.source,
      assignedTo: l.assignedTo,
      valueCentavos: null,
      monthlyBillCentavos: l.monthlyBillCentavos,
      nextTaskAt: null,
      lostReason: null,
    });
    return { ok: true, value: id };
  }

  async moveLead(leadId: string, stage: Stage, lostReason: LostReason | null): Promise<CrmResult> {
    const l = fakeLeads.get(leadId);
    const role = l ? await this.role(l.companyId) : null;
    if (!l || !role) return { ok: false, message: 'That lead no longer exists.' };
    if (!EDITORS.includes(role))
      return { ok: false, message: 'Only the owner, an admin or sales can move leads.' };
    if (stage === 'lost' && !lostReason)
      return { ok: false, message: 'Choose why the lead was lost.' };
    if (stage !== l.stage) {
      l.stage = stage;
      l.lostReason = stage === 'lost' ? lostReason : null;
      l.stageChangedAt = new Date().toISOString();
    }
    return { ok: true, value: undefined };
  }
}

/** Test helper (fake driver only): adds n leads spread over the stages. */
export function seedFakeLeads(companyId: string, n: number) {
  const open = STAGES.filter((s) => s !== 'lost');
  for (let i = 0; i < n; i++) {
    const id = randomUUID();
    fakeLeads.set(id, {
      id,
      companyId,
      fullName: `Sample lead ${i + 1}`,
      city: ['Bacoor', 'Imus', 'Dasmariñas', 'Cavite City'][i % 4]!,
      stage: i < n / 2 ? 'new' : open[1 + (i % (open.length - 1))]!,
      stageChangedAt: new Date(Date.now() - (i % 72) * 3_600_000).toISOString(),
      score: (i * 7) % 101,
      source: SOURCES[i % SOURCES.length]!,
      assignedTo: null,
      valueCentavos: 20_000_000 + i * 10_000,
      monthlyBillCentavos: 500_000 + i * 1_000,
      nextTaskAt: null,
      lostReason: null,
    });
  }
}
