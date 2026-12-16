import type { BillReading } from '@fn/read-bill/bill';
import type { LostReason, Source, Stage } from './stages';

export type { BillReading };

export interface LeadDetail {
  id: string;
  companyId: string;
  fullName: string;
  phoneE164: string | null;
  email: string | null;
  preferredChannel: 'call' | 'sms' | 'viber' | 'messenger' | 'email' | null;
  address: string | null;
  barangay: string | null;
  city: string | null;
  province: string | null;
  lat: number | null;
  lng: number | null;
  propertyType: 'house' | 'townhouse' | 'condo' | 'commercial' | null;
  occupancy: 'owner' | 'tenant' | null;
  roofType: string | null;
  roofAgeYears: number | null;
  roofSuitable: boolean | null;
  utility: string | null;
  monthlyBillCentavos: number | null;
  monthlyKwh: number | null;
  daytimeSharePct: number | null;
  appliances: string | null;
  plannedAdditions: string | null;
  goal: 'save' | 'backup' | 'both' | null;
  budgetCentavos: number | null;
  estimateLowCentavos: number | null;
  financingInterest: boolean;
  timelineMonths: number | null;
  consentAt: string | null;
  financingShareConsent: boolean;
  source: Source;
  stage: Stage;
  stageChangedAt: string;
  lostReason: LostReason | null;
  score: number | null;
  valueCentavos: number | null;
  assignedTo: string | null;
  nextTaskAt: string | null;
  createdAt: string;
}

/** Editable fields (everything a person may change; stage and score are not here). */
export type LeadPatch = Partial<
  Omit<
    LeadDetail,
    | 'id'
    | 'companyId'
    | 'source'
    | 'stage'
    | 'stageChangedAt'
    | 'lostReason'
    | 'score'
    | 'nextTaskAt'
    | 'createdAt'
  >
>;

export interface LeadEvent {
  id: string;
  kind: string;
  body: string | null;
  data: Record<string, unknown>;
  actorId: string | null;
  createdAt: string;
}

export interface LeadTask {
  id: string;
  title: string;
  dueAt: string;
  assignedTo: string | null;
  doneAt: string | null;
}

export interface LeadFile {
  id: string;
  kind: 'bill' | 'photo' | 'document' | 'other';
  name: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
  url: string | null;
}

export interface Template {
  id: string;
  name: string;
  channel: 'sms' | 'email' | 'viber' | 'messenger';
  subject: string | null;
  body: string;
}

export type R<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface LeadService {
  lead(id: string): Promise<LeadDetail | null>;
  update(id: string, patch: LeadPatch): Promise<R>;
  events(id: string): Promise<LeadEvent[]>;
  addNote(lead: LeadDetail, kind: 'note' | 'call', body: string): Promise<R>;
  tasks(id: string): Promise<LeadTask[]>;
  addTask(lead: LeadDetail, title: string, dueAt: string, assignedTo: string | null): Promise<R>;
  completeTask(taskId: string): Promise<R>;
  files(id: string): Promise<LeadFile[]>;
  uploadFile(lead: LeadDetail, kind: LeadFile['kind'], file: File): Promise<R<string>>;
  templates(companyId: string): Promise<Template[]>;
  /** Owner and admin only (database policy). Creates when id is null. */
  saveTemplate(companyId: string, t: Omit<Template, 'id'> & { id: string | null }): Promise<R>;
  deleteTemplate(companyId: string, id: string): Promise<R>;
  logMessage(
    lead: LeadDetail,
    m: {
      channel: 'sms' | 'email' | 'viber' | 'messenger' | 'call';
      body: string;
      status: 'copied' | 'sent' | 'failed' | 'logged';
      templateId: string | null;
    },
  ): Promise<R>;
  readBill(
    lead: LeadDetail,
    fileId: string,
  ): Promise<R<{ reading: BillReading; readsLeftToday: number }>>;
}
