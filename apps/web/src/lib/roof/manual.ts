/** Roof estimate from the customer's own measurements, when Google has no data for the roof. */
import { type CalcConfig, panelFit, systemProduction } from '@vserve/calc';
import { z } from 'zod';

export const SLOPES = [
  { value: 'flat', label: 'Flat (concrete deck)', pitchDeg: 0 },
  { value: 'gentle', label: 'Gentle slope', pitchDeg: 15 },
  { value: 'steep', label: 'Steep slope', pitchDeg: 30 },
] as const;
export const FACINGS = [
  { value: '', label: 'Not sure' },
  { value: '0', label: 'North' },
  { value: '45', label: 'North-east' },
  { value: '90', label: 'East' },
  { value: '135', label: 'South-east' },
  { value: '180', label: 'South' },
  { value: '225', label: 'South-west' },
  { value: '270', label: 'West' },
  { value: '315', label: 'North-west' },
] as const;

export const ManualRoofSchema = z.object({
  lengthM: z.number().min(1, 'Enter the roof length in metres.').max(200),
  widthM: z.number().min(1, 'Enter the roof width in metres.').max(200),
  slope: z.enum(['flat', 'gentle', 'steep']),
  azimuthDeg: z.number().min(0).max(359).nullable(),
});
export type ManualRoof = z.infer<typeof ManualRoofSchema>;

/** Same edge setback and gap as a new design (docs/design-studio.md). */
const SETBACK_M = 0.4;
const GAP_M = 0.02;
/** Usual module width; the height follows from the `calc.panelAreaM2` setting. */
const MODULE_WIDTH_M = 1.134;

export function manualEstimate(r: ManualRoof, c: CalcConfig) {
  const pitchDeg = SLOPES.find((s) => s.value === r.slope)!.pitchDeg;
  // Measured along the ground, so the sloped side is a little longer.
  const slopeM = r.widthM / Math.cos((pitchDeg * Math.PI) / 180);
  const fit = panelFit({
    planeWidthM: r.lengthM,
    planeHeightM: slopeM,
    setbackM: SETBACK_M,
    gapM: GAP_M,
    panelWidthM: MODULE_WIDTH_M,
    panelHeightM: c.panelAreaM2 / MODULE_WIDTH_M,
    panelWatts: c.panelWatts,
  });
  const e = systemProduction([
    { kwp: fit.kwp, specificYieldKwhPerKwp: c.yieldKwhPerKwpDay * 365, shadingLossPct: 0 },
  ]);
  return {
    panels: fit.panels,
    kwp: fit.kwp,
    annualKwh: Math.round(e.annualKwh),
    segment: {
      pitchDeg,
      azimuthDeg: r.azimuthDeg,
      areaM2: Math.round(r.lengthM * slopeM * 10) / 10,
      panels: fit.panels,
    },
  };
}
