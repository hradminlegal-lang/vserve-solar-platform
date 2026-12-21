/** Parts price requests (docs/supplier-rfq.md). Money in integer centavos. */
import { z } from 'zod';

export const REGIONS = [
  { code: 'NCR', label: 'NCR (Metro Manila)' },
  { code: 'CAR', label: 'CAR (Cordillera)' },
  { code: 'I', label: 'I (Ilocos)' },
  { code: 'II', label: 'II (Cagayan Valley)' },
  { code: 'III', label: 'III (Central Luzon)' },
  { code: 'IV-A', label: 'IV-A (CALABARZON)' },
  { code: 'MIMAROPA', label: 'MIMAROPA' },
  { code: 'V', label: 'V (Bicol)' },
  { code: 'VI', label: 'VI (Western Visayas)' },
  { code: 'NIR', label: 'NIR (Negros Island)' },
  { code: 'VII', label: 'VII (Central Visayas)' },
  { code: 'VIII', label: 'VIII (Eastern Visayas)' },
  { code: 'IX', label: 'IX (Zamboanga Peninsula)' },
  { code: 'X', label: 'X (Northern Mindanao)' },
  { code: 'XI', label: 'XI (Davao)' },
  { code: 'XII', label: 'XII (SOCCSKSARGEN)' },
  { code: 'XIII', label: 'XIII (Caraga)' },
  { code: 'BARMM', label: 'BARMM' },
] as const;
export type RegionCode = (typeof REGIONS)[number]['code'];
export const REGION_CODES = REGIONS.map((r) => r.code) as [RegionCode, ...RegionCode[]];
export const regionLabel = (c: string) => REGIONS.find((r) => r.code === c)?.label ?? c;

export type RfqStatus = 'draft' | 'open' | 'awarded' | 'closed' | 'cancelled';
export type InviteStatus = 'invited' | 'quoted' | 'declined' | 'expired';
export type HoldStatus = 'requested' | 'confirmed' | 'declined' | 'lapsed' | 'released';
export type PoStatus = 'issued' | 'dispatched' | 'delivered' | 'cancelled';
export const RFQ_STATUS_TEXT: Record<RfqStatus, string> = {
  draft: 'Draft',
  open: 'Waiting for prices',
  awarded: 'Ordered',
  closed: 'Delivered',
  cancelled: 'Cancelled',
};
export const INVITE_STATUS_TEXT: Record<InviteStatus, string> = {
  invited: 'Waiting',
  quoted: 'Sent prices',
  declined: 'Declined',
  expired: 'No answer',
};
export const PO_STATUS_TEXT: Record<PoStatus, string> = {
  issued: 'Ordered',
  dispatched: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};
export const HOLD_TEXT: Record<HoldStatus, string> = {
  requested: 'Hold asked',
  confirmed: 'Stock held',
  declined: 'Hold declined',
  lapsed: 'Hold ended',
  released: 'Hold released',
};
export const POLICY_TEXT = {
  any: 'Any equivalent',
  same_specs: 'Same specs only',
  named: 'Named models only',
} as const;
export type AltPolicy = keyof typeof POLICY_TEXT;

export const SupplierProfileSchema = z.object({
  active: z.boolean(),
  kind: z.enum(['distributor', 'installer_seller']),
  regions: z.array(z.enum(REGION_CODES)).min(1, 'Choose at least one region.'),
  brands: z.array(z.string().trim().min(1).max(60)).max(60),
  contactName: z.string().trim().max(120).nullable(),
  contactEmail: z.string().trim().email('Enter a valid email.').nullable(),
  contactPhone: z
    .string()
    .regex(/^\+639\d{9}$/)
    .nullable(),
});
export type SupplierProfile = z.infer<typeof SupplierProfileSchema>;

export const RfqLineSchema = z.object({
  item: z.string().trim().min(1).max(160),
  brand: z.string().trim().max(80).nullable(),
  category: z.string().max(30),
  unit: z.string().trim().min(1).max(20),
  qty: z.number().positive().max(1_000_000),
  alternativesPolicy: z.enum(['any', 'same_specs', 'named']),
  allowedModels: z.string().trim().max(300).nullable(),
  needsSerials: z.boolean(),
  sourceKey: z.string().max(160).nullable(),
});
export type RfqLineInput = z.infer<typeof RfqLineSchema>;

export const RfqDraftSchema = z.object({
  title: z.string().trim().min(3, 'Give the request a name.').max(120),
  leadId: z.string().uuid().nullable(),
  designId: z.string().uuid().nullable(),
  designVersion: z.number().int().positive().nullable(),
  deliveryAddress: z.string().trim().min(5, 'Enter the delivery address.').max(300),
  deliveryRegion: z.enum(REGION_CODES),
  neededBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the needed-by date.'),
  notes: z.string().max(2000),
  lines: z.array(RfqLineSchema).min(1, 'Add at least one line.').max(200),
});
export type RfqDraft = z.infer<typeof RfqDraftSchema>;

export interface RfqLine extends RfqLineInput {
  id: string;
  position: number;
}

export interface RfqSummary {
  id: string;
  title: string;
  status: RfqStatus;
  neededBy: string;
  deadline: string | null;
  createdAt: string;
  invites: number;
  quotes: number;
}

export interface QuoteLine {
  id: string;
  rfqLineId: string;
  unitPriceCentavos: number | null;
  qtyAvailable: number;
  leadTimeDays: number | null;
  alternative: string | null;
  alternativeChangesSpecs: boolean;
  authorised: boolean;
  warrantyTerms: string | null;
}
export interface SupplierQuote {
  id: string;
  inviteId: string;
  supplierId: string;
  validUntil: string;
  deliveryFeeCentavos: number;
  deliveryDate: string;
  notes: string | null;
  submittedAt: string;
  lines: QuoteLine[];
}
export interface InviteRow {
  id: string;
  supplierId: string;
  supplierName: string;
  status: InviteStatus;
  declineReason: string | null;
  respondedAt: string | null;
}
export interface Hold {
  quoteId: string;
  quoteLineId: string;
  status: HoldStatus;
  expiresAt: string;
}
export interface PoSummary {
  id: string;
  number: string;
  status: PoStatus;
  rfqId: string;
  buyerName: string;
  supplierName: string;
  totalCentavos: number;
  deliveryDate: string;
  paymentStatus: 'offline' | 'paid';
}
export interface Metrics {
  invites: number;
  quotes: number;
  responseHours: number | null;
  awards: number;
  awardPct: number | null;
  delivered: number;
  onTimePct: number | null;
}
export interface RfqDetail {
  id: string;
  companyId: string;
  title: string;
  status: RfqStatus;
  leadId: string | null;
  designId: string | null;
  designVersion: number | null;
  deliveryAddress: string;
  deliveryRegion: string;
  neededBy: string;
  deadline: string | null;
  notes: string | null;
  createdAt: string;
  lines: RfqLine[];
  invites: InviteRow[];
  quotes: SupplierQuote[];
  holds: Hold[];
  pos: PoSummary[];
  metrics: Record<string, Metrics>;
}
export interface DirectoryEntry {
  companyId: string;
  name: string;
  kind: 'distributor' | 'installer_seller';
  verificationLevel: string;
  coversRegion: boolean;
  brandMatches: number;
  suggested: boolean;
  regions: string[];
  brands: string[];
  metrics: Metrics;
}
export interface InboxItem {
  inviteId: string;
  rfqId: string;
  buyerName: string;
  title: string;
  rfqStatus: RfqStatus;
  status: InviteStatus;
  deadline: string | null;
  neededBy: string;
  region: string;
  invitedAt: string;
}
export interface InviteDetail {
  inviteId: string;
  status: InviteStatus;
  declineReason: string | null;
  rfq: {
    id: string;
    title: string;
    status: RfqStatus;
    buyerName: string;
    deliveryAddress: string;
    deliveryRegion: string;
    neededBy: string;
    deadline: string | null;
    notes: string | null;
  };
  lines: RfqLine[];
  quote: SupplierQuote | null;
  holds: Hold[];
  poId: string | null;
}
export interface PoLine {
  id: string;
  item: string;
  unit: string;
  qty: number;
  unitPriceCentavos: number;
  lineTotalCentavos: number;
  alternative: string | null;
  needsSerials: boolean;
  serials: string[];
}
export interface PoDetail extends PoSummary {
  role: 'buyer' | 'supplier';
  rfqTitle: string;
  itemsCentavos: number;
  deliveryFeeCentavos: number;
  deliveryAddress: string;
  paymentNote: string | null;
  tracking: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  receivedBy: string | null;
  podPhotoUrl: string | null;
  createdAt: string;
  lines: PoLine[];
  /** Quote notes and warranty terms, shown on the order. */
  supplierNotes: string | null;
}

export const QuoteLineInputSchema = z.object({
  rfqLineId: z.string().uuid(),
  unitPriceCentavos: z.number().int().min(0).nullable(),
  qtyAvailable: z.number().min(0),
  leadTimeDays: z.number().int().min(0).max(365).nullable(),
  alternative: z.string().trim().max(300).nullable(),
  alternativeChangesSpecs: z.boolean(),
  authorised: z.boolean(),
  warrantyTerms: z.string().trim().max(300).nullable(),
});
export const QuoteInputSchema = z.object({
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deliveryFeeCentavos: z.number().int().min(0),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().max(2000),
  lines: z.array(QuoteLineInputSchema),
});
export type QuoteInput = z.infer<typeof QuoteInputSchema>;

export interface AwardChoice {
  rfqLineId: string;
  quoteLineId: string;
  confirmAlternative: boolean;
}
