// Energy simulation for the design studio (prompt 11). Shared by the simulate-energy Edge
// Function (Deno) and the web app's tests. No imports, so both runtimes can load it.
//
// Primary: NLR (formerly NREL) PVWatts v8, hourly, per roof plane. Fallback: PVGIS 5.3 (monthly
// PVcalc for energy, one year of seriescalc for the hourly shape). Decision: docs/decisions.md,
// comparison: docs/energy-sources.md. Results are per kWp and cached by rounded inputs.

export type MonthHour = number[][];

export interface EnergyProfile {
  source: 'pvwatts' | 'pvgis';
  /** Weather or radiation dataset, as the API names it. */
  dataset: string;
  apiVersion: string;
  /** Distance from the site to the weather grid point, when the API says. */
  stationDistanceM: number | null;
  tzHours: number;
  annualKwhPerKwp: number;
  monthlyKwhPerKwp: number[];
  /** Mean AC output, W per kWp, by month and local hour. */
  acMh: MonthHour;
  /** Mean total plane irradiance, W/m², by month and local hour. */
  poaMh: MonthHour;
  /** PVWatts: mean direct normal irradiance (beam share is worked out with the sun's position). */
  dniMh: MonthHour | null;
  /** PVGIS: beam share of the plane irradiance, 0–1. */
  beamShareMh: MonthHour | null;
  fetchedAt: string;
}

export interface PlaneQuery {
  lat: number;
  lng: number;
  tiltDeg: number;
  azimuthDeg: number;
  lossesPct: number;
}

/** Philippine Standard Time; the platform only designs inside the Philippines. */
export const PH_TZ = 8;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_OF_DAY: number[] = DAYS.flatMap((d, m) => Array<number>(d).fill(m));
const grid = () => Array.from({ length: 12 }, () => Array<number>(24).fill(0));
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Rounds the inputs the way the cache does, so the API is called with what is stored. */
export function normalise(q: PlaneQuery): PlaneQuery {
  return {
    lat: round(q.lat, 2),
    lng: round(q.lng, 2),
    tiltDeg: Math.round(q.tiltDeg),
    azimuthDeg: ((Math.round(q.azimuthDeg) % 360) + 360) % 360,
    lossesPct: round(q.lossesPct, 1),
  };
}

export function cacheKey(source: EnergyProfile['source'], q: PlaneQuery): string {
  const n = normalise(q);
  return `${source}:v1:${n.lat.toFixed(2)}:${n.lng.toFixed(2)}:${n.tiltDeg}:${n.azimuthDeg}:${n.lossesPct.toFixed(1)}`;
}

export const PVWATTS_BASE = 'https://developer.nlr.gov/api/pvwatts/v8.json';
export const PVGIS_BASE = 'https://re.jrc.ec.europa.eu/api/v5_3';
/** Latest full year in PVGIS 5.3 (PVGIS-ERA5 runs 2005–2023). */
export const PVGIS_SERIES_YEAR = 2023;

/** Fixed roof mount (array_type 1), standard modules, 1 kWp, hourly output. */
export function pvwattsUrl(q: PlaneQuery, key: string): string {
  const n = normalise(q);
  const p = new URLSearchParams({
    api_key: key,
    lat: String(n.lat),
    lon: String(n.lng),
    system_capacity: '1',
    azimuth: String(n.azimuthDeg),
    tilt: String(n.tiltDeg),
    array_type: '1',
    module_type: '0',
    losses: String(n.lossesPct),
    timeframe: 'hourly',
  });
  return `${PVWATTS_BASE}?${p}`;
}

/** PVGIS aspect: 0 = south, −90 = east, 90 = west. */
export const pvgisAspect = (azimuthDeg: number) => ((((azimuthDeg - 180) % 360) + 540) % 360) - 180;

function pvgisParams(q: PlaneQuery) {
  const n = normalise(q);
  return new URLSearchParams({
    lat: String(n.lat),
    lon: String(n.lng),
    peakpower: '1',
    loss: String(n.lossesPct),
    angle: String(n.tiltDeg),
    aspect: String(pvgisAspect(n.azimuthDeg)),
    outputformat: 'json',
  });
}
export const pvgisMonthlyUrl = (q: PlaneQuery) => `${PVGIS_BASE}/PVcalc?${pvgisParams(q)}`;
export function pvgisSeriesUrl(q: PlaneQuery): string {
  const p = pvgisParams(q);
  p.set('pvcalculation', '1');
  p.set('components', '1');
  p.set('startyear', String(PVGIS_SERIES_YEAR));
  p.set('endyear', String(PVGIS_SERIES_YEAR));
  return `${PVGIS_BASE}/seriescalc?${p}`;
}

// ------------------------------------------------------------------ parsers
type Json = Record<string, unknown>;
const obj = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
const nums = (v: unknown, len: number, what: string): number[] => {
  if (
    !Array.isArray(v) ||
    v.length !== len ||
    !v.every((x) => typeof x === 'number' && Number.isFinite(x))
  )
    throw new Error(`bad ${what}`);
  return v as number[];
};

/** Month-hour means of an hourly series, given each value's local month and hour. */
function meanByMonthHour(values: number[], at: (i: number) => [number, number]): MonthHour {
  const sum = grid();
  const n = grid();
  values.forEach((v, i) => {
    const [m, h] = at(i);
    sum[m]![h]! += v;
    n[m]![h]! += 1;
  });
  return sum.map((row, m) => row.map((s, h) => (n[m]![h]! > 0 ? round(s / n[m]![h]!, 2) : 0)));
}

/** PVWatts v8 hourly JSON (system_capacity 1) → profile. Hours are local standard time. */
export function parsePvwatts(raw: unknown, fetchedAt: string): EnergyProfile {
  const j = obj(raw);
  const errors = Array.isArray(j.errors) ? j.errors : [];
  if (errors.length > 0) throw new Error('pvwatts error');
  const o = obj(j.outputs);
  const st = obj(j.station_info);
  const monthly = nums(o.ac_monthly, 12, 'ac_monthly');
  const tz = typeof st.tz === 'number' ? st.tz : PH_TZ;
  const at = (i: number): [number, number] => [MONTH_OF_DAY[Math.floor(i / 24) % 365]!, i % 24];
  return {
    source: 'pvwatts',
    dataset: typeof st.weather_data_source === 'string' ? st.weather_data_source : 'NSRDB',
    apiVersion: typeof j.version === 'string' ? j.version : '',
    stationDistanceM: typeof st.distance === 'number' ? st.distance : null,
    tzHours: tz,
    annualKwhPerKwp: round(
      monthly.reduce((a, b) => a + b, 0),
      2,
    ),
    monthlyKwhPerKwp: monthly.map((v) => round(v, 2)),
    acMh: meanByMonthHour(nums(o.ac, 8760, 'ac'), at),
    poaMh: meanByMonthHour(nums(o.poa, 8760, 'poa'), at),
    dniMh: meanByMonthHour(nums(o.dn, 8760, 'dn'), at),
    beamShareMh: null,
    fetchedAt,
  };
}

/** PVGIS PVcalc JSON → monthly kWh per kWp and the dataset name. */
export function parsePvgisMonthly(raw: unknown): { monthly: number[]; dataset: string } {
  const j = obj(raw);
  const fixed = obj(obj(j.outputs).monthly).fixed;
  if (!Array.isArray(fixed) || fixed.length !== 12) throw new Error('bad pvgis monthly');
  const monthly = Array<number>(12).fill(0);
  for (const r of fixed) {
    const m = obj(r);
    if (typeof m.month !== 'number' || typeof m.E_m !== 'number')
      throw new Error('bad pvgis month');
    monthly[m.month - 1] = m.E_m;
  }
  const md = obj(obj(j.inputs).meteo_data);
  const dataset =
    `${String(md.radiation_db ?? 'PVGIS')} ${String(md.year_min ?? '')}–${String(md.year_max ?? '')}`.trim();
  return { monthly, dataset };
}

/** PVGIS seriescalc (components=1) → hourly shape. Times are UTC ("YYYYMMDD:HHMM"). */
export function parsePvgisSeries(raw: unknown): {
  acMh: MonthHour;
  poaMh: MonthHour;
  beamShareMh: MonthHour;
} {
  const rows = obj(obj(raw).outputs).hourly;
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('bad pvgis series');
  const ac: number[] = [];
  const poa: number[] = [];
  const beam: number[] = [];
  const when: [number, number][] = [];
  for (const r of rows) {
    const x = obj(r);
    const t =
      typeof x.time === 'string' ? /^(\d{4})(\d{2})(\d{2}):(\d{2})(\d{2})$/.exec(x.time) : null;
    if (!t) throw new Error('bad pvgis time');
    const local = new Date(
      Date.UTC(+t[1]!, +t[2]! - 1, +t[3]!, +t[4]!, +t[5]!) + PH_TZ * 3_600_000,
    );
    const gb = Number(x['Gb(i)']);
    const g = gb + Number(x['Gd(i)']) + Number(x['Gr(i)']);
    if (![Number(x.P), g].every(Number.isFinite)) throw new Error('bad pvgis row');
    ac.push(Number(x.P));
    poa.push(g);
    beam.push(gb);
    when.push([local.getUTCMonth(), local.getUTCHours()]);
  }
  const at = (i: number) => when[i]!;
  const acMh = meanByMonthHour(ac, at);
  const poaMh = meanByMonthHour(poa, at);
  const beamMh = meanByMonthHour(beam, at);
  const beamShareMh = poaMh.map((row, m) =>
    row.map((p, h) => (p > 0 ? round(Math.min(1, beamMh[m]![h]! / p), 4) : 0)),
  );
  return { acMh, poaMh, beamShareMh };
}

// ------------------------------------------------------------------ the request
export interface PlaneRequest {
  id: string;
  tiltDeg: number;
  azimuthDeg: number;
}
export interface Site {
  lat: number;
  lng: number;
  lossesPct: number;
}
export interface FetchResult {
  status: number;
  json: unknown;
  /** X-RateLimit-Remaining, when the API sends it. */
  remaining: number | null;
}
export interface EnergyDeps {
  site(designId: string): Promise<Site | 'not_found' | 'forbidden' | 'no_location'>;
  cacheGet(keys: string[]): Promise<Map<string, EnergyProfile>>;
  cachePut(key: string, request: PlaneQuery, profile: EnergyProfile): Promise<void>;
  fetchJson(url: string): Promise<FetchResult>;
  nlrKey: string | null;
  now(): string;
  log(msg: string): void;
}
export interface PlaneEnergy {
  id: string;
  profile: EnergyProfile | null;
  cached: boolean;
  error?: 'unavailable' | 'limit';
}
export interface EnergyResponse {
  site: Site;
  planes: PlaneEnergy[];
}

/** New API lookups allowed in one request (each is one PVWatts call or two PVGIS calls). */
export const MAX_FETCHES = 12;
/** Log a warning when PVWatts says fewer calls than this are left in the hour. */
export const QUOTA_WARN = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRequest(raw: unknown): { designId: string; planes: PlaneRequest[] } | null {
  const j = obj(raw);
  if (typeof j.designId !== 'string' || !UUID.test(j.designId)) return null;
  if (!Array.isArray(j.planes) || j.planes.length === 0 || j.planes.length > 40) return null;
  const planes: PlaneRequest[] = [];
  for (const p of j.planes) {
    const x = obj(p);
    if (typeof x.id !== 'string' || x.id.length < 1 || x.id.length > 40) return null;
    if (typeof x.tiltDeg !== 'number' || !(x.tiltDeg >= 0 && x.tiltDeg <= 70)) return null;
    if (typeof x.azimuthDeg !== 'number' || !(x.azimuthDeg >= 0 && x.azimuthDeg <= 360))
      return null;
    planes.push({ id: x.id, tiltDeg: x.tiltDeg, azimuthDeg: x.azimuthDeg });
  }
  return { designId: j.designId, planes };
}

async function fromPvwatts(q: PlaneQuery, d: EnergyDeps): Promise<EnergyProfile | null> {
  if (!d.nlrKey) return null;
  try {
    const r = await d.fetchJson(pvwattsUrl(q, d.nlrKey));
    if (r.remaining !== null && r.remaining < QUOTA_WARN)
      d.log(`pvwatts quota low: ${r.remaining} left`);
    if (r.status !== 200) {
      d.log(`pvwatts status ${r.status}`);
      return null;
    }
    return parsePvwatts(r.json, d.now());
  } catch (e) {
    d.log(`pvwatts failed: ${e instanceof Error ? e.message : 'unknown'}`);
    return null;
  }
}

async function fromPvgis(q: PlaneQuery, d: EnergyDeps): Promise<EnergyProfile | null> {
  try {
    const [m, s] = await Promise.all([
      d.fetchJson(pvgisMonthlyUrl(q)),
      d.fetchJson(pvgisSeriesUrl(q)),
    ]);
    if (m.status !== 200 || s.status !== 200) {
      d.log(`pvgis status ${m.status}/${s.status}`);
      return null;
    }
    const monthly = parsePvgisMonthly(m.json);
    const series = parsePvgisSeries(s.json);
    return {
      source: 'pvgis',
      dataset: `${monthly.dataset} (hourly shape ${PVGIS_SERIES_YEAR})`,
      apiVersion: '5.3',
      stationDistanceM: null,
      tzHours: PH_TZ,
      annualKwhPerKwp: round(
        monthly.monthly.reduce((a, b) => a + b, 0),
        2,
      ),
      monthlyKwhPerKwp: monthly.monthly,
      acMh: series.acMh,
      poaMh: series.poaMh,
      dniMh: null,
      beamShareMh: series.beamShareMh,
      fetchedAt: d.now(),
    };
  } catch (e) {
    d.log(`pvgis failed: ${e instanceof Error ? e.message : 'unknown'}`);
    return null;
  }
}

export type EnergyOutcome =
  | { status: 200; body: EnergyResponse }
  | { status: 400 | 403 | 404 | 409; body: { error: string } };

/** Looks up each plane's profile: cache first, then PVWatts, then PVGIS. */
export async function runEnergy(raw: unknown, d: EnergyDeps): Promise<EnergyOutcome> {
  const req = parseRequest(raw);
  if (!req) return { status: 400, body: { error: 'bad_request' } };
  const site = await d.site(req.designId);
  if (site === 'not_found') return { status: 404, body: { error: 'not_found' } };
  if (site === 'forbidden') return { status: 403, body: { error: 'forbidden' } };
  if (site === 'no_location') return { status: 409, body: { error: 'no_location' } };

  const queries = req.planes.map((p) => ({
    plane: p,
    q: normalise({
      lat: site.lat,
      lng: site.lng,
      tiltDeg: p.tiltDeg,
      azimuthDeg: p.azimuthDeg,
      lossesPct: site.lossesPct,
    }),
  }));
  const keys = queries.flatMap(({ q }) => [cacheKey('pvwatts', q), cacheKey('pvgis', q)]);
  const cache = await d.cacheGet([...new Set(keys)]);

  const done = new Map<
    string,
    { profile: EnergyProfile | null; cached: boolean; error?: 'unavailable' | 'limit' }
  >();
  let fetches = 0;
  const planes: PlaneEnergy[] = [];
  for (const { plane, q } of queries) {
    const pk = cacheKey('pvwatts', q);
    let r = done.get(pk);
    if (!r) {
      const hit = cache.get(pk) ?? (d.nlrKey ? undefined : cache.get(cacheKey('pvgis', q)));
      if (hit) r = { profile: hit, cached: true };
      else if (fetches >= MAX_FETCHES) r = { profile: null, cached: false, error: 'limit' };
      else {
        fetches++;
        let p = await fromPvwatts(q, d);
        if (p) await d.cachePut(cacheKey('pvwatts', q), q, p);
        else {
          const old = cache.get(cacheKey('pvgis', q));
          p = old ?? (await fromPvgis(q, d));
          if (p && !old) await d.cachePut(cacheKey('pvgis', q), q, p);
        }
        r = p
          ? { profile: p, cached: false }
          : { profile: null, cached: false, error: 'unavailable' };
      }
      done.set(pk, r);
    }
    planes.push({ id: plane.id, ...r });
  }
  return { status: 200, body: { site, planes } };
}
