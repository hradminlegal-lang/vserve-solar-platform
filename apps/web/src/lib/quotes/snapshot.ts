/**
 * The customer's copy of a quote. Built from purpose-picked fields only: no costs, no margin, no
 * internal line keys. Stored with the proposal and hashed; acceptance records that hash.
 */
import { financialModel, milestoneAmounts } from '@vserve/calc';
import type { CalcSettings } from '../settings';
import type { EnergyReport } from '../studio/energy';
import {
  SYSTEM_TYPE_LABEL,
  type Assumptions,
  type Quote,
  type QuoteFields,
  type SystemType,
} from './types';

export interface SnapshotOption {
  position: number;
  name: string;
  systemType: SystemType;
  systemLabel: string;
  kwp: number;
  panelCount: number;
  totalCentavos: number;
  batteryCentavos: number;
  vatIncluded: boolean;
  included: { item: string; qty: number; unit: string }[];
  milestones: { label: string; pct: number; amountCentavos: number }[];
  layoutSvg: string | null;
  energy: {
    monthlyKwh: number[];
    usageMonthlyKwh: number[] | null;
    annualKwh: number;
    coveragePct: number | null;
    selfUsePct: number | null;
  } | null;
  /** Inputs for the savings model; the customer's sliders only change the page, never this. */
  savings: {
    year1Kwh: number;
    selfUsePct: number;
    ratePhpPerKwh: number;
    exportCreditPhpPerKwh: number;
    degradationPct: number;
    escalationPct: number;
    omPhpPerYear: number;
    inflationPct: number;
    inverterReplaceYear: number;
    inverterReplacePhp: number;
    discountPct: number;
    years: number;
    result: { year1Php: number; paybackYears: number | null; totalPhp: number; irr: number | null };
  } | null;
}

export interface ProposalSnapshot {
  v: 1;
  company: {
    name: string;
    slug: string;
    level: string;
    engineer: { name: string; prcNo: string } | null;
  };
  customer: { name: string; place: string | null };
  issuedOn: string;
  validUntil: string;
  quoteVersion: number;
  options: SnapshotOption[];
  equipment: { kind: string; name: string; detail: string; datasheetUrl: string | null }[];
  fields: QuoteFields;
  assumptionsNotIncluded: string[];
  notes: string | null;
}

export interface SnapshotOptionInput {
  position: number;
  name: string;
  systemType: SystemType;
  kwp: number;
  panelCount: number;
  totalCentavos: number;
  batteryCentavos: number;
  lines: { item: string; qty: number; unit: string }[];
  layoutSvg: string | null;
  energy: EnergyReport | null;
}

export function buildSnapshot(i: {
  quote: Pick<Quote, 'version' | 'validUntil' | 'vat' | 'milestones' | 'fields' | 'notes'> & {
    assumptions: Assumptions;
  };
  options: SnapshotOptionInput[];
  company: ProposalSnapshot['company'];
  customer: ProposalSnapshot['customer'];
  equipment: ProposalSnapshot['equipment'];
  settings: CalcSettings;
  issuedOn: string;
}): ProposalSnapshot {
  const a = i.quote.assumptions;
  const notIncluded: string[] = [];
  if (a.omPhpPerYear === null) notIncluded.push('upkeep (O&M)');
  if (a.inverterReplaceYear === null || a.inverterReplacePhp === null)
    notIncluded.push('inverter replacement');
  const f = i.settings.finance;
  const c = i.settings.config;
  const options = i.options.map((o): SnapshotOption => {
    const e = o.energy;
    const selfUse = e?.selfUse?.selfUsePct ?? null;
    const used = e?.usage ? e.usage.monthlyKwh.reduce((s, x) => s + x, 0) : null;
    const savingsInputs =
      e && selfUse !== null
        ? {
            year1Kwh: e.annualKwh,
            selfUsePct: selfUse,
            ratePhpPerKwh: c.ratePhpPerKwh,
            exportCreditPhpPerKwh: c.exportCreditPhpPerKwh,
            degradationPct: f.degradationPct,
            escalationPct: f.escalationPct,
            omPhpPerYear: a.omPhpPerYear ?? 0,
            inflationPct: f.omInflationPct,
            inverterReplaceYear: a.inverterReplaceYear ?? 0,
            inverterReplacePhp: a.inverterReplacePhp ?? 0,
            discountPct: f.discountPct,
            years: 25,
          }
        : null;
    const r = savingsInputs
      ? financialModel({
          systemCostPhp: o.totalCentavos / 100,
          year1Kwh: savingsInputs.year1Kwh,
          degradationPct: savingsInputs.degradationPct,
          ratePhpPerKwh: savingsInputs.ratePhpPerKwh,
          exportCreditPhpPerKwh: savingsInputs.exportCreditPhpPerKwh,
          escalationPct: savingsInputs.escalationPct,
          selfUsePct: savingsInputs.selfUsePct,
          omPhpPerYear: savingsInputs.omPhpPerYear,
          inflationPct: savingsInputs.inflationPct,
          inverterReplaceYear: savingsInputs.inverterReplaceYear,
          inverterReplaceCostPhp: savingsInputs.inverterReplacePhp,
          years: savingsInputs.years,
          discountPct: savingsInputs.discountPct,
        })
      : null;
    const amounts = milestoneAmounts(
      o.totalCentavos,
      i.quote.milestones.map((m) => m.pct),
    );
    return {
      position: o.position,
      name: o.name,
      systemType: o.systemType,
      systemLabel: SYSTEM_TYPE_LABEL[o.systemType],
      kwp: o.kwp,
      panelCount: o.panelCount,
      totalCentavos: o.totalCentavos,
      batteryCentavos: o.batteryCentavos,
      vatIncluded: i.quote.vat,
      included: o.lines.map((l) => ({ item: l.item, qty: l.qty, unit: l.unit })),
      milestones: i.quote.milestones.map((m, k) => ({ ...m, amountCentavos: amounts[k]! })),
      layoutSvg: o.layoutSvg,
      energy: e
        ? {
            monthlyKwh: e.monthlyKwh,
            usageMonthlyKwh: e.usage?.monthlyKwh ?? null,
            annualKwh: e.annualKwh,
            coveragePct: used ? Math.round((e.annualKwh / used) * 1000) / 10 : null,
            selfUsePct: selfUse,
          }
        : null,
      savings:
        savingsInputs && r
          ? {
              ...savingsInputs,
              result: {
                year1Php: Math.round(r.year1SavingsPhp),
                paybackYears: r.paybackYears === null ? null : Math.round(r.paybackYears * 10) / 10,
                totalPhp: Math.round(r.totalSavingsPhp),
                irr: r.irr,
              },
            }
          : null,
    };
  });
  return {
    v: 1,
    company: i.company,
    customer: i.customer,
    issuedOn: i.issuedOn,
    validUntil: i.quote.validUntil,
    quoteVersion: i.quote.version,
    options,
    equipment: i.equipment,
    fields: i.quote.fields,
    assumptionsNotIncluded: notIncluded,
    notes: i.quote.notes || null,
  };
}
