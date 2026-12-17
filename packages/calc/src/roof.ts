/**
 * Roof planes and panel layout for the design studio (docs/design-studio.md steps 2–3).
 *
 * Coordinates are local metres on a flat tangent plane at the project origin: x east, y north.
 * A roof plane is drawn as seen from above (its horizontal outline). Panels lie on the sloped
 * surface, so layout works in surface coordinates: u along the eave, v up the slope (stretched by
 * 1 / cos(pitch)). On rectangles this gives the same counts as `panelFit`.
 */

export interface Pt {
  x: number;
  y: number;
}
export interface LatLng {
  lat: number;
  lng: number;
}
export type Orientation = 'portrait' | 'landscape';

export interface RoofPlane {
  id: string;
  /** Horizontal outline, local metres. */
  polygon: Pt[];
  pitchDeg: number;
  /** Direction the plane faces, degrees clockwise from north (180 = south). */
  azimuthDeg: number;
  setbacks: { edgeM: number; ridgeM: number };
  orientation: 'auto' | Orientation;
}
export interface Obstruction {
  id: string;
  kind: 'obstruction' | 'keepout';
  polygon: Pt[];
  heightM: number;
}
export interface PanelSpec {
  /** Short side and long side, metres; watts at STC. */
  widthM: number;
  heightM: number;
  watts: number;
}
export interface PlacedPanel {
  planeId: string;
  /** Centre, horizontal local metres. */
  x: number;
  y: number;
  orientation: Orientation;
}

const EPS = 1e-7;
const rad = (d: number) => (d * Math.PI) / 180;

// ------------------------------------------------------------------ lat/lng <-> local metres
// WGS84 radii of curvature at the origin; accurate to well under 1% across a building.
const A = 6378137;
const E2 = 6.69437999014e-3;
function radii(lat: number) {
  const s = Math.sin(rad(lat));
  const w = Math.sqrt(1 - E2 * s * s);
  return { m: (A * (1 - E2)) / (w * w * w), n: A / w };
}
export function toLocal(origin: LatLng, p: LatLng): Pt {
  const { m, n } = radii(origin.lat);
  return {
    x: rad(p.lng - origin.lng) * n * Math.cos(rad(origin.lat)),
    y: rad(p.lat - origin.lat) * m,
  };
}
export function toLatLng(origin: LatLng, p: Pt): LatLng {
  const { m, n } = radii(origin.lat);
  return {
    lat: origin.lat + (p.y / m) * (180 / Math.PI),
    lng: origin.lng + (p.x / (n * Math.cos(rad(origin.lat)))) * (180 / Math.PI),
  };
}

// ------------------------------------------------------------------ basic geometry
export const distance = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
export function signedArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
export const polygonArea = (poly: Pt[]) => Math.abs(signedArea(poly));

function onSegment(p: Pt, a: Pt, b: Pt, eps = EPS): boolean {
  const len = distance(a, b);
  if (len < EPS) return distance(p, a) < eps;
  const cross = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
  if (cross > eps) return false;
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
  return t >= -eps / len && t <= 1 + eps / len;
}

/** Inside or on the boundary. */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (onSegment(p, a, b)) return true;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}
const strictlyInside = (p: Pt, poly: Pt[]) =>
  pointInPolygon(p, poly) && !poly.some((a, i) => onSegment(p, a, poly[(i + 1) % poly.length]!));

/** Segments cross at a point inside both (touching at ends or overlapping lines do not count). */
function properCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return (
    ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
    ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))
  );
}
const edges = (poly: Pt[]) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]!] as const);

/** Polygon `inner` lies inside `outer` (sharing boundary is fine). */
export function polygonInside(inner: Pt[], outer: Pt[]): boolean {
  if (!inner.every((p) => pointInPolygon(p, outer))) return false;
  if (outer.some((p) => strictlyInside(p, inner))) return false;
  for (const [a, b] of edges(inner))
    for (const [c, d] of edges(outer)) if (properCross(a, b, c, d)) return false;
  // Edge midpoints catch a concave notch between two corners.
  return edges(inner).every(([a, b]) =>
    pointInPolygon({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, outer),
  );
}

/** The two polygons share some area (touching does not count). */
export function polygonsOverlap(a: Pt[], b: Pt[]): boolean {
  for (const [p, q] of edges(a))
    for (const [r, s] of edges(b)) if (properCross(p, q, r, s)) return true;
  if (a.some((p) => strictlyInside(p, b)) || b.some((p) => strictlyInside(p, a))) return true;
  const centre = (poly: Pt[]) => ({
    x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
    y: poly.reduce((s, p) => s + p.y, 0) / poly.length,
  });
  return strictlyInside(centre(a), b) || strictlyInside(centre(b), a);
}

/**
 * Moves each edge inward by its own distance. Returns null when the setbacks swallow the shape.
 * Exact for convex outlines; on concave ones each corner moves along its two edge lines.
 */
export function insetPolygon(poly: Pt[], dists: number[]): Pt[] | null {
  const n = poly.length;
  if (n < 3) return null;
  const ccw = signedArea(poly) > 0;
  const lines = edges(poly).map(([a, b], i) => {
    const len = distance(a, b) || 1;
    const e = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const nIn = ccw ? { x: -e.y, y: e.x } : { x: e.y, y: -e.x };
    const d = dists[i] ?? 0;
    return { p: { x: a.x + nIn.x * d, y: a.y + nIn.y * d }, e };
  });
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n]!;
    const L2 = lines[i]!;
    const den = L1.e.x * L2.e.y - L1.e.y * L2.e.x;
    if (Math.abs(den) < 1e-12) {
      out.push(L2.p);
      continue;
    }
    const t = ((L2.p.x - L1.p.x) * L2.e.y - (L2.p.y - L1.p.y) * L2.e.x) / den;
    out.push({ x: L1.p.x + L1.e.x * t, y: L1.p.y + L1.e.y * t });
  }
  // Every edge must keep its direction, and the shape its turn.
  const ok =
    Math.sign(signedArea(out)) === Math.sign(signedArea(poly)) &&
    polygonArea(out) > 1e-9 &&
    edges(out).every(
      ([a, b], i) => (b.x - a.x) * lines[i]!.e.x + (b.y - a.y) * lines[i]!.e.y > 1e-9,
    );
  return ok ? out : null;
}

// ------------------------------------------------------------------ plane frame
function frame(plane: Pick<RoofPlane, 'pitchDeg' | 'azimuthDeg'>) {
  const az = rad(plane.azimuthDeg);
  const down = { x: Math.sin(az), y: Math.cos(az) }; // facing direction
  const along = { x: Math.cos(az), y: -Math.sin(az) };
  const c = Math.cos(rad(Math.min(Math.max(plane.pitchDeg, 0), 80)));
  return {
    toSurface: (p: Pt): Pt => ({
      x: p.x * along.x + p.y * along.y,
      y: -(p.x * down.x + p.y * down.y) / c,
    }),
    fromSurface: (s: Pt): Pt => ({
      x: along.x * s.x - down.x * s.y * c,
      y: along.y * s.x - down.y * s.y * c,
    }),
    upslope: { x: -down.x, y: -down.y },
  };
}

/** Setback for each edge: the ridge setback on edges facing up the slope, the edge setback elsewhere. */
export function edgeSetbacks(plane: RoofPlane): number[] {
  if (plane.pitchDeg < 1) return plane.polygon.map(() => plane.setbacks.edgeM);
  const { upslope } = frame(plane);
  const ccw = signedArea(plane.polygon) > 0;
  return edges(plane.polygon).map(([a, b]) => {
    const len = distance(a, b) || 1;
    const out = ccw
      ? { x: (b.y - a.y) / len, y: -(b.x - a.x) / len }
      : { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    return out.x * upslope.x + out.y * upslope.y > Math.SQRT1_2
      ? plane.setbacks.ridgeM
      : plane.setbacks.edgeM;
  });
}

function sizeOf(panel: PanelSpec, o: Orientation) {
  return o === 'portrait'
    ? { w: panel.widthM, h: panel.heightM }
    : { w: panel.heightM, h: panel.widthM };
}
const rect = (u: number, v: number, w: number, h: number): Pt[] => [
  { x: u, y: v },
  { x: u + w, y: v },
  { x: u + w, y: v + h },
  { x: u, y: v + h },
];

interface Prepared {
  f: ReturnType<typeof frame>;
  inset: Pt[] | null;
  blocks: Pt[][];
  min: Pt;
  max: Pt;
}
function prepare(plane: RoofPlane, obstacles: Obstruction[]): Prepared {
  const f = frame(plane);
  const inset = insetPolygon(plane.polygon.map(f.toSurface), edgeSetbacks(plane));
  const blocks = obstacles.map((o) => o.polygon.map(f.toSurface));
  const xs = (inset ?? []).map((p) => p.x);
  const ys = (inset ?? []).map((p) => p.y);
  return {
    f,
    inset,
    blocks,
    min: { x: Math.min(...xs), y: Math.min(...ys) },
    max: { x: Math.max(...xs), y: Math.max(...ys) },
  };
}
const fits = (r: Pt[], p: Prepared) =>
  polygonInside(r, p.inset!) && !p.blocks.some((b) => polygonsOverlap(r, b));

export interface FillResult {
  panels: PlacedPanel[];
  count: number;
  orientation: Orientation | null;
  kwp: number;
}

/**
 * Fills a plane on a grid from its lower corner; picks the orientation with more panels (portrait
 * on a tie). `maxPanels` keeps only the first panels in grid order.
 */
export function fillPlane(
  plane: RoofPlane,
  panel: PanelSpec,
  obstacles: Obstruction[],
  gapM: number,
  maxPanels?: number,
): FillResult {
  const p = prepare(plane, obstacles);
  if (!p.inset) return { panels: [], count: 0, orientation: null, kwp: 0 };
  const run = (o: Orientation) => {
    const { w, h } = sizeOf(panel, o);
    const out: PlacedPanel[] = [];
    for (let v = p.min.y; v + h <= p.max.y + EPS; v += h + gapM)
      for (let u = p.min.x; u + w <= p.max.x + EPS; u += w + gapM) {
        const r = rect(u, v, w, h);
        if (fits(r, p)) {
          const c = p.f.fromSurface({ x: u + w / 2, y: v + h / 2 });
          out.push({ planeId: plane.id, x: c.x, y: c.y, orientation: o });
        }
      }
    return out;
  };
  const portrait = plane.orientation === 'landscape' ? null : run('portrait');
  const landscape = plane.orientation === 'portrait' ? null : run('landscape');
  const best = !portrait
    ? { o: 'landscape' as const, l: landscape! }
    : landscape && landscape.length > portrait.length
      ? { o: 'landscape' as const, l: landscape }
      : { o: 'portrait' as const, l: portrait };
  const panels = maxPanels != null ? best.l.slice(0, Math.max(0, maxPanels)) : best.l;
  return {
    panels,
    count: panels.length,
    orientation: best.o,
    kwp: (panels.length * panel.watts) / 1000,
  };
}

/** Panel corners as seen from above (for drawing). */
export function panelCorners(plane: RoofPlane, panel: PanelSpec, placed: PlacedPanel): Pt[] {
  const f = frame(plane);
  const c = f.toSurface(placed);
  const { w, h } = sizeOf(panel, placed.orientation);
  return rect(c.x - w / 2, c.y - h / 2, w, h).map(f.fromSurface);
}

/** The grid cell under a click, if a panel fits there and the spot is free. */
export function cellAt(
  plane: RoofPlane,
  panel: PanelSpec,
  obstacles: Obstruction[],
  gapM: number,
  orientation: Orientation,
  click: Pt,
  existing: PlacedPanel[],
): PlacedPanel | null {
  const p = prepare(plane, obstacles);
  if (!p.inset) return null;
  const { w, h } = sizeOf(panel, orientation);
  const s = p.f.toSurface(click);
  const col = Math.floor((s.x - p.min.x) / (w + gapM));
  const row = Math.floor((s.y - p.min.y) / (h + gapM));
  if (col < 0 || row < 0) return null;
  const u = p.min.x + col * (w + gapM);
  const v = p.min.y + row * (h + gapM);
  const r = rect(u, v, w, h);
  if (!fits(r, p)) return null;
  const taken = existing
    .filter((e) => e.planeId === plane.id)
    .some((e) => {
      const c = p.f.toSurface(e);
      const sz = sizeOf(panel, e.orientation);
      return polygonsOverlap(r, rect(c.x - sz.w / 2, c.y - sz.h / 2, sz.w, sz.h));
    });
  if (taken) return null;
  const c = p.f.fromSurface({ x: u + w / 2, y: v + h / 2 });
  return { planeId: plane.id, x: c.x, y: c.y, orientation };
}

/** Azimuth a plane faces when `eave` is its lower edge and the roof rises toward `inside`. */
export function azimuthFromEave(a: Pt, b: Pt, inside: Pt): number {
  const n1 = { x: b.y - a.y, y: -(b.x - a.x) };
  const toInside = { x: inside.x - a.x, y: inside.y - a.y };
  const down = n1.x * toInside.x + n1.y * toInside.y > 0 ? { x: -n1.x, y: -n1.y } : n1;
  return ((Math.atan2(down.x, down.y) * 180) / Math.PI + 360) % 360;
}
