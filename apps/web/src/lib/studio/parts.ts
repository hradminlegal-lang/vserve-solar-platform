/** Builds the calculator's parts-list input from studio content. No I/O. */
import { type BomInput, type BomResult, type BomRule, buildBom } from '@vserve/calc';
import type { Content, Equipment } from './content';
import { checkElectrical, layoutPanelCount, resolveElectrical } from './electrical';

export function bomInput(c: Content, eq: Equipment, rules: BomRule[]): BomInput {
  const r = resolveElectrical(c, eq);
  const check = checkElectrical(c, eq);
  const fused = check?.mppts.filter((m) => m.fuse.required) ?? [];
  const panelCount = layoutPanelCount(c);
  return {
    panel: r
      ? { id: r.panel.id, label: `${r.panel.brand} ${r.panel.model} (${r.panel.watts} W)` }
      : null,
    panelCount,
    kwp: r ? (panelCount * r.panel.watts) / 1000 : 0,
    inverters: (r?.inverters ?? []).map((i) => ({
      id: i.id,
      label: `${i.brand} ${i.model} (${i.specs.ac_kw} kW)`,
    })),
    battery: r?.battery
      ? {
          id: r.battery.id,
          label: `${r.battery.brand} ${r.battery.model} (${r.battery.specs.usable_kwh} kWh)`,
        }
      : null,
    stringCount: c.electrical.strings.reduce((a, s) => a + s.parallel, 0),
    mpptCount: c.electrical.strings.length,
    fusedStrings: fused.reduce((a, m) => a + m.parallel, 0),
    fuseRatingA: fused.length ? Math.max(...fused.map((m) => m.fuse.ratingA ?? 0)) || null : null,
    dcRunM: c.electrical.dcRun?.lengthM ?? null,
    acRunM: c.electrical.acRun?.lengthM ?? null,
    roofType: c.parts.roofType,
    rules,
    edits: { qty: c.parts.qty, removed: c.parts.removed, extra: c.parts.extra },
  };
}

export const partsList = (c: Content, eq: Equipment, rules: BomRule[]): BomResult =>
  buildBom(bomInput(c, eq, rules));
