// Roof check rules shared by the roof-check Edge Function and its tests (prompt 06).
// Google Solar API buildingInsights:findClosest. One call with requiredQuality=BASE returns the best
// imagery Google has for the spot (HIGH, MEDIUM or BASE), so MEDIUM is not asked for first: same
// answer, half the lookups.
// deno-lint-ignore-file no-explicit-any

export type Quality = 'HIGH' | 'MEDIUM' | 'BASE';

export interface RoofSegment {
  pitchDeg: number;
  azimuthDeg: number;
  areaM2: number;
  panels: number;
}

/** What we keep of a building, for up to 29 days. */
export interface RoofBuilding {
  buildingId: string;
  quality: Quality;
  imageryDate: string | null;
  panels: number;
  panelWatts: number;
  dcKwhYear: number;
  segments: RoofSegment[];
  /** The side whose panels make the most energy each. */
  best: { pitchDeg: number; azimuthDeg: number } | null;
  /** Panel corners for the map: [lat, lng] × 4. */
  outlines: [number, number][][];
}

export interface RoofResult {
  id: string;
  source: 'solar_api';
  quality: Quality;
  imageryDate: string | null;
  panels: number;
  panelWatts: number;
  kwp: number;
  annualKwh: number;
  lossesPct: number;
  best: RoofBuilding['best'];
  outlines: [number, number][][];
  left: number | null;
}

/** Large buildings have thousands of panels; the map draws the best ones. */
export const MAX_OUTLINES = 400;
/** The pin may sit this far outside the building Google returns before we call it another house. */
export const PIN_TOLERANCE_M = 5;
const M_PER_DEG = 111_320;

const FIELDS = [
  'name',
  'boundingBox',
  'imageryDate',
  'imageryQuality',
  'solarPotential.maxArrayPanelsCount',
  'solarPotential.panelCapacityWatts',
  'solarPotential.panelHeightMeters',
  'solarPotential.panelWidthMeters',
  'solarPotential.roofSegmentStats',
  'solarPotential.solarPanels',
  'solarPotential.solarPanelConfigs',
].join(',');

export const roofKey = (lat: number, lng: number) => `${lat.toFixed(5)},${lng.toFixed(5)}`;

export function insightsUrl(lat: number, lng: number, key: string): string {
  const q = new URLSearchParams({
    'location.latitude': lat.toFixed(6),
    'location.longitude': lng.toFixed(6),
    requiredQuality: 'BASE',
    fields: FIELDS,
    key,
  });
  return `https://solar.googleapis.com/v1/buildingInsights:findClosest?${q}`;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Corners of one panel. `along` is the side running across the slope. */
function outline(
  lat: number,
  lng: number,
  along: number,
  up: number,
  azimuthDeg: number,
  pitchDeg: number,
): [number, number][] {
  const az = (azimuthDeg * Math.PI) / 180;
  const u = (up * Math.cos((pitchDeg * Math.PI) / 180)) / 2;
  const a = along / 2;
  // Down-slope points at the azimuth (clockwise from north); across is 90° from it.
  const down = [Math.cos(az), Math.sin(az)];
  const across = [-Math.sin(az), Math.cos(az)];
  const corners: [number, number][] = [
    [a, u],
    [a, -u],
    [-a, -u],
    [-a, u],
  ];
  return corners.map(([x, y]) => [
    +(lat + (across[0]! * x + down[0]! * y) / M_PER_DEG).toFixed(7),
    +(
      lng +
      (across[1]! * x + down[1]! * y) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180))
    ).toFixed(7),
  ]);
}

/** Metres from the pin to the building's box; 0 when inside. */
function offBy(box: any, lat: number, lng: number): number {
  if (!box?.sw || !box?.ne) return 0;
  const dy = Math.max(n(box.sw.latitude) - lat, 0, lat - n(box.ne.latitude)) * M_PER_DEG;
  const dx =
    Math.max(n(box.sw.longitude) - lng, 0, lng - n(box.ne.longitude)) *
    M_PER_DEG *
    Math.cos((lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

/** Null when Google has a building but not at the pin, or no room for panels. */
export function parseInsights(j: any, lat: number, lng: number): RoofBuilding | null {
  const p = j?.solarPotential;
  if (!p || typeof j.name !== 'string' || offBy(j.boundingBox, lat, lng) > PIN_TOLERANCE_M)
    return null;
  const quality = j.imageryQuality as Quality;
  if (!['HIGH', 'MEDIUM', 'BASE'].includes(quality)) return null;
  const configs: any[] = Array.isArray(p.solarPanelConfigs) ? p.solarPanelConfigs : [];
  const full = configs.reduce(
    (a, c) => (n(c.panelsCount) > n(a?.panelsCount) ? c : a),
    undefined as any,
  );
  const watts = n(p.panelCapacityWatts);
  if (!full || !(n(full.panelsCount) > 0) || !(n(full.yearlyEnergyDcKwh) > 0) || !(watts > 0))
    return null;

  const sums: any[] = Array.isArray(full.roofSegmentSummaries) ? full.roofSegmentSummaries : [];
  const stats: any[] = Array.isArray(p.roofSegmentStats) ? p.roofSegmentStats : [];
  const segments = stats.map((s, i) => ({
    pitchDeg: +n(s.pitchDegrees).toFixed(1),
    azimuthDeg: +n(s.azimuthDegrees).toFixed(1),
    areaM2: +n(s.stats?.areaMeters2).toFixed(1),
    panels: sums.filter((x) => n(x.segmentIndex) === i).reduce((a, x) => a + n(x.panelsCount), 0),
  }));
  // A side with one or two panels is not where a system goes, unless that is all there is.
  const real = sums.filter((x) => n(x.panelsCount) >= 3);
  const top = (real.length ? real : sums)
    .filter((x) => n(x.panelsCount) > 0)
    .sort(
      (a, b) => n(b.yearlyEnergyDcKwh) / b.panelsCount - n(a.yearlyEnergyDcKwh) / a.panelsCount,
    )[0];

  const h = n(p.panelHeightMeters);
  const w = n(p.panelWidthMeters);
  const panels: any[] = Array.isArray(p.solarPanels) ? p.solarPanels : [];
  const outlines = panels.slice(0, MAX_OUTLINES).flatMap((x) => {
    const s = stats[n(x.segmentIndex)];
    if (!s || !x.center) return [];
    const land = x.orientation === 'LANDSCAPE';
    return [
      outline(
        n(x.center.latitude),
        n(x.center.longitude),
        land ? h : w,
        land ? w : h,
        n(s.azimuthDegrees),
        n(s.pitchDegrees),
      ),
    ];
  });
  const d = j.imageryDate;
  return {
    buildingId: j.name,
    quality,
    imageryDate: d?.year
      ? `${d.year}-${String(d.month || 1).padStart(2, '0')}-${String(d.day || 1).padStart(2, '0')}`
      : null,
    panels: full.panelsCount,
    panelWatts: watts,
    dcKwhYear: +n(full.yearlyEnergyDcKwh).toFixed(1),
    segments,
    best: top
      ? { pitchDeg: +n(top.pitchDegrees).toFixed(1), azimuthDeg: +n(top.azimuthDegrees).toFixed(1) }
      : null,
    outlines,
  };
}

/** System size, and yearly AC energy after system losses. */
export function roofNumbers(
  b: Pick<RoofBuilding, 'panels' | 'panelWatts' | 'dcKwhYear'>,
  lossesPct: number,
) {
  return {
    kwp: Math.round(b.panels * b.panelWatts) / 1000,
    annualKwh: Math.round(b.dcKwhYear * (1 - lossesPct / 100)),
  };
}

export interface RoofDeps {
  userId(): Promise<string | null>;
  /** Counts the lookup; how many are left today, or why not. */
  begin(): Promise<number | 'daily_limit' | 'site_limit'>;
  cacheGet(key: string): Promise<RoofBuilding | null>;
  cachePut(key: string, b: RoofBuilding): Promise<void>;
  fetchJson(url: string): Promise<{ status: number; json: unknown }>;
  lossesPct(): Promise<number>;
  save(
    owner: string,
    lat: number,
    lng: number,
    b: RoofBuilding,
    kwp: number,
    annualKwh: number,
  ): Promise<string>;
  key: string | null;
  log(m: string): void;
}

export async function runRoofCheck(
  body: unknown,
  d: RoofDeps,
): Promise<{ status: number; body: unknown }> {
  const { lat, lng } = (body ?? {}) as { lat?: unknown; lng?: unknown };
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !(lat >= 4 && lat <= 22 && lng >= 116 && lng <= 127)
  )
    return { status: 400, body: { error: 'bad_pin' } };
  const owner = await d.userId();
  if (!owner) return { status: 401, body: { error: 'signed_out' } };

  const key = roofKey(lat, lng);
  let b = await d.cacheGet(key);
  let left: number | null = null;
  if (!b) {
    if (!d.key) return { status: 503, body: { error: 'not_configured' } };
    const r = await d.begin();
    if (typeof r === 'string') return { status: 429, body: { error: r } };
    left = r;
    const res = await d.fetchJson(insightsUrl(lat, lng, d.key));
    d.log(`google status ${res.status}`);
    if (res.status === 404) return { status: 200, body: { found: false, left } };
    if (res.status !== 200) return { status: 502, body: { error: 'google' } };
    b = parseInsights(res.json, lat, lng);
    if (!b) return { status: 200, body: { found: false, left } };
    await d.cachePut(key, b);
  }
  const lossesPct = await d.lossesPct();
  const num = roofNumbers(b, lossesPct);
  const id = await d.save(owner, lat, lng, b, num.kwp, num.annualKwh);
  const result: RoofResult = {
    id,
    source: 'solar_api',
    quality: b.quality,
    imageryDate: b.imageryDate,
    panels: b.panels,
    panelWatts: b.panelWatts,
    ...num,
    lossesPct,
    best: b.best,
    outlines: b.outlines,
    left,
  };
  return { status: 200, body: { found: true, result } };
}
