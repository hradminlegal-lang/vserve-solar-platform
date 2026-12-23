export interface RoofView {
  id: string | null;
  source: 'solar_api' | 'manual';
  panels: number;
  panelWatts: number;
  kwp: number;
  annualKwh: number;
  bestSide: string;
  sourceLine: string;
  /** What the yearly number assumes. */
  assumption: string;
  /** Year of the satellite photo when it is over 2 years old: newer houses are missing or wrong. */
  oldPhotoYear: number | null;
  outlines: [number, number][][];
  left: number | null;
}

export type RoofState =
  | { status: 'idle' }
  | { status: 'signin' }
  | { status: 'error'; message: string }
  | { status: 'not_found'; message: string }
  | { status: 'ok'; view: RoofView };

const SIDES = [
  'North',
  'North-east',
  'East',
  'South-east',
  'South',
  'South-west',
  'West',
  'North-west',
];

export function sideLabel(pitchDeg: number, azimuthDeg: number | null): string {
  if (pitchDeg < 5) return 'Nearly flat';
  if (azimuthDeg === null) return `Sloped, about ${Math.round(pitchDeg)}°`;
  return `${SIDES[Math.round((((azimuthDeg % 360) + 360) % 360) / 45) % 8]}, ${Math.round(pitchDeg)}°`;
}

export const coverage = (annualKwh: number, monthlyKwh: number | null) =>
  monthlyKwh && monthlyKwh > 0 ? Math.round((annualKwh / (monthlyKwh * 12)) * 100) : null;

export const oldPhotoYear = (imageryDate: string | null, now: Date) =>
  imageryDate && now.getTime() - Date.parse(imageryDate) > 2 * 365 * 86_400_000
    ? Number(imageryDate.slice(0, 4))
    : null;
