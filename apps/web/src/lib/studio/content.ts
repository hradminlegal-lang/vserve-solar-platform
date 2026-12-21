/** Design content saved by the studio, checked with zod on the server. */
import { z } from 'zod';

const Pt = z.object({
  x: z.number().finite().min(-2000).max(2000),
  y: z.number().finite().min(-2000).max(2000),
});
export const PlaneSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(60).default(''),
  polygon: z.array(Pt).min(3).max(60),
  pitchDeg: z.number().min(0).max(70),
  azimuthDeg: z.number().min(0).max(360),
  setbacks: z.object({ edgeM: z.number().min(0).max(3), ridgeM: z.number().min(0).max(3) }),
  orientation: z.enum(['auto', 'portrait', 'landscape']),
  source: z.enum(['manual', 'solar_api']).default('manual'),
});
export const ObstructionSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(['obstruction', 'keepout']),
  label: z.string().max(60).default(''),
  polygon: z.array(Pt).min(3).max(60),
  heightM: z.number().min(0).max(100),
});
export const PlacedSchema = z.object({
  planeId: z.string().min(1).max(40),
  x: z.number().finite(),
  y: z.number().finite(),
  orientation: z.enum(['portrait', 'landscape']),
});
const Run = z.object({
  lengthM: z.number().min(0).max(1000),
  areaMm2: z.number().positive().max(500),
});
export const OverrideSchema = z.object({
  key: z.string().min(1).max(80),
  reason: z.string().max(500),
  by: z.string().max(120),
  at: z.string().max(40),
});
export const ElectricalSchema = z.object({
  /** One entry per inverter unit (the same model can appear twice). */
  inverterIds: z.array(z.string().uuid()).max(10),
  batteryId: z.string().uuid().nullable(),
  strings: z
    .array(
      z.object({
        inverter: z.number().int().min(0).max(9),
        mppt: z.number().int().min(0).max(19),
        panelsInSeries: z.number().int().min(1).max(60),
        parallel: z.number().int().min(1).max(10),
      }),
    )
    .max(100),
  tMinC: z.number().min(-20).max(40).nullable(),
  tHotC: z.number().min(25).max(100).nullable(),
  dcRun: Run.nullable(),
  acRun: Run.nullable(),
  dropTargetDcPct: z.number().positive().max(10).nullable(),
  dropTargetAcPct: z.number().positive().max(10).nullable(),
  overrides: z.array(OverrideSchema).max(100),
});
export type Electrical = z.infer<typeof ElectricalSchema>;
export type Override = z.infer<typeof OverrideSchema>;
export const emptyElectrical = (): Electrical => ({
  inverterIds: [],
  batteryId: null,
  strings: [],
  tMinC: null,
  tHotC: null,
  dcRun: null,
  acRun: null,
  dropTargetDcPct: null,
  dropTargetAcPct: null,
  overrides: [],
});

export const ROOF_TYPES = ['metal', 'tile', 'concrete', 'asphalt', 'other'] as const;
export const ROOF_TYPE_LABEL: Record<(typeof ROOF_TYPES)[number], string> = {
  metal: 'Metal sheet',
  tile: 'Tile',
  concrete: 'Concrete slab',
  asphalt: 'Asphalt shingle',
  other: 'Other',
};
const BomCategoryEnum = z.enum(['mounting', 'cable', 'protection', 'earthing', 'labour', 'other']);
export const PartsSchema = z.object({
  roofType: z.enum(ROOF_TYPES).nullable(),
  /** Hand edits to the parts list, kept until the line disappears. */
  qty: z.record(z.string().max(80), z.number().min(0).max(100000)),
  removed: z.array(z.string().max(80)).max(300),
  extra: z
    .array(
      z.object({
        key: z.string().max(80),
        item: z.string().min(1).max(120),
        category: BomCategoryEnum,
        qty: z.number().min(0).max(100000),
        unit: z.string().min(1).max(20),
      }),
    )
    .max(100),
});
export type Parts = z.infer<typeof PartsSchema>;
export const emptyParts = (): Parts => ({ roofType: null, qty: {}, removed: [], extra: [] });

export const ContentSchema = z.object({
  roofPlanes: z.array(PlaneSchema).max(40),
  obstructions: z.array(ObstructionSchema).max(200),
  panelModelId: z.string().uuid().nullable(),
  panels: z.array(PlacedSchema).max(2000),
  gapM: z.number().min(0).max(0.5),
  electrical: ElectricalSchema.default(emptyElectrical),
  parts: PartsSchema.default(emptyParts),
});
export type Content = z.infer<typeof ContentSchema>;
export type Plane = z.infer<typeof PlaneSchema>;
export type Obstruction = z.infer<typeof ObstructionSchema>;

export const emptyContent = (gapM: number): Content => ({
  roofPlanes: [],
  obstructions: [],
  panelModelId: null,
  panels: [],
  gapM,
  electrical: emptyElectrical(),
  parts: emptyParts(),
});

/** Reads stored content, falling back to empty for anything unreadable. */
export function readContent(raw: unknown, gapM: number): Content {
  const r = ContentSchema.safeParse(raw);
  return r.success ? r.data : emptyContent(gapM);
}

export interface PanelProduct {
  id: string;
  companyId: string | null;
  brand: string;
  model: string;
  watts: number;
  widthM: number;
  heightM: number;
  /** Full datasheet values (always present for saved models). */
  specs: PanelSpecs;
  datasheetUrl?: string | null;
}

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

export interface EquipmentItem<S> {
  id: string;
  companyId: string | null;
  brand: string;
  model: string;
  specs: S;
  datasheetUrl?: string | null;
}
export type InverterProduct = EquipmentItem<InverterSpecs>;
export type BatteryProduct = EquipmentItem<BatterySpecs>;
export interface Equipment {
  panels: PanelProduct[];
  inverters: InverterProduct[];
  batteries: BatteryProduct[];
}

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
