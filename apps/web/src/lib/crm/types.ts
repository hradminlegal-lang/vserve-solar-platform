import type { AttrLead } from './attribution';
import type { DashMove } from './dashboard';
import type { LostReason, Source, Stage, WorkingHours } from './stages';

export interface BoardLead {
  id: string;
  fullName: string;
  city: string | null;
  stage: Stage;
  stageChangedAt: string;
  score: number | null;
  source: Source;
  assignedTo: string | null;
  valueCentavos: number | null;
  monthlyBillCentavos: number | null;
  nextTaskAt: string | null;
  lostReason: LostReason | null;
}

export interface PipelineSettings {
  stageLabels: Record<string, string>;
  slaHours: Partial<Record<string, number>>;
  workingHours: WorkingHours;
}

export interface BoardFilters {
  assignee?: string; // profile id, or 'none'
  source?: Source;
}

export interface NewLead {
  fullName: string;
  phoneE164: string | null;
  email: string | null;
  city: string | null;
  source: Source;
  monthlyBillCentavos: number | null;
  assignedTo: string | null;
  campaignId?: string | null;
}

export type CrmResult<T = void> = { ok: true; value: T } | { ok: false; message: string };

/** CRM data for the signed-in team member; the database enforces tenancy and roles. */
export interface CrmService {
  board(companyId: string, filters: BoardFilters): Promise<BoardLead[]>;
  settings(companyId: string): Promise<PipelineSettings>;
  createLead(companyId: string, lead: NewLead): Promise<CrmResult<string>>;
  moveLead(
    leadId: string,
    stage: Stage,
    lostReason: LostReason | null,
    note: string | null,
  ): Promise<CrmResult>;
  /** Leads created since `since` (all when null) and their stage moves, for the dashboard. */
  dashboardData(
    companyId: string,
    since: string | null,
  ): Promise<{ leads: AttrLead[]; moves: DashMove[] }>;
}
