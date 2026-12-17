/**
 * Site survey checklist (docs/sales-pipeline.md "Site survey"). The required items are the owner's
 * "core items" (2026-12-17) and must match survey_required_fields / survey_required_photos in the
 * database, which has the final say on Complete.
 */

export type ItemKind = 'choice' | 'number' | 'text' | 'shading' | 'check';
export interface Item {
  key: string;
  label: string;
  kind: ItemKind;
  required?: boolean;
  options?: { value: string; label: string }[];
  unit?: string;
  min?: number;
  max?: number;
  integer?: boolean;
  help?: string;
}
export interface Section {
  title: string;
  items: Item[];
  photos: PhotoItem[];
}
export type PhotoItem =
  | 'roof'
  | 'roof_access'
  | 'shading'
  | 'main_breaker'
  | 'meter'
  | 'inverter_location'
  | 'cable_route'
  | 'earth_electrode'
  | 'other';

export const PHOTO_LABELS: Record<PhotoItem, string> = {
  roof: 'Roof',
  roof_access: 'Roof access',
  shading: 'Shading objects',
  main_breaker: 'Main breaker and panel',
  meter: 'Utility meter',
  inverter_location: 'Inverter and battery spot',
  cable_route: 'Cable route',
  earth_electrode: 'Earth electrode',
  other: 'Other',
};
export const REQUIRED_PHOTOS: PhotoItem[] = ['roof', 'main_breaker', 'meter'];

export const SECTIONS: Section[] = [
  {
    title: 'Roof',
    photos: ['roof', 'roof_access'],
    items: [
      {
        key: 'roof_material',
        label: 'Roof material',
        kind: 'choice',
        required: true,
        options: [
          { value: 'metal', label: 'Metal sheet (rib or corrugated)' },
          { value: 'tile', label: 'Tile' },
          { value: 'concrete', label: 'Concrete slab' },
          { value: 'asphalt', label: 'Asphalt shingle' },
          { value: 'other', label: 'Other' },
        ],
      },
      {
        key: 'roof_condition',
        label: 'Roof condition',
        kind: 'choice',
        required: true,
        options: [
          { value: 'good', label: 'Good' },
          { value: 'fair', label: 'Fair: minor rust or repairs' },
          { value: 'poor', label: 'Poor: needs repair before install' },
        ],
      },
      {
        key: 'roof_access',
        label: 'Roof access',
        kind: 'text',
        required: true,
        help: 'How the crew gets up: ladder, stairs, scaffold.',
      },
      {
        key: 'roof_length_m',
        label: 'Usable roof length',
        kind: 'number',
        unit: 'm',
        min: 0.5,
        max: 200,
        required: true,
      },
      {
        key: 'roof_width_m',
        label: 'Usable roof width',
        kind: 'number',
        unit: 'm',
        min: 0.5,
        max: 200,
        required: true,
      },
      { key: 'roof_pitch_deg', label: 'Roof slope', kind: 'number', unit: '°', min: 0, max: 60 },
      {
        key: 'rafter_spacing_cm',
        label: 'Rafter or purlin spacing',
        kind: 'number',
        unit: 'cm',
        min: 10,
        max: 300,
      },
      {
        key: 'structure_check',
        label: 'Ask the engineer to confirm the roof structure',
        kind: 'check',
        help: 'Roof load and wind are not calculated by the platform.',
      },
    ],
  },
  {
    title: 'Shading',
    photos: ['shading'],
    items: [
      {
        key: 'shading',
        label: 'Objects that shade the roof',
        kind: 'shading',
        help: 'Trees, water tanks, nearby buildings, with their height above the roof.',
      },
    ],
  },
  {
    title: 'Electrical',
    photos: ['main_breaker', 'meter', 'earth_electrode'],
    items: [
      {
        key: 'main_panel_rating_a',
        label: 'Main breaker rating',
        kind: 'number',
        unit: 'A',
        min: 5,
        max: 4000,
        integer: true,
        required: true,
      },
      {
        key: 'main_panel_free_slots',
        label: 'Free slots in the main panel',
        kind: 'number',
        min: 0,
        max: 100,
        integer: true,
        required: true,
      },
      {
        key: 'meter_type',
        label: 'Meter type',
        kind: 'choice',
        required: true,
        options: [
          { value: 'analog', label: 'Analog (spinning disc)' },
          { value: 'digital', label: 'Digital' },
          { value: 'net_meter', label: 'Already a net meter' },
          { value: 'other', label: 'Other or not seen' },
        ],
      },
      {
        key: 'earth_electrode',
        label: 'Earth electrode',
        kind: 'choice',
        options: [
          { value: 'present', label: 'Present' },
          { value: 'absent', label: 'None found' },
          { value: 'unknown', label: 'Could not check' },
        ],
      },
    ],
  },
  {
    title: 'Equipment and cables',
    photos: ['inverter_location', 'cable_route'],
    items: [
      {
        key: 'inverter_location',
        label: 'Inverter location',
        kind: 'text',
        required: true,
        help: 'Shaded, ventilated wall near the panel.',
      },
      { key: 'battery_location', label: 'Battery location', kind: 'text' },
      {
        key: 'cable_route_m',
        label: 'Cable route length, roof to inverter to panel',
        kind: 'number',
        unit: 'm',
        min: 1,
        max: 1000,
        required: true,
      },
      {
        key: 'internet',
        label: 'Internet for monitoring',
        kind: 'choice',
        options: [
          { value: 'wifi_strong', label: 'Wi-Fi, strong at the inverter' },
          { value: 'wifi_weak', label: 'Wi-Fi, weak at the inverter' },
          { value: 'lan', label: 'LAN cable possible' },
          { value: 'none', label: 'None' },
        ],
      },
    ],
  },
  {
    title: 'Notes',
    photos: ['other'],
    items: [{ key: 'notes', label: 'Other notes', kind: 'text' }],
  },
];

export const ITEMS: Item[] = SECTIONS.flatMap((s) => s.items);
export const REQUIRED_FIELDS = ITEMS.filter((i) => i.required).map((i) => i.key);

export interface ShadingObject {
  what: string;
  heightM: number | null;
}

const heightOf = (h: unknown): number | null => {
  if (h === null || h === undefined || h === '') return null;
  const n = Number(h);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
};

/** Checks a value for an item. Returns the cleaned value (null clears it) or an error message. */
export function cleanValue(item: Item, raw: unknown): { value: unknown } | { error: string } {
  if (raw === null || raw === undefined || raw === '') return { value: null };
  switch (item.kind) {
    case 'choice':
      return item.options?.some((o) => o.value === raw)
        ? { value: raw }
        : { error: 'Choose one of the options.' };
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
      if (
        !Number.isFinite(n) ||
        (item.min !== undefined && n < item.min) ||
        (item.max !== undefined && n > item.max)
      )
        return { error: `Enter a number from ${item.min ?? 0} to ${item.max ?? '…'}.` };
      if (item.integer && !Number.isInteger(n)) return { error: 'Enter a whole number.' };
      return { value: n };
    }
    case 'text':
      return { value: String(raw).slice(0, 1000) };
    case 'check':
      return { value: raw === true };
    case 'shading': {
      if (!Array.isArray(raw)) return { error: 'Bad list.' };
      const list = raw
        .slice(0, 20)
        .map((o) => ({
          what: String((o as ShadingObject)?.what ?? '').slice(0, 80),
          heightM: heightOf((o as ShadingObject)?.heightM),
        }))
        .filter((o) => o.what || o.heightM !== null);
      return { value: list.length ? list : null };
    }
  }
}

const filled = (v: unknown) => v !== undefined && v !== null && v !== '';

/** Labels of the required items still missing (fields first, then photos). */
export function missingItems(
  values: Record<string, unknown>,
  photoItems: Iterable<string>,
): string[] {
  const photos = new Set(photoItems);
  return [
    ...ITEMS.filter((i) => i.required && !filled(values[i.key])).map((i) => i.label),
    ...REQUIRED_PHOTOS.filter((p) => !photos.has(p)).map((p) => `Photo: ${PHOTO_LABELS[p]}`),
  ];
}
