/** Turns studio content and catalogue items into the calculator's electrical input. No I/O. */
import {
  type ElectricalDesignInput,
  type ElectricalDesignResult,
  type ElectricalWarning,
  electricalDesign,
  type InverterSpec,
} from '@vserve/calc';
import type { BatteryProduct, Content, Equipment, InverterProduct, PanelProduct } from './content';

export function inverterSpec(p: InverterProduct): InverterSpec {
  const s = p.specs;
  return {
    id: p.id,
    type: s.type,
    acKw: s.ac_kw,
    phases: s.phases,
    acVoltageV: s.ac_voltage_v,
    maxDcV: s.max_dc_v,
    mpptCount: s.mppt_count,
    mpptLowV: s.mppt_low_v,
    mpptHighV: s.mppt_high_v,
    maxIscPerMpptA: s.max_isc_per_mppt_a,
    stringsPerMppt: s.strings_per_mppt,
  };
}

export function panelSpec(p: PanelProduct) {
  const s = p.specs;
  return {
    watts: s.watts,
    vocV: s.voc_v,
    vmpV: s.vmp_v,
    iscA: s.isc_a,
    impA: s.imp_a,
    tempCoeffVocPct: s.temp_coeff_voc_pct,
    tempCoeffPmaxPct: s.temp_coeff_pmax_pct,
    maxSystemVoltageV: s.max_system_voltage_v,
    maxSeriesFuseA: s.max_series_fuse_a,
  };
}

/** Panels on planes that still exist. */
export const layoutPanelCount = (c: Content) => {
  const ids = new Set(c.roofPlanes.map((p) => p.id));
  return c.panels.filter((p) => ids.has(p.planeId)).length;
};

export interface Resolved {
  panel: PanelProduct;
  inverters: InverterProduct[];
  battery: BatteryProduct | null;
  input: ElectricalDesignInput;
}

/** Null when no panel model is chosen. Unknown inverter or battery ids are dropped. */
export function resolveElectrical(c: Content, eq: Equipment): Resolved | null {
  const panel = eq.panels.find((p) => p.id === c.panelModelId);
  if (!panel) return null;
  const e = c.electrical;
  const inverters = e.inverterIds
    .map((id) => eq.inverters.find((x) => x.id === id))
    .filter((x): x is InverterProduct => !!x);
  const battery = e.batteryId ? (eq.batteries.find((b) => b.id === e.batteryId) ?? null) : null;
  return {
    panel,
    inverters,
    battery,
    input: {
      panel: panelSpec(panel),
      layoutPanels: layoutPanelCount(c),
      inverters: inverters.map(inverterSpec),
      battery: battery
        ? { usableKwh: battery.specs.usable_kwh, nominalV: battery.specs.nominal_v }
        : null,
      strings: e.strings,
      tMinC: e.tMinC,
      tHotC: e.tHotC,
      dcRun: e.dcRun,
      acRun: e.acRun,
      dropTargetDcPct: e.dropTargetDcPct,
      dropTargetAcPct: e.dropTargetAcPct,
    },
  };
}

export function checkElectrical(c: Content, eq: Equipment): ElectricalDesignResult | null {
  const r = resolveElectrical(c, eq);
  return r ? electricalDesign(r.input) : null;
}

/** Warnings that still block "Ready for quote" (no override with a 10+ character reason). */
export function openWarnings(warnings: ElectricalWarning[], c: Content): ElectricalWarning[] {
  const ok = new Set(
    c.electrical.overrides.filter((o) => o.reason.trim().length >= 10).map((o) => o.key),
  );
  return warnings.filter((w) => !ok.has(w.key));
}

const n1 = (v: unknown) => (typeof v === 'number' ? v.toFixed(1) : '?');
const n0 = (v: unknown) => (typeof v === 'number' ? String(Math.round(v)) : '?');

/** Plain-English text for a warning. `where` names the inverter and MPPT for string warnings. */
export function warningText(w: ElectricalWarning): string {
  const [, inv, mppt] = w.key.split(':');
  const where = inv !== undefined ? `Inverter ${Number(inv) + 1}, MPPT ${Number(mppt) + 1}: ` : '';
  const d = w.data;
  switch (w.code) {
    case 'no_inverter':
      return 'Choose an inverter.';
    case 'missing_temperatures':
      return 'Enter the site’s lowest air temperature and hottest cell temperature.';
    case 'missing_dc_run':
      return 'Enter the DC cable length, size and voltage-drop target.';
    case 'missing_ac_run':
      return 'Enter the AC cable length, size and voltage-drop target.';
    case 'no_such_mppt':
      return `${where}this inverter has no such MPPT.`;
    case 'mppt_repeated':
      return `${where}this MPPT is listed twice.`;
    case 'string_too_long':
      return `${where}${n0(d.n)} panels in series is too many (at most ${n0(d.max)} on a cold morning).`;
    case 'string_too_short':
      return `${where}${n0(d.n)} panels in series is too few (at least ${n0(d.min)} on a hot day).`;
    case 'string_sizing_impossible':
      return `${where}no string length fits this panel and inverter at these temperatures.`;
    case 'panel_voltage_rating':
      return `${where}string voltage ${n0(d.vocColdV)} V is above the panel’s ${n0(d.ratingV)} V rating.`;
    case 'mppt_inputs':
      return `${where}${n0(d.parallel)} strings, but the MPPT takes ${n0(d.max)}.`;
    case 'mppt_current':
      return `${where}short-circuit current ${n1(d.iscA)} A is above the MPPT’s ${n1(d.maxA)} A.`;
    case 'fuse_over_module_max':
      return `${where}the ${n0(d.ratingA)} A string fuse is above the panel’s ${n0(d.moduleMaxA)} A maximum.`;
    case 'panels_unassigned':
      return `Strings hold ${n0(d.assigned)} panels, but the layout has ${n0(d.layout)}.`;
    case 'ratio_undersized':
      return `DC/AC ratio ${Number(d.ratio).toFixed(2)}: the inverter is bigger than the array needs.`;
    case 'ratio_clipping':
      return `DC/AC ratio ${Number(d.ratio).toFixed(2)}: the inverter will cut off some midday power.`;
    case 'dc_drop':
      return `DC voltage drop ${n1(d.worstPct)}% is over the target${d.suggestedMm2 ? `; use ${d.suggestedMm2} mm²` : ''}.`;
    case 'ac_drop':
      return `AC voltage drop ${n1(d.pct)}% is over the target${d.suggestedMm2 ? `; use ${d.suggestedMm2} mm²` : ''}.`;
    case 'battery_needs_hybrid':
      return 'A battery needs a hybrid inverter.';
  }
}
