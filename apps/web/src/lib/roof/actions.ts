'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { formatAsOf, loadCalcSettings } from '../settings';
import { manualEstimate, ManualRoofSchema } from './manual';
import { getRoofService } from './service';
import { oldPhotoYear, type RoofState, sideLabel } from './types';

const num = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? '').trim();
  return v === '' ? NaN : Number(v);
};
const pin = (f: FormData) => {
  const lat = num(f, 'lat');
  const lng = num(f, 'lng');
  return lat >= 4 && lat <= 22 && lng >= 116 && lng <= 127 ? { lat, lng } : null;
};
const error = (message: string): RoofState => ({ status: 'error', message });
const NO_PIN = 'Put the pin on your roof first. It must be in the Philippines.';
const QUALITY = { HIGH: 'high quality', MEDIUM: 'medium quality', BASE: 'base quality' } as const;

const REASONS: Record<string, string> = {
  daily_limit:
    'You have used your 5 roof checks for today. Try again tomorrow, or type in your roof size below.',
  site_limit:
    'The satellite roof check is very busy today. Try again tomorrow, or type in your roof size below.',
  not_configured: 'The satellite roof check is not switched on yet. Type in your roof size below.',
  failed: 'We could not reach the roof data. Try again, or type in your roof size below.',
};

export async function roofCheckAction(_: RoofState, f: FormData): Promise<RoofState> {
  const p = pin(f);
  if (!p) return error(NO_PIN);
  const svc = getRoofService();
  if (!svc) return error(REASONS.not_configured!);
  const r = await svc.lookup(p.lat, p.lng);
  if (!r.ok) return r.reason === 'signed_out' ? { status: 'signin' } : error(REASONS[r.reason]!);
  if (!r.found)
    return {
      status: 'not_found',
      message:
        'Google has no roof data for this spot. Check that the pin is on your roof, or type in your roof size below.',
    };
  const x = r.result;
  return {
    status: 'ok',
    view: {
      id: x.id,
      source: 'solar_api',
      panels: x.panels,
      panelWatts: x.panelWatts,
      kwp: x.kwp,
      annualKwh: x.annualKwh,
      bestSide: x.best ? sideLabel(x.best.pitchDeg, x.best.azimuthDeg) : '—',
      sourceLine: `Google Solar API, ${QUALITY[x.quality]}${x.imageryDate ? `, imagery ${formatAsOf(x.imageryDate)}` : ''}`,
      assumption: `Counts ${x.panelWatts} W panels on every usable side of the roof, less ${x.lossesPct}% system losses.`,
      oldPhotoYear: oldPhotoYear(x.imageryDate, new Date()),
      outlines: x.outlines,
      left: x.left,
    },
  };
}

/** Works without an account; it is saved only when the customer is signed in and set a pin. */
export async function manualRoofAction(_: RoofState, f: FormData): Promise<RoofState> {
  const facing = String(f.get('facing') ?? '');
  const parsed = ManualRoofSchema.safeParse({
    lengthM: num(f, 'lengthM'),
    widthM: num(f, 'widthM'),
    slope: f.get('slope'),
    azimuthDeg: facing === '' ? null : Number(facing),
  });
  if (!parsed.success) return error('Enter the roof length and width in metres, from 1 to 200.');
  const { config } = await loadCalcSettings();
  const e = manualEstimate(parsed.data, config);
  if (e.panels < 1)
    return error('That side is too small for a panel. Try a bigger side of the roof.');
  const p = pin(f);
  const saved = p ? await getRoofService()?.saveManual({ ...p, ...e }) : undefined;
  return {
    status: 'ok',
    view: {
      id: saved?.ok ? saved.id : null,
      source: 'manual',
      panels: e.panels,
      panelWatts: config.panelWatts,
      kwp: e.kwp,
      annualKwh: e.annualKwh,
      bestSide: sideLabel(e.segment.pitchDeg, e.segment.azimuthDeg),
      sourceLine: 'Manual estimate from the size you typed',
      assumption: `Counts ${config.panelWatts} W panels on that one side, at ${config.yieldKwhPerKwpDay} kWh per kWp a day. Shade and direction are not counted.`,
      oldPhotoYear: null,
      outlines: [],
      left: null,
    },
  };
}

export async function useRoofCheckAction(_: RoofState, f: FormData): Promise<RoofState> {
  const id = String(f.get('id') ?? '');
  const ok = /^[0-9a-f-]{36}$/i.test(id) && (await getRoofService()?.use(id));
  if (!ok) return error('Could not save this roof check. Run it again.');
  revalidatePath('/me/solar-profile');
  redirect('/me/solar-profile');
}
