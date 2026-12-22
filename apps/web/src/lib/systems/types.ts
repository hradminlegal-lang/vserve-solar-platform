/** The homeowner's system record and service requests (docs/system-record.md). Rules live in the database. */
import type { Pack } from '../delivery/types';
import type { SystemType } from '../quotes/types';

export type AssetKind = 'panel' | 'inverter' | 'battery' | 'optimiser' | 'other';
export const ASSET_KIND: Record<AssetKind, string> = {
  panel: 'Panels',
  inverter: 'Inverter',
  battery: 'Battery',
  optimiser: 'Optimisers',
  other: 'Other',
};
export interface Asset {
  id: string;
  kind: AssetKind;
  item: string;
  serial: string;
  supplier: string | null;
  purchasedOn: string | null;
  warrantyYears: number | null;
  warrantyText: string | null;
  warrantyUntil: string | null;
  addedBy: 'handover' | 'owner' | 'service';
  replacedAt: string | null;
  replacedBy: string | null;
  /** VServe's note after a serial check; only once confirmed, only for the owner. */
  warning: string | null;
}
export const DOC_KIND = {
  contract: 'Contract',
  commissioning: 'Commissioning tests',
  permit: 'Electrical permit',
  cfei: 'CFEI',
  utility: 'Utility and net metering',
  handover: 'Handover papers',
  receipt: 'Receipt',
  warranty: 'Warranty card',
  photo: 'Photo',
  other: 'Other',
} as const;
export type DocKind = keyof typeof DOC_KIND;
export interface RecordDoc {
  id: string;
  ticketId: string | null;
  kind: DocKind;
  bucket: 'company-files' | 'record-files';
  path: string;
  name: string;
  mime: string;
  at: string;
}
export const CATEGORY = {
  no_production: 'No production',
  inverter_error: 'Inverter error',
  leak: 'Roof leak',
  damage: 'Damage',
  cleaning: 'Cleaning',
  inspection: 'Inspection',
} as const;
export type Category = keyof typeof CATEGORY;
export type TicketStatus = 'open' | 'assigned' | 'visited' | 'resolved' | 'closed';
export interface Ticket {
  id: string;
  recordId: string;
  side: 'owner' | 'installer' | 'technician';
  category: Category;
  description: string;
  errorCode: string | null;
  status: TicketStatus;
  routedTo: 'none' | 'installer' | 'technicians';
  companyName: string | null;
  bookingId: string | null;
  shareWithTechnician: boolean;
  respondBy: string | null;
  createdAt: string;
  events: { actor: string; kind: string; note: string | null; at: string }[];
  parts: { old: string | null; item: string; serial: string; applied: boolean }[];
}
export function ticketStatus(t: Pick<Ticket, 'status' | 'routedTo'>): string {
  if (t.status === 'open')
    return t.routedTo === 'installer'
      ? 'Waiting for the installer'
      : t.routedTo === 'technicians'
        ? 'Finding a technician'
        : 'Not sent yet';
  return {
    assigned: 'Accepted',
    visited: 'More work needed',
    resolved: 'Done, waiting for the owner to check',
    closed: 'Closed',
  }[t.status];
}
export const EVENT_TEXT: Record<string, string> = {
  created: 'Request made',
  routed: 'Sent on',
  accepted: 'Accepted',
  declined: 'Declined',
  no_answer: 'No answer',
  work: 'Work recorded',
  approved: 'Approved by the owner',
  not_fixed: 'Not fixed yet',
  closed: 'Closed',
  booking: 'Booking ended',
  access_removed: 'Access removed',
};
export interface TicketDetail extends Ticket {
  systemName: string;
  kwp: number;
  city: string | null;
  canSeeRecord: boolean;
  contact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
  } | null;
  documents: RecordDoc[];
}
export interface Warranties {
  panel_years?: number;
  panel_performance?: string;
  inverter_years?: number;
  battery_years?: number;
  workmanship_years?: number;
}
export interface SystemDetail {
  id: string;
  side: 'owner' | 'installer' | 'shared' | 'technician';
  source: 'platform' | 'owner_entered';
  name: string;
  address: string | null;
  city: string | null;
  systemType: SystemType | null;
  kwp: number;
  startedOn: string | null;
  installer: {
    name?: string;
    contact?: string | null;
    engineer?: { name: string; type: string; no: string } | null;
  };
  installerOnPlatform: boolean;
  warranties: Warranties;
  expectedKwh: number[] | null;
  pack: Partial<Pack> | null;
  confirmedAt: string | null;
  createdAt: string;
  assets: Asset[];
  documents: RecordDoc[];
  production: { month: string; kwh: number }[];
  payments: {
    label: string;
    amountCentavos: number;
    paidAt: string;
    reference: string | null;
  }[];
  shares: { companyId: string; name: string; installer: boolean; expiresAt: string | null }[];
  tickets: Ticket[];
}
export interface SystemSummary {
  id: string;
  name: string;
  kwp: number;
  city: string | null;
  source: SystemDetail['source'];
  confirmedAt: string | null;
  openTickets: number;
}
export interface CompanyService {
  tickets: {
    id: string;
    category: Category;
    status: TicketStatus;
    respondBy: string | null;
    createdAt: string;
    systemName: string;
    city: string | null;
    customer: string | null;
  }[];
  systems: {
    id: string;
    name: string;
    city: string | null;
    kwp: number;
    expiresAt: string | null;
  }[];
}
interface FlagSide {
  item: string;
  serial: string;
  supplier: string | null;
  city: string | null;
  installer: string | null;
}
export interface SerialFlag extends FlagSide {
  id: string;
  reason: 'duplicate' | 'format';
  addedBy: Asset['addedBy'];
  createdAt: string;
  other: (FlagSide & { addedAt: string }) | null;
}
export interface NewSystem {
  name: string;
  address: string;
  city: string;
  system_type: string;
  kwp: string;
  started_on: string;
  installer: string;
  contact: string;
  workmanship_years: string;
}
