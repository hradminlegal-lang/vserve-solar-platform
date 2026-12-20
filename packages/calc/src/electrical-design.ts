/**
 * Electrical checks for a design (docs/design-studio.md step 6), built on the engineering functions
 * in electrical.ts. Every result is a design aid: a licensed engineer confirms it.
 *
 * Strings are described per MPPT: `parallel` strings of `panelsInSeries` panels each (all strings on
 * one MPPT have the same length). Site inputs that have no agreed default (design temperatures,
 * cable runs, voltage-drop targets) are entered per design; when missing, a warning asks for them.
 */
import { z } from 'zod';
import { inverterRatio, stringFuse, stringSizing, voltageDrop } from './electrical';

export const ElectricalPanelSchema = z.object({
  watts: z.number().positive(),
  vocV: z.number().positive(),
  vmpV: z.number().positive(),
  iscA: z.number().positive(),
  impA: z.number().positive(),
  tempCoeffVocPct: z.number(),
  tempCoeffPmaxPct: z.number(),
  maxSystemVoltageV: z.number().positive(),
  maxSeriesFuseA: z.number().positive(),
});
export const InverterSpecSchema = z.object({
  id: z.string(),
  type: z.enum(['grid_tied', 'hybrid']),
  acKw: z.number().positive(),
  phases: z.union([z.literal(1), z.literal(3)]),
  acVoltageV: z.number().positive(),
  maxDcV: z.number().positive(),
  mpptCount: z.number().int().min(1).max(20),
  mpptLowV: z.number().positive(),
  mpptHighV: z.number().positive(),
  maxIscPerMpptA: z.number().positive(),
  stringsPerMppt: z.number().int().min(1).max(10),
});
export const StringGroupSchema = z.object({
  inverter: z.number().int().min(0),
  mppt: z.number().int().min(0),
  panelsInSeries: z.number().int().min(1).max(60),
  parallel: z.number().int().min(1).max(10),
});
const Run = z.object({ lengthM: z.number().min(0).max(1000), areaMm2: z.number().positive() });
export const ElectricalDesignInputSchema = z.object({
  panel: ElectricalPanelSchema,
  layoutPanels: z.number().int().min(0),
  inverters: z.array(InverterSpecSchema).max(10),
  battery: z
    .object({ usableKwh: z.number().positive(), nominalV: z.number().positive() })
    .nullable(),
  strings: z.array(StringGroupSchema).max(100),
  tMinC: z.number().min(-20).max(40).nullable(),
  tHotC: z.number().min(25).max(100).nullable(),
  dcRun: Run.nullable(),
  acRun: Run.nullable(),
  dropTargetDcPct: z.number().positive().max(10).nullable(),
  dropTargetAcPct: z.number().positive().max(10).nullable(),
});
export type ElectricalPanel = z.infer<typeof ElectricalPanelSchema>;
export type InverterSpec = z.infer<typeof InverterSpecSchema>;
export type StringGroup = z.infer<typeof StringGroupSchema>;
export type ElectricalDesignInput = z.infer<typeof ElectricalDesignInputSchema>;

export type ElectricalWarningCode =
  | 'no_inverter'
  | 'missing_temperatures'
  | 'missing_dc_run'
  | 'missing_ac_run'
  | 'no_such_mppt'
  | 'mppt_repeated'
  | 'string_too_long'
  | 'string_too_short'
  | 'string_sizing_impossible'
  | 'panel_voltage_rating'
  | 'mppt_inputs'
  | 'mppt_current'
  | 'fuse_over_module_max'
  | 'panels_unassigned'
  | 'ratio_undersized'
  | 'ratio_clipping'
  | 'dc_drop'
  | 'ac_drop'
  | 'battery_needs_hybrid';

export interface ElectricalWarning {
  code: ElectricalWarningCode;
  /** Stable id for overrides: the code, plus inverter:mppt for string warnings. */
  key: string;
  data: Record<string, number | string | null>;
}

export interface MpptResult extends StringGroup {
  minPanels: number | null;
  maxPanels: number | null;
  vocColdV: number | null;
  vmpHotV: number | null;
  iscA: number;
  dcDropPct: number | null;
  fuse: { required: boolean; ratingA: number | null };
}

export interface ElectricalDesignResult {
  arrayKwp: number;
  acKw: number;
  ratio: number | null;
  assignedPanels: number;
  maxDcVoltageV: number | null;
  acCurrentA: number | null;
  mppts: MpptResult[];
  warnings: ElectricalWarning[];
}

function sizing(p: ElectricalPanel, inv: InverterSpec, tMin: number, tHot: number) {
  return stringSizing({
    voc: p.vocV,
    vmp: p.vmpV,
    vocCoeffPct: p.tempCoeffVocPct,
    pmaxCoeffPct: p.tempCoeffPmaxPct,
    tMin,
    tHot,
    inverterMaxV: inv.maxDcV,
    mpptLow: inv.mpptLowV,
    mpptHigh: inv.mpptHighV,
    isc: p.iscA,
    inverterMaxIsc: inv.maxIscPerMpptA,
  });
}

/** AC current of the inverters together, at the first inverter's voltage and phases. */
function acCurrent(invs: InverterSpec[]): number | null {
  const first = invs[0];
  if (!first) return null;
  const kw = invs.reduce((a, i) => a + i.acKw, 0);
  return (kw * 1000) / (first.acVoltageV * (first.phases === 3 ? Math.sqrt(3) : 1));
}

/** Checks a design's inverters, strings and cable runs and lists what needs fixing. */
export function electricalDesign(i: ElectricalDesignInput): ElectricalDesignResult {
  const p = i.panel;
  const warnings: ElectricalWarning[] = [];
  const warn = (
    code: ElectricalWarningCode,
    data: ElectricalWarning['data'] = {},
    at?: StringGroup,
  ) => warnings.push({ code, key: at ? `${code}:${at.inverter}:${at.mppt}` : code, data });

  const arrayKwp = (i.layoutPanels * p.watts) / 1000;
  const acKw = i.inverters.reduce((a, x) => a + x.acKw, 0);
  const temps = i.tMinC !== null && i.tHotC !== null;
  if (i.inverters.length === 0) warn('no_inverter');
  if (!temps) warn('missing_temperatures');
  if (!i.dcRun || i.dropTargetDcPct === null) warn('missing_dc_run');
  if (!i.acRun || i.dropTargetAcPct === null) warn('missing_ac_run');

  const seen = new Set<string>();
  const mppts: MpptResult[] = [];
  for (const g of i.strings) {
    const inv = i.inverters[g.inverter];
    if (!inv || g.mppt >= inv.mpptCount) {
      warn('no_such_mppt', {}, g);
      continue;
    }
    const id = `${g.inverter}:${g.mppt}`;
    if (seen.has(id)) warn('mppt_repeated', {}, g);
    seen.add(id);

    const s = temps ? sizing(p, inv, i.tMinC!, i.tHotC!) : null;
    const iscA = p.iscA * g.parallel;
    const vocColdV = s ? s.vocCold * g.panelsInSeries : null;
    if (s) {
      if (!s.valid) warn('string_sizing_impossible', { min: s.minPanels, max: s.maxPanels }, g);
      else if (g.panelsInSeries > s.maxPanels)
        warn('string_too_long', { max: s.maxPanels, n: g.panelsInSeries }, g);
      else if (g.panelsInSeries < s.minPanels)
        warn('string_too_short', { min: s.minPanels, n: g.panelsInSeries }, g);
      if (vocColdV! > p.maxSystemVoltageV)
        warn('panel_voltage_rating', { vocColdV: vocColdV!, ratingV: p.maxSystemVoltageV }, g);
    }
    if (g.parallel > inv.stringsPerMppt)
      warn('mppt_inputs', { parallel: g.parallel, max: inv.stringsPerMppt }, g);
    if (iscA > inv.maxIscPerMpptA) warn('mppt_current', { iscA, maxA: inv.maxIscPerMpptA }, g);

    const f = stringFuse({
      isc: p.iscA,
      parallelStrings: g.parallel,
      moduleMaxSeriesFuseA: p.maxSeriesFuseA,
    });
    if (f.fuseRequired && !f.withinModuleMax)
      warn('fuse_over_module_max', { ratingA: f.suggestedFuseA, moduleMaxA: p.maxSeriesFuseA }, g);

    const dc =
      i.dcRun && i.dropTargetDcPct !== null
        ? voltageDrop({
            voltage: p.vmpV * g.panelsInSeries,
            currentA: p.impA * g.parallel,
            lengthM: i.dcRun.lengthM,
            areaMm2: i.dcRun.areaMm2,
            conductor: 'copper',
            targetPct: i.dropTargetDcPct,
          })
        : null;
    mppts.push({
      ...g,
      minPanels: s?.minPanels ?? null,
      maxPanels: s?.maxPanels ?? null,
      vocColdV,
      vmpHotV: s ? s.vmpHot * g.panelsInSeries : null,
      iscA,
      dcDropPct: dc?.dropPct ?? null,
      fuse: { required: f.fuseRequired, ratingA: f.fuseRequired ? f.suggestedFuseA : null },
    });
    if (dc && !dc.ok) {
      const prev = warnings.find((w) => w.code === 'dc_drop');
      if (!prev) warn('dc_drop', { worstPct: dc.dropPct, suggestedMm2: dc.minSizeMm2 });
      else if (dc.dropPct > Number(prev.data.worstPct)) {
        prev.data.worstPct = dc.dropPct;
        const a = prev.data.suggestedMm2;
        prev.data.suggestedMm2 =
          a === null || dc.minSizeMm2 === null ? null : Math.max(Number(a), dc.minSizeMm2);
      }
    }
  }

  const assignedPanels = i.strings.reduce((a, g) => a + g.panelsInSeries * g.parallel, 0);
  if (i.inverters.length && assignedPanels !== i.layoutPanels)
    warn('panels_unassigned', { layout: i.layoutPanels, assigned: assignedPanels });

  const ratio = inverterRatio({ arrayKwp, inverterAcKw: acKw });
  if (i.inverters.length && ratio.flag === 'undersized_array')
    warn('ratio_undersized', { ratio: ratio.ratio });
  if (i.inverters.length && ratio.flag === 'clipping_risk')
    warn('ratio_clipping', { ratio: ratio.ratio });

  const acCurrentA = acCurrent(i.inverters);
  if (acCurrentA !== null && i.acRun && i.dropTargetAcPct !== null) {
    const ac = voltageDrop({
      voltage: i.inverters[0]!.acVoltageV,
      currentA: acCurrentA,
      lengthM: i.acRun.lengthM,
      areaMm2: i.acRun.areaMm2,
      conductor: 'copper',
      targetPct: i.dropTargetAcPct,
    });
    if (!ac.ok) warn('ac_drop', { pct: ac.dropPct, suggestedMm2: ac.minSizeMm2 });
  }

  if (i.battery && !i.inverters.some((x) => x.type === 'hybrid')) warn('battery_needs_hybrid');

  const volts = mppts.map((m) => m.vocColdV).filter((v): v is number => v !== null);
  return {
    arrayKwp,
    acKw,
    ratio: ratio.ratio,
    assignedPanels,
    maxDcVoltageV: volts.length ? Math.max(...volts) : null,
    acCurrentA,
    mppts,
    warnings,
  };
}

/**
 * A starting string layout for one inverter: the same string length on every MPPT used, as many
 * MPPTs as possible, then as few parallel strings as possible. Empty when nothing fits.
 */
export function suggestStrings(i: {
  panel: ElectricalPanel;
  inverter: InverterSpec;
  inverterIndex: number;
  panels: number;
  tMinC: number | null;
  tHotC: number | null;
}): StringGroup[] {
  if (i.tMinC === null || i.tHotC === null || i.panels <= 0) return [];
  const s = sizing(i.panel, i.inverter, i.tMinC, i.tHotC);
  if (!s.valid) return [];
  for (let k = i.inverter.mpptCount; k >= 1; k--)
    for (let par = 1; par <= i.inverter.stringsPerMppt; par++) {
      const strings = k * par;
      if (i.panels % strings !== 0) continue;
      const n = i.panels / strings;
      if (n < s.minPanels || n > s.maxPanels) continue;
      if (i.panel.iscA * par > i.inverter.maxIscPerMpptA) continue;
      return Array.from({ length: k }, (_, mppt) => ({
        inverter: i.inverterIndex,
        mppt,
        panelsInSeries: n,
        parallel: par,
      }));
    }
  return [];
}
