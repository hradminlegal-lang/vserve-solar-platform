/**
 * Drawings for the design report (docs/design-studio.md step 8): a single-line diagram and a
 * layout plan, as plain SVG strings (no I/O, no randomness: the same design gives the same file).
 */
import type { VersionDetail } from './service';
import { panelCorners, type PanelSpec, type Pt } from '@vserve/calc';
import type { Content } from './content';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (v: number) => Math.round(v * 10) / 10;
const FONT = 'font-family="Arial, Helvetica, sans-serif"';

export interface SldModel {
  panelLabel: string;
  inverters: { label: string; acKw: number; type: 'grid_tied' | 'hybrid' }[];
  strings: {
    inverter: number;
    mppt: number;
    panelsInSeries: number;
    parallel: number;
    fuseA: number | null;
  }[];
  battery: { label: string } | null;
}

function box(x: number, y: number, w: number, h: number, lines: string[], bold = false): string {
  const text = lines
    .map(
      (t, i) =>
        `<text x="${x + w / 2}" y="${y + h / 2 + (i - (lines.length - 1) / 2) * 14 + 4}" text-anchor="middle" font-size="12"${bold && i === 0 ? ' font-weight="bold"' : ''}>${esc(t)}</text>`,
    )
    .join('');
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#111" stroke-width="1.5"/>${text}`;
}
const line = (x1: number, y1: number, x2: number, y2: number, dashed = false) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="1.5"${dashed ? ' stroke-dasharray="5 3"' : ''}/>`;

/**
 * Panels → strings (with fuses when needed) → DC isolator → inverter → AC breaker → meter → grid.
 * One column per inverter, its MPPTs side by side; a battery sits beside the hybrid inverter.
 * Ratings live in the parts list.
 */
export function singleLineDiagram(m: SldModel): string {
  const GW = 220; // MPPT box width
  const GAP = 20;
  const parts: string[] = [];
  const hybridIdx = m.inverters.findIndex((x) => x.type === 'hybrid');
  const cols = m.inverters.map((_, i) => {
    const groups = m.strings.filter((s) => s.inverter === i).sort((a, b) => a.mppt - b.mppt);
    const battery = !!m.battery && i === hybridIdx;
    const width = Math.max(1, groups.length) * (GW + GAP) - GAP + (battery ? 140 : 0);
    return { groups, battery, width };
  });
  const hasFuse = m.strings.some((s) => s.fuseA !== null);
  const isoY = 20 + 44 + (hasFuse ? 38 : 0) + 30;
  const invY = isoY + 60;
  const brkY = invY + 80;
  const busY = brkY + 60;
  let x = 20;
  const centres: number[] = [];
  cols.forEach((col, i) => {
    const inv = m.inverters[i]!;
    const mainW = col.width - (col.battery ? 140 : 0);
    const cx = x + mainW / 2;
    centres.push(cx);
    col.groups.forEach((g, k) => {
      const gx = x + k * (GW + GAP);
      const gcx = gx + GW / 2;
      parts.push(
        box(gx, 20, GW, 44, [
          `MPPT ${g.mppt + 1}: ${g.parallel} × ${g.panelsInSeries} panels`,
          m.panelLabel,
        ]),
      );
      let bottom = 64;
      if (g.fuseA !== null) {
        parts.push(line(gcx, bottom, gcx, bottom + 12));
        parts.push(box(gcx - 70, bottom + 12, 140, 26, [`String fuses ${g.fuseA} A`]));
        bottom += 38;
      }
      parts.push(line(gcx, bottom, gcx, isoY - 12));
      parts.push(line(gcx, isoY - 12, cx, isoY - 12));
    });
    if (!col.groups.length) parts.push(line(cx, 20, cx, isoY - 12, true));
    parts.push(line(cx, isoY - 12, cx, isoY));
    parts.push(box(cx - 70, isoY, 140, 30, ['DC isolator']));
    parts.push(line(cx, isoY + 30, cx, invY));
    parts.push(
      box(
        cx - 110,
        invY,
        220,
        50,
        [
          `Inverter ${i + 1}`,
          `${inv.label}, ${inv.acKw} kW ${inv.type === 'hybrid' ? 'hybrid' : 'grid-tied'}`,
        ],
        true,
      ),
    );
    if (col.battery) {
      parts.push(line(cx + 110, invY + 25, x + mainW + 30, invY + 25));
      parts.push(box(x + mainW + 30, invY + 5, 110, 40, ['Battery', m.battery!.label]));
    }
    parts.push(line(cx, invY + 50, cx, brkY));
    parts.push(box(cx - 70, brkY, 140, 30, ['AC breaker']));
    parts.push(line(cx, brkY + 30, cx, busY));
    x += col.width + 40;
  });
  const W = Math.max(x - 20, 300);
  const first = centres[0] ?? 130;
  const last = centres.at(-1) ?? 130;
  if (centres.length > 1) parts.push(line(first, busY, last, busY));
  parts.push(line(first, busY, first, busY + 20));
  parts.push(box(first - 70, busY + 20, 140, 30, ['Meter']));
  parts.push(line(first, busY + 50, first, busY + 70));
  parts.push(box(first - 70, busY + 70, 140, 30, ['Utility grid']));
  const H = busY + 120;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT} role="img" aria-label="Single-line diagram">${parts.join('')}</svg>`;
}

/**
 * Layout plan: roof outlines with edge lengths, obstructions with heights, numbered panels,
 * north arrow and a 5 m scale bar. Metres are drawn at 40 px per metre.
 */
export function layoutPlan(c: Content, panel: PanelSpec | null): string {
  const S = 40;
  const planes = new Map(c.roofPlanes.map((p) => [p.id, p]));
  const pts: Pt[] = [
    ...c.roofPlanes.flatMap((p) => p.polygon),
    ...c.obstructions.flatMap((o) => o.polygon),
  ];
  if (!pts.length) pts.push({ x: 0, y: 0 });
  const minX = Math.min(...pts.map((p) => p.x)) - 2;
  const maxX = Math.max(...pts.map((p) => p.x)) + 2;
  const minY = Math.min(...pts.map((p) => p.y)) - 2;
  const maxY = Math.max(...pts.map((p) => p.y)) + 2;
  const W = Math.round((maxX - minX) * S);
  const H = Math.round((maxY - minY) * S) + 40;
  // Screen coordinates: x right, y down (north up).
  const X = (x: number) => r1((x - minX) * S);
  const Y = (y: number) => r1((maxY - y) * S);
  const poly = (p: Pt[]) => p.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ');
  const out: string[] = [];
  for (const p of c.roofPlanes) {
    out.push(
      `<polygon points="${poly(p.polygon)}" fill="#f4f4f4" stroke="#111" stroke-width="2"/>`,
    );
    const pcx = p.polygon.reduce((s, q) => s + q.x, 0) / p.polygon.length;
    const pcy = p.polygon.reduce((s, q) => s + q.y, 0) / p.polygon.length;
    p.polygon.forEach((a, i) => {
      const b = p.polygon[(i + 1) % p.polygon.length]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.01) return;
      // Label just outside the edge, away from the plane's centre.
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      let nx = -(b.y - a.y) / len;
      let ny = (b.x - a.x) / len;
      if (nx * (mx - pcx) + ny * (my - pcy) < 0) [nx, ny] = [-nx, -ny];
      const side = Math.abs(nx) > Math.abs(ny);
      const anchor = side ? (nx > 0 ? 'start' : 'end') : 'middle';
      const off = side ? 0.15 : 0.45;
      out.push(
        `<text x="${X(mx + nx * off)}" y="${Y(my + ny * off) + 4}" text-anchor="${anchor}" font-size="11" fill="#333">${len.toFixed(2)} m</text>`,
      );
    });
    const cx = p.polygon.reduce((s, q) => s + q.x, 0) / p.polygon.length;
    const cy = p.polygon.reduce((s, q) => s + q.y, 0) / p.polygon.length;
    out.push(
      `<text x="${X(cx)}" y="${Y(cy) - 8}" text-anchor="middle" font-size="12" font-weight="bold">${esc(p.name || 'Plane')}: ${p.pitchDeg}°, facing ${Math.round(p.azimuthDeg)}°</text>`,
    );
  }
  for (const o of c.obstructions) {
    out.push(
      `<polygon points="${poly(o.polygon)}" fill="${o.kind === 'keepout' ? 'none' : '#bbb'}" stroke="#111" stroke-width="1"${o.kind === 'keepout' ? ' stroke-dasharray="6 3"' : ''}/>`,
    );
    const cx = o.polygon.reduce((s, q) => s + q.x, 0) / o.polygon.length;
    const cy = o.polygon.reduce((s, q) => s + q.y, 0) / o.polygon.length;
    out.push(
      `<text x="${X(cx)}" y="${Y(cy) + 4}" text-anchor="middle" font-size="10">${esc(o.kind === 'keepout' ? 'Keep out' : `${o.label || 'Obstruction'} ${o.heightM} m`)}</text>`,
    );
  }
  if (panel) {
    let n = 0;
    for (const pn of c.panels) {
      const plane = planes.get(pn.planeId);
      if (!plane) continue;
      n++;
      const corners = panelCorners(plane, panel, pn);
      const cx = corners.reduce((s, q) => s + q.x, 0) / 4;
      const cy = corners.reduce((s, q) => s + q.y, 0) / 4;
      out.push(
        `<polygon points="${poly(corners)}" fill="#1f3a5f" stroke="#fff" stroke-width="1"/>`,
      );
      out.push(
        `<text x="${X(cx)}" y="${Y(cy) + 4}" text-anchor="middle" font-size="11" fill="#fff">${n}</text>`,
      );
    }
  }
  // North arrow and scale bar.
  out.push(
    `<g transform="translate(${W - 30} 30)"><polygon points="0,-18 7,6 0,0 -7,6" fill="#111"/><text x="0" y="20" text-anchor="middle" font-size="12">N</text></g>`,
  );
  out.push(
    `<g transform="translate(20 ${H - 20})">${line(0, 0, 5 * S, 0)}${line(0, -5, 0, 5)}${line(5 * S, -5, 5 * S, 5)}<text x="${(5 * S) / 2}" y="-6" text-anchor="middle" font-size="11">5 m</text></g>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT} role="img" aria-label="Layout plan">${out.join('')}</svg>`;
}

/** The single-line diagram of a saved version. Fuses are needed from 3 parallel strings (stringFuse). */
export function versionDiagram(
  v: Pick<VersionDetail, 'inverters' | 'battery' | 'strings' | 'bom'>,
  panel: { brand: string; model: string } | null,
): string | null {
  if (!v.inverters.length) return null;
  const fuseA = Number(v.bom.find((l) => l.key === 'fuse')?.item.match(/(\d+) A/)?.[1]) || null;
  return singleLineDiagram({
    panelLabel: panel ? `${panel.brand} ${panel.model}` : 'Panel',
    inverters: v.inverters.map((i) => ({
      label: `${i.brand} ${i.model}`,
      acKw: i.specs.ac_kw,
      type: i.specs.type,
    })),
    // The rating is on the parts list.
    strings: v.strings.map((s) => ({ ...s, fuseA: s.parallel >= 3 ? fuseA : null })),
    battery: v.battery ? { label: `${v.battery.brand} ${v.battery.model}` } : null,
  });
}
