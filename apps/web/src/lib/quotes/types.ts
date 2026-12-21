/** Quote maker types (docs/quotes-proposals.md, docs/quote-format.md). Money in integer centavos. */
import { z } from 'zod';

export const QuoteLineSchema = z.object({
  key: z.string().min(1).max(100),
  /** Price list key: product:<id>, rule:<id> or item:<name>. */
  matchKey: z.string().min(3).max(130),
  item: z.string().min(1).max(120),
  unit: z.string().min(1).max(20),
  qty: z.number().min(0).max(100000),
  unitCostCentavos: z.number().int().min(0).max(100_000_000_000).nullable(),
  battery: z.boolean(),
});
export type QuoteLineInput = z.infer<typeof QuoteLineSchema>;
export interface QuoteLine extends QuoteLineInput {
  unitPriceCentavos: number;
  lineTotalCentavos: number;
}

export const SYSTEM_TYPES = ['grid_tied', 'hybrid', 'off_grid'] as const;
export type SystemType = (typeof SYSTEM_TYPES)[number];
export const SYSTEM_TYPE_LABEL: Record<SystemType, string> = {
  grid_tied: 'Grid-tied',
  hybrid: 'Hybrid',
  off_grid: 'Off-grid',
};

export interface OptionTotals {
  kwp: number;
  costCentavos: number;
  priceExVatCentavos: number;
  vatCentavos: number;
  totalCentavos: number;
  batteryCentavos: number;
  perKwpCentavos: number;
  flag: 'below_range' | 'in_range' | 'above_range';
  missingCosts: number;
}

export interface QuoteOption extends OptionTotals {
  id: string;
  position: number;
  name: string;
  designId: string | null;
  designVersion: number | null;
  systemType: SystemType;
  lines: QuoteLine[];
  discountCentavos: number;
  discountReason: string | null;
}

export const MilestoneSchema = z.object({
  label: z.string().min(1).max(60),
  pct: z.number().min(0).max(100),
});
export type Milestone = z.infer<typeof MilestoneSchema>;

/** The standard fields of docs/quote-format.md that are typed in (the rest come from the design). */
export const QuoteFieldsSchema = z.object({
  mounting: z.string().max(200).default(''),
  protection: z.string().max(300).default(''),
  labourDays: z.number().int().min(0).max(365).nullable().default(null),
  permitsIncluded: z.enum(['', 'yes', 'no']).default(''),
  permitsFiledBy: z.string().max(80).default(''),
  panelWarrantyYears: z.number().int().min(0).max(50).nullable().default(null),
  panelPerformanceWarranty: z.string().max(80).default(''),
  inverterWarrantyYears: z.number().int().min(0).max(50).nullable().default(null),
  workmanshipWarrantyYears: z.number().int().min(0).max(50).nullable().default(null),
});
export type QuoteFields = z.infer<typeof QuoteFieldsSchema>;
export const emptyFields = (): QuoteFields => QuoteFieldsSchema.parse({});

/** For the savings section; left empty, they are listed as not included. */
export const AssumptionsSchema = z.object({
  omPhpPerYear: z.number().min(0).max(10_000_000).nullable().default(null),
  inverterReplaceYear: z.number().int().min(1).max(40).nullable().default(null),
  inverterReplacePhp: z.number().min(0).max(100_000_000).nullable().default(null),
});
export type Assumptions = z.infer<typeof AssumptionsSchema>;

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'superseded' | 'expired';

export interface ProposalSummary {
  id: string;
  status: 'sent' | 'accepted' | 'withdrawn' | 'expired';
  expiresAt: string;
  createdAt: string;
  hasPin: boolean;
  opens: number;
  lastOpenedAt: string | null;
  sections: string[];
  seconds: number;
  accepted: { option: number; optionName: string; name: string; at: string } | null;
  contract: {
    id: string;
    status: 'awaiting_signature' | 'signed';
    signedFileId: string | null;
  } | null;
}

export interface Quote {
  id: string;
  companyId: string;
  leadId: string;
  groupId: string;
  version: number;
  status: QuoteStatus;
  validUntil: string;
  marginPct: number;
  vat: boolean;
  milestones: Milestone[];
  fields: QuoteFields;
  assumptions: Assumptions;
  notes: string;
  createdAt: string;
  sentAt: string | null;
  options: QuoteOption[];
  proposal: ProposalSummary | null;
}

export interface QuoteSummary {
  id: string;
  leadId: string;
  version: number;
  status: QuoteStatus;
  validUntil: string;
  totalCentavos: number;
  options: number;
  createdAt: string;
}

export interface QuoteSettings {
  milestones: Milestone[];
  validityDays: number;
  fieldDefaults: Partial<QuoteFields>;
  contractTerms: string | null;
}

export interface PriceItem {
  matchKey: string;
  item: string;
  unit: string;
  unitCostCentavos: number;
}

export interface SignedVersion {
  designId: string;
  designName: string;
  version: number;
  kwp: number;
  signedAt: string;
}
