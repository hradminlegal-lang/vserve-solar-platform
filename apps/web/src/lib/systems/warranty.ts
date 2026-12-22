/** What the papers say about warranty. Information only: the holder decides every claim. */
import { ASSET_KIND, type Category, type SystemDetail } from './types';

export interface WarrantyLine {
  label: string;
  holder: string;
  until: string | null;
  state: 'in_force' | 'ended' | 'not_on_file';
}
/** Adds years to YYYY-MM-DD the way the database does (29 February becomes 28). */
export function addYears(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const months = y * 12 + (m - 1) + Math.round(years * 12);
  const last = new Date(Date.UTC(Math.floor(months / 12), (months % 12) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(Math.floor(months / 12), months % 12, Math.min(d, last)))
    .toISOString()
    .slice(0, 10);
}
const state = (until: string | null, on: string): WarrantyLine['state'] =>
  !until ? 'not_on_file' : until >= on ? 'in_force' : 'ended';

/** One line per workmanship and per equipment model with the same end date, as of a day. */
export function warrantyLines(
  s: Pick<SystemDetail, 'assets' | 'warranties' | 'startedOn' | 'installer'>,
  on: string,
): WarrantyLine[] {
  const w = s.warranties.workmanship_years;
  const work = s.startedOn && w ? addYears(s.startedOn, w) : null;
  const out: WarrantyLine[] = [
    {
      label: 'Workmanship',
      holder: s.installer.name ?? 'The installer',
      until: work,
      state: state(work, on),
    },
  ];
  const seen = new Set<string>();
  for (const a of s.assets) {
    if (a.replacedAt || a.kind === 'other') continue;
    const key = `${a.item}|${a.warrantyUntil}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      label: `${ASSET_KIND[a.kind]}: ${a.item}`,
      holder: a.supplier ? `${a.supplier}, or the maker` : 'The seller or maker',
      until: a.warrantyUntil,
      state: state(a.warrantyUntil, on),
    });
  }
  return out;
}
export function responsibleNote(category: Category, lines: WarrantyLine[]): string {
  if (category === 'cleaning' || category === 'inspection')
    return 'Cleaning and inspection are upkeep. Check your papers to see if any visits are included.';
  return lines.some((l) => l.state === 'in_force')
    ? 'These warranties are still running on paper:'
    : 'No running warranty is on file for this system.';
}
export const WARRANTY_NOTE =
  'Information only. VServe does not promise warranty cover. The installer, seller or maker decides each claim under their terms.';
