/** Project delivery after an accepted quote (prompt 18). Rules live in the database. */
import type { SystemType } from '../quotes/types';

export type PermitStatus = 'not_started' | 'filed' | 'done' | 'not_needed';
export const PERMIT_STATUS: Record<PermitStatus, string> = {
  not_started: 'Not started',
  filed: 'Filed, waiting',
  done: 'Done',
  not_needed: 'Not needed',
};
export interface ChecklistItem {
  id: string;
  label: string;
  needsPhoto: boolean;
  /** Team notes; never sent to the customer. */
  note: string | null;
  doneAt: string | null;
}
export interface Permit {
  id: string;
  label: string;
  owner: 'company' | 'customer';
  status: PermitStatus;
  filedOn: string | null;
  doneOn: string | null;
  remindOn: string | null;
  reference: string | null;
  note: string | null;
}
export interface ProjectFile {
  id: string;
  checklistId: string | null;
  permitId: string | null;
  path: string;
  name: string;
  mime: string;
  customerVisible: boolean;
}
export interface Serial {
  /** Null when it came from a confirmed parts delivery. */
  id: string | null;
  item: string;
  serial: string;
}
export interface Commissioning {
  tested_on: string;
  strings: { label: string; voc_v: number; isc_a: number }[];
  insulation_mohm: number;
  earth_ohm: number;
  ac_voltage_v: number;
  ac_power_kw: number | null;
  polarity_ok: boolean;
  grid_loss: 'passed' | 'not_applicable';
  notes: string | null;
  engineer: { name: string; type: string; no: string };
}
export type CommissioningInput = Omit<Commissioning, 'engineer'>;

/** What the server puts in the pack; the database adds the test record and serials. */
export interface PackInput {
  companyName: string;
  issuedOn: string;
  systemLabel: string;
  kwp: number;
  designVersion: number | null;
  signedBy: string | null;
  layoutSvg: string | null;
  sldSvg: string | null;
  strings: string[];
  equipment: { kind: string; name: string }[];
  warranties: { label: string; value: string }[];
  monitoring: string;
  maintenance: string;
  /** Who the customer calls for service later. */
  serviceContact?: string;
}
export interface Pack extends PackInput {
  commissioning: Commissioning;
  serials: Serial[];
}
export interface ProjectDetail {
  id: string;
  side: 'company' | 'viewer' | 'customer';
  companyId: string;
  companyName: string;
  contractId: string;
  leadId: string | null;
  name: string;
  systemType: SystemType;
  kwp: number;
  designId: string | null;
  designVersion: number | null;
  hasCustomer: boolean;
  commissioning: Commissioning | null;
  commissionedAt: string | null;
  handedOverAt: string | null;
  pack: Pack | null;
  createdAt: string;
  checklist: ChecklistItem[];
  permits: Permit[];
  files: ProjectFile[];
  serials: Serial[];
}
export interface ProjectRow {
  id: string;
  name: string;
  customer: string;
  city: string | null;
  kwp: number;
  checklistDone: number;
  checklistTotal: number;
  permitsOpen: number;
  permitsDue: number;
  commissionedAt: string | null;
  handedOverAt: string | null;
}

/** "YYYY-MM-DD" as a Manila calendar day. */
export const day = (d: string) =>
  new Date(d.length === 10 ? `${d}T12:00:00+08:00` : d).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
  });
export const stageOf = (p: { commissionedAt: string | null; handedOverAt: string | null }) =>
  p.handedOverAt ? 'Handed over' : p.commissionedAt ? 'Tested and running' : 'Installing';
