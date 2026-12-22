/**
 * Category spec schemas for the equipment catalogue (docs/marketplace.md). The design studio and the
 * marketplace read the same records: a panel, inverter or battery can be used in a design only when
 * its electrical specs are complete (`designReady`). The database checks the same fields
 * (valid_panel_specs, valid_inverter_specs, valid_battery_specs).
 */
import { z } from 'zod';

export const CATEGORIES = {
  panel: 'Solar panels',
  inverter: 'Inverters',
  battery: 'Batteries',
  mounting: 'Mounting',
  cable: 'Cables',
  protection: 'Protection',
  kit: 'Kits',
  accessory: 'Accessories',
} as const;
export type Category = keyof typeof CATEGORIES;
export const DESIGN_CATEGORIES = ['panel', 'inverter', 'battery'] as const;
export type DesignCategory = (typeof DESIGN_CATEGORIES)[number];
export const isDesignCategory = (c: string): c is DesignCategory =>
  (DESIGN_CATEGORIES as readonly string[]).includes(c);

// ---------------------------------------------------------------- design (electrical) specs
export const PanelSpecsSchema = z.object({
  watts: z.number().min(50).max(1000),
  width_m: z.number().min(0.3).max(2),
  height_m: z.number().min(0.5).max(3),
  voc_v: z.number().positive(),
  isc_a: z.number().positive(),
  vmp_v: z.number().positive(),
  imp_a: z.number().positive(),
  temp_coeff_pmax_pct: z.number().negative(),
  temp_coeff_voc_pct: z.number().negative(),
  max_system_voltage_v: z.number().positive(),
  max_series_fuse_a: z.number().positive(),
});
export type PanelSpecs = z.infer<typeof PanelSpecsSchema>;

export const InverterSpecsSchema = z
  .object({
    type: z.enum(['grid_tied', 'hybrid']),
    ac_kw: z.number().min(0.5).max(250),
    phases: z.union([z.literal(1), z.literal(3)]),
    ac_voltage_v: z.number().min(100).max(1000),
    max_dc_v: z.number().positive().max(1500),
    mppt_count: z.number().int().min(1).max(20),
    mppt_low_v: z.number().positive(),
    mppt_high_v: z.number().positive(),
    max_isc_per_mppt_a: z.number().positive(),
    strings_per_mppt: z.number().int().min(1).max(10),
  })
  .refine((s) => s.mppt_low_v < s.mppt_high_v && s.mppt_high_v <= s.max_dc_v);
export type InverterSpecs = z.infer<typeof InverterSpecsSchema>;

export const BatterySpecsSchema = z.object({
  usable_kwh: z.number().min(0.5).max(1000),
  nominal_v: z.number().min(12).max(1500),
  max_discharge_kw: z.number().positive(),
});
export type BatterySpecs = z.infer<typeof BatterySpecsSchema>;

// ---------------------------------------------------------------- shop-only extras (optional)
const opt = (s: z.ZodNumber) => s.optional();
export const PanelExtrasSchema = z.object({
  efficiency_pct: opt(z.number().min(5).max(40)),
  weight_kg: opt(z.number().positive().max(100)),
  product_warranty_years: opt(z.number().min(0).max(40)),
  performance_warranty_years: opt(z.number().min(0).max(40)),
});
export const InverterExtrasSchema = z.object({
  battery_voltage: z.enum(['low', 'high']).optional(),
  product_warranty_years: opt(z.number().min(0).max(40)),
});
export const BatteryExtrasSchema = z.object({
  chemistry: z.enum(['lfp', 'nmc', 'lead_acid', 'other']).optional(),
  nominal_kwh: opt(z.number().min(0.5).max(1000)),
  cycles: opt(z.number().int().min(100).max(30000)),
  product_warranty_years: opt(z.number().min(0).max(40)),
});

// ---------------------------------------------------------------- other categories
export const MountingSpecsSchema = z.object({
  roof_type: z.enum(['metal', 'tile', 'concrete', 'ground', 'any']),
  material: z.string().trim().min(2).max(60),
  length_m: opt(z.number().positive().max(20)),
});
export const CableSpecsSchema = z.object({
  type: z.enum(['pv_dc', 'ac', 'battery', 'earthing']),
  size_mm2: z.number().positive().max(500),
  length_m: opt(z.number().positive().max(10000)),
});
export const ProtectionSpecsSchema = z.object({
  type: z.enum(['dc_breaker', 'ac_breaker', 'fuse', 'spd', 'isolator', 'rcd']),
  rating_a: z.number().positive().max(5000),
  voltage_v: z.number().positive().max(1500),
});
export const KitSpecsSchema = z.object({
  kwp: z.number().positive().max(1000),
  contents: z.string().trim().min(5).max(1000),
});
export const AccessorySpecsSchema = z.object({
  description: z.string().trim().min(3).max(500),
});

const SCHEMAS = {
  panel: PanelSpecsSchema.merge(PanelExtrasSchema),
  inverter: InverterSpecsSchema,
  battery: BatterySpecsSchema.merge(BatteryExtrasSchema),
  mounting: MountingSpecsSchema,
  cable: CableSpecsSchema,
  protection: ProtectionSpecsSchema,
  kit: KitSpecsSchema,
  accessory: AccessorySpecsSchema,
} satisfies Record<Category, z.ZodTypeAny>;

/** Checks a product's specs for its category (shop listing). */
export function parseSpecs(category: Category, specs: unknown) {
  return SCHEMAS[category].safeParse(specs);
}

/**
 * Whether a product can be used in a design: panels, inverters and batteries with every electrical
 * value present and valid. Everything else (mounting, cables, kits…) is never design-ready.
 */
export function designReady(category: string, specs: unknown): boolean {
  if (category === 'panel') {
    const r = PanelSpecsSchema.safeParse(specs);
    return r.success && r.data.voc_v > r.data.vmp_v && r.data.isc_a > r.data.imp_a;
  }
  if (category === 'inverter') return InverterSpecsSchema.safeParse(specs).success;
  if (category === 'battery') return BatterySpecsSchema.safeParse(specs).success;
  return false;
}

/** Spec lines for product pages: label and display value, in a fixed order per category. */
const LABELS: Record<string, [string, string?]> = {
  watts: ['Power', 'W'],
  efficiency_pct: ['Efficiency', '%'],
  voc_v: ['Voc', 'V'],
  vmp_v: ['Vmp', 'V'],
  isc_a: ['Isc', 'A'],
  imp_a: ['Imp', 'A'],
  temp_coeff_pmax_pct: ['Temp. coefficient Pmax', '%/°C'],
  temp_coeff_voc_pct: ['Temp. coefficient Voc', '%/°C'],
  max_system_voltage_v: ['Max system voltage', 'V'],
  max_series_fuse_a: ['Max series fuse', 'A'],
  width_m: ['Width', 'm'],
  height_m: ['Height', 'm'],
  weight_kg: ['Weight', 'kg'],
  product_warranty_years: ['Product warranty', 'years'],
  performance_warranty_years: ['Performance warranty', 'years'],
  type: ['Type'],
  ac_kw: ['AC power', 'kW'],
  phases: ['Phases'],
  ac_voltage_v: ['AC voltage', 'V'],
  max_dc_v: ['Max DC voltage', 'V'],
  mppt_count: ['MPPTs'],
  mppt_low_v: ['MPPT range from', 'V'],
  mppt_high_v: ['MPPT range to', 'V'],
  max_isc_per_mppt_a: ['Max input current per MPPT', 'A'],
  strings_per_mppt: ['Strings per MPPT'],
  battery_voltage: ['Battery voltage'],
  chemistry: ['Chemistry'],
  usable_kwh: ['Usable energy', 'kWh'],
  nominal_kwh: ['Nominal energy', 'kWh'],
  nominal_v: ['Nominal voltage', 'V'],
  max_discharge_kw: ['Max discharge', 'kW'],
  cycles: ['Cycle life', 'cycles'],
  roof_type: ['Roof type'],
  material: ['Material'],
  length_m: ['Length', 'm'],
  size_mm2: ['Size', 'mm²'],
  rating_a: ['Rating', 'A'],
  voltage_v: ['Voltage', 'V'],
  kwp: ['System size', 'kWp'],
  contents: ['Contents'],
  description: ['Description'],
};
const WORDS: Record<string, string> = {
  grid_tied: 'Grid-tied',
  hybrid: 'Hybrid',
  lfp: 'LiFePO4 (LFP)',
  nmc: 'NMC',
  lead_acid: 'Lead-acid',
  low: 'Low voltage',
  high: 'High voltage',
  pv_dc: 'PV (DC)',
  ac: 'AC',
  earthing: 'Earthing',
  dc_breaker: 'DC breaker',
  ac_breaker: 'AC breaker',
  fuse: 'Fuse',
  spd: 'Surge protection (SPD)',
  isolator: 'Isolator',
  rcd: 'RCD',
  metal: 'Metal roof',
  tile: 'Tile roof',
  concrete: 'Concrete roof',
  ground: 'Ground mount',
  any: 'Any roof',
};
export function specLines(specs: Record<string, unknown>): { label: string; value: string }[] {
  return Object.keys(LABELS)
    .filter((k) => specs[k] !== undefined && specs[k] !== null && specs[k] !== '')
    .map((k) => {
      const [label, unit] = LABELS[k]!;
      const v = specs[k];
      const text = typeof v === 'string' ? (WORDS[v] ?? v) : String(v);
      return { label, value: unit ? `${text} ${unit}` : text };
    });
}
