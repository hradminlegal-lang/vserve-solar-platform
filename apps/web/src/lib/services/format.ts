export function manilaDate(isoDate: string) {
  return new Date(`${isoDate}T00:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
export function manilaTime(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
export const WINDOW_TEXT = {
  morning: 'Morning (8 am to 12 nn)',
  afternoon: 'Afternoon (1 pm to 5 pm)',
} as const;
/** Visit dates: tomorrow to 60 days ahead, Manila calendar (the database checks the same). */
export function visitRange(now = Date.now()) {
  const today = new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
  const add = (d: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  return { min: add(1), max: add(60) };
}
export const kwpTierText = (tiers: { maxKwp: number }[], i: number) =>
  i === 0 ? `Up to ${tiers[0]!.maxKwp} kWp` : `${tiers[i - 1]!.maxKwp} to ${tiers[i]!.maxKwp} kWp`;
