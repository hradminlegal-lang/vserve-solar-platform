/** The field map editor: one "form field = where it goes" per line. Pure. */
import { type FieldMap, type Target, TARGETS } from '@fn/_shared/ad-leads';

export const TARGET_LABELS: Record<Target, string> = {
  full_name: 'Name',
  phone: 'Mobile number',
  email: 'Email',
  city: 'City',
  monthly_bill: 'Monthly bill',
  note: 'Note on the lead',
  ignore: 'Ignore',
};

export function parseFieldMap(text: string): { map: FieldMap; bad: string[] } {
  const map: FieldMap = {};
  const bad: string[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const [k, v] = line.split('=').map((x) => x?.trim() ?? '');
    const target = TARGETS.find((t) => t === v?.toLowerCase());
    if (!k || k.length > 100 || !target) bad.push(line.trim());
    else map[k] = target;
  }
  if (Object.keys(map).length > 40) bad.push('Up to 40 fields.');
  return { map, bad };
}

export const formatFieldMap = (m: FieldMap) =>
  Object.entries(m)
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');
