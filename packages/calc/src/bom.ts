/**
 * Parts list (BOM) for a design (docs/design-studio.md step 7). Equipment comes from the design;
 * mounting, cable, protection and labour come from the company's own rules (owner's decision,
 * 2026-12-21: no platform defaults). Quantities only; prices belong to the quote maker.
 */
import { z } from 'zod';

export const BOM_BASES = [
  'per_panel',
  'per_kwp',
  'per_string',
  'per_mppt',
  'per_inverter',
  'per_battery',
  'per_design',
  'per_dc_metre',
  'per_ac_metre',
] as const;
export const BOM_CATEGORIES = [
  'mounting',
  'cable',
  'protection',
  'earthing',
  'labour',
  'other',
] as const;
export type BomBasis = (typeof BOM_BASES)[number];
export type BomCategory = (typeof BOM_CATEGORIES)[number];

export const BomRuleSchema = z.object({
  id: z.string(),
  item: z.string().min(1).max(120),
  category: z.enum(BOM_CATEGORIES),
  basis: z.enum(BOM_BASES),
  qtyPer: z.number().positive().max(10000),
  /** Null: every roof type. */
  roofType: z.string().nullable(),
  unit: z.string().min(1).max(20),
  roundUp: z.boolean(),
});
export type BomRule = z.infer<typeof BomRuleSchema>;

export interface BomEdits {
  qty: Record<string, number>;
  removed: string[];
  extra: { key: string; item: string; category: BomCategory; qty: number; unit: string }[];
}

export interface BomInput {
  panel: { id: string; label: string } | null;
  panelCount: number;
  kwp: number;
  /** One entry per inverter unit. */
  inverters: { id: string; label: string }[];
  battery: { id: string; label: string } | null;
  stringCount: number;
  mpptCount: number;
  fusedStrings: number;
  fuseRatingA: number | null;
  dcRunM: number | null;
  acRunM: number | null;
  roofType: string | null;
  rules: BomRule[];
  edits: BomEdits;
}

export interface BomLine {
  key: string;
  item: string;
  category: 'equipment' | BomCategory;
  qty: number | null;
  unit: string;
  source: 'design' | 'rule' | 'manual';
  edited: boolean;
  /** Why qty is null. */
  needs?: 'dc_length' | 'ac_length';
}

export interface BomResult {
  lines: BomLine[];
  /** Rule categories with no rule that applies to this design. */
  missing: ('mounting' | 'cable' | 'protection' | 'labour')[];
  notes: 'roof_type_missing'[];
}

const roundQty = (v: number, up: boolean) => (up ? Math.ceil(v - 1e-9) : Math.round(v * 100) / 100);

export function buildBom(i: BomInput): BomResult {
  const lines: BomLine[] = [];
  const add = (l: Omit<BomLine, 'edited'>) => lines.push({ ...l, edited: false });

  if (i.panel && i.panelCount > 0)
    add({
      key: 'panel',
      item: i.panel.label,
      category: 'equipment',
      qty: i.panelCount,
      unit: 'pc',
      source: 'design',
    });
  const invCounts = new Map<string, { label: string; n: number }>();
  for (const inv of i.inverters) {
    const c = invCounts.get(inv.id);
    if (c) c.n++;
    else invCounts.set(inv.id, { label: inv.label, n: 1 });
  }
  for (const [id, c] of invCounts)
    add({
      key: `inverter:${id}`,
      item: c.label,
      category: 'equipment',
      qty: c.n,
      unit: 'pc',
      source: 'design',
    });
  if (i.battery)
    add({
      key: 'battery',
      item: i.battery.label,
      category: 'equipment',
      qty: 1,
      unit: 'pc',
      source: 'design',
    });
  if (i.fusedStrings > 0)
    add({
      key: 'fuse',
      item: `String fuse, ${i.fuseRatingA ?? '?'} A`,
      category: 'protection',
      qty: i.fusedStrings,
      unit: 'pc',
      source: 'design',
    });

  const applies = i.rules.filter((r) => r.roofType === null || r.roofType === i.roofType);
  for (const r of applies) {
    const base: Record<BomBasis, number | null> = {
      per_panel: i.panelCount,
      per_kwp: i.kwp,
      per_string: i.stringCount,
      per_mppt: i.mpptCount,
      per_inverter: i.inverters.length,
      per_battery: i.battery ? 1 : 0,
      per_design: 1,
      per_dc_metre: i.dcRunM,
      per_ac_metre: i.acRunM,
    };
    const n = base[r.basis];
    if (n === 0) continue;
    add({
      key: `rule:${r.id}`,
      item: r.item,
      category: r.category,
      qty: n === null ? null : roundQty(n * r.qtyPer, r.roundUp),
      unit: r.unit,
      source: 'rule',
      ...(n === null
        ? { needs: r.basis === 'per_dc_metre' ? ('dc_length' as const) : ('ac_length' as const) }
        : {}),
    });
  }

  const removed = new Set(i.edits.removed);
  const out = lines
    .filter((l) => !removed.has(l.key))
    .map((l) => {
      const q = i.edits.qty[l.key];
      return q !== undefined && Number.isFinite(q) && q >= 0
        ? { ...l, qty: q, edited: true, needs: undefined }
        : l;
    })
    .map(({ needs, ...l }) => (needs ? { ...l, needs } : l));
  for (const x of i.edits.extra)
    out.push({
      key: x.key,
      item: x.item,
      category: x.category,
      qty: x.qty,
      unit: x.unit,
      source: 'manual',
      edited: true,
    });

  const has = new Set(applies.map((r) => r.category));
  return {
    lines: out,
    missing: (['mounting', 'cable', 'protection', 'labour'] as const).filter((c) => !has.has(c)),
    notes: i.roofType === null ? ['roof_type_missing'] : [],
  };
}
