'use client';

import {
  azimuthFromEave,
  type BomRule,
  cellAt,
  fillPlane,
  type Orientation,
  panelCorners,
  type PanelSpec,
  type PlacedPanel,
  type Pt,
} from '@vserve/calc';
import { Button, Input, NumberInput, Select, WarningBanner } from '@vserve/ui';
import Link from 'next/link';
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  autosaveDesignAction,
  markReadyAction,
  runEnergyAction,
  saveDesignVersionAction,
  signOffAction,
} from '@/lib/studio/actions';
import { Autosaver, type SaveState } from '@/lib/studio/autosave';
import type { Content, Equipment, Obstruction, Plane } from '@/lib/studio/content';
import type { EnergyReport } from '@/lib/studio/energy';
import type { Signer } from '@/lib/studio/signers';
import { ElectricalPanel } from './electrical-panel';
import { PartsPanel } from './parts-panel';
import { BUCKET_CLASS, EnergyPanel, lossBucket } from './energy-panel';
import { commit, type History, redo, start, undo } from '@/lib/studio/history';

type Tool = 'select' | 'plane' | 'obstruction' | 'keepout' | 'panels' | 'eave';
type Sel = { kind: 'plane' | 'obstruction'; id: string } | null;
type Action = { type: 'commit'; next: Content } | { type: 'undo' } | { type: 'redo' };

const reducer = (h: History<Content>, a: Action) =>
  a.type === 'commit' ? commit(h, a.next) : a.type === 'undo' ? undo(h) : redo(h);
const newId = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;
const snap = (v: number) => Math.round(v * 10) / 10;
const pts = (poly: Pt[]) => poly.map((p) => `${p.x},${p.y}`).join(' ');
const centroid = (poly: Pt[]) => ({
  x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
  y: poly.reduce((s, p) => s + p.y, 0) / poly.length,
});

const layoutKey = (c: Content) =>
  JSON.stringify([c.roofPlanes, c.obstructions, c.panels, c.panelModelId]);

export interface Settings {
  edgeSetbackM: number;
  ridgeSetbackM: number;
  gapM: number;
}

/** All panels drawn once per content change; panning moves only the parent transform. */
const PanelLayer = memo(function PanelLayer({
  content,
  spec,
  losses,
}: {
  content: Content;
  spec: PanelSpec | null;
  /** Shading loss per panel (heat map), or null. */
  losses: number[] | null;
}) {
  if (!spec) return null;
  const planes = new Map(content.roofPlanes.map((p) => [p.id, p]));
  return (
    <g data-layer="panels">
      {content.panels.map((pn, i) => {
        const plane = planes.get(pn.planeId);
        if (!plane) return null;
        const loss = losses?.[i];
        const corners = panelCorners(plane, spec, pn);
        if (loss === undefined)
          return (
            <polygon
              key={i}
              points={pts(corners)}
              className="fill-navy stroke-sun"
              strokeWidth={0.03}
              data-panel={i}
            />
          );
        const c = centroid(corners);
        return (
          <g key={i}>
            <polygon
              points={pts(corners)}
              className={BUCKET_CLASS[lossBucket(loss)]}
              strokeWidth={0.05}
              data-panel={i}
              data-loss={loss}
            >
              <title>{`Panel ${i + 1}: ${loss.toFixed(1)}% shading loss`}</title>
            </polygon>
            {/* The world is drawn with y up, so the label is flipped back. */}
            <text
              x={c.x}
              y={-c.y}
              transform="scale(1 -1)"
              textAnchor="middle"
              dominantBaseline="middle"
              className="pointer-events-none fill-ink"
              fontSize={0.32}
            >
              {loss.toFixed(loss < 10 ? 1 : 0)}
            </text>
          </g>
        );
      })}
    </g>
  );
});

export function StudioApp({
  slug,
  designId,
  designName,
  initial,
  versions,
  equipment,
  bomRules,
  signers,
  signedOff,
  status: initialStatus,
  settings,
  canEdit,
  savedEnergy,
}: {
  slug: string;
  designId: string;
  designName: string;
  initial: Content;
  versions: { version: number; createdAt: string; panelCount: number; kwp: number }[];
  equipment: Equipment;
  bomRules: BomRule[];
  signers: Signer[];
  signedOff: { version: number; at: string; prcNo: string; name: string | null } | null;
  status: 'draft' | 'ready' | 'signed_off';
  settings: Settings;
  canEdit: boolean;
  savedEnergy: EnergyReport | null;
}) {
  const [h, dispatch] = useReducer(reducer, initial, start);
  const content = h.present;
  const [tool, setTool] = useState<Tool>('select');
  const [sel, setSel] = useState<Sel>(null);
  const [draw, setDraw] = useState<Pt[]>([]);
  const [save, setSave] = useState<SaveState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [wide, setWide] = useState(true);
  const [rect, setRect] = useState({ w: '8', d: '5', pitch: '20', az: '180' });
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const view = useRef({ tx: 400, ty: 300, s: 40 });
  const drag = useRef<{
    kind: 'pan' | 'vertex';
    x: number;
    y: number;
    planeId?: string;
    idx?: number;
    moved?: boolean;
  } | null>(null);
  const [vertexPreview, setVertexPreview] = useState<{
    planeId: string;
    idx: number;
    p: Pt;
  } | null>(null);
  const readOnly = !canEdit || !wide;
  const [energy, setEnergy] = useState<{
    report: EnergyReport;
    key: string;
    label: string | null;
  } | null>(() =>
    savedEnergy
      ? {
          report: savedEnergy,
          key: layoutKey(initial),
          label: `Saved with version ${versions[0]?.version ?? ''}.`,
        }
      : null,
  );
  const [energyBusy, setEnergyBusy] = useState(false);
  const [energyError, setEnergyError] = useState<string | null>(null);
  const [heatMap, setHeatMap] = useState(false);
  const energyStale = !!energy && energy.key !== layoutKey(content);

  const products = equipment.panels;
  const product = products.find((p) => p.id === content.panelModelId) ?? null;
  const [status, setStatus] = useState(initialStatus);
  const [signLicence, setSignLicence] = useState(signers[0]?.licenceId ?? '');
  const [signConfirm, setSignConfirm] = useState(false);
  const signOff = async () => {
    setMessage(null);
    const r = await signOffAction(slug, designId, signLicence).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    if (r.ok) {
      setStatus('signed_off');
      setMessage(`Saved: version ${r.version} is signed off.`);
      setSignConfirm(false);
    } else setMessage(r.message);
  };
  const spec: PanelSpec | null = product
    ? { widthM: product.widthM, heightM: product.heightM, watts: product.watts }
    : null;
  const kwp = product ? (content.panels.length * product.watts) / 1000 : 0;

  const autosaver = useMemo(
    () =>
      new Autosaver<Content>(
        async (c) => (await autosaveDesignAction(designId, c).catch(() => ({ ok: false }))).ok,
        setSave,
      ),
    [designId],
  );
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!readOnly) autosaver.change(content);
  }, [content, autosaver, readOnly]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (autosaver.pending) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [autosaver]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const set = useCallback((next: Content) => dispatch({ type: 'commit', next }), []);
  const applyView = () => {
    const v = view.current;
    worldRef.current?.setAttribute('transform', `translate(${v.tx} ${v.ty}) scale(${v.s} ${-v.s})`);
  };
  useEffect(applyView, []);

  const toWorld = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = view.current;
    return { x: (e.clientX - r.left - v.tx) / v.s, y: -(e.clientY - r.top - v.ty) / v.s };
  };

  const selectedPlane =
    sel?.kind === 'plane' ? (content.roofPlanes.find((p) => p.id === sel.id) ?? null) : null;
  const selectedObs =
    sel?.kind === 'obstruction'
      ? (content.obstructions.find((o) => o.id === sel.id) ?? null)
      : null;

  const updatePlane = (id: string, patch: Partial<Plane>, clearPanels = false) =>
    set({
      ...content,
      roofPlanes: content.roofPlanes.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      panels: clearPanels ? content.panels.filter((pn) => pn.planeId !== id) : content.panels,
    });
  const updateObs = (id: string, patch: Partial<Obstruction>) =>
    set({
      ...content,
      obstructions: content.obstructions.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    });

  const finishShape = (points: Pt[]) => {
    setDraw([]);
    if (points.length < 3) return;
    if (tool === 'plane') {
      const id = newId('p');
      set({
        ...content,
        roofPlanes: [
          ...content.roofPlanes,
          {
            id,
            name: `Plane ${content.roofPlanes.length + 1}`,
            polygon: points,
            pitchDeg: 20,
            azimuthDeg: 180,
            setbacks: { edgeM: settings.edgeSetbackM, ridgeM: settings.ridgeSetbackM },
            orientation: 'auto',
            source: 'manual',
          },
        ],
      });
      setSel({ kind: 'plane', id });
    } else {
      const id = newId('o');
      set({
        ...content,
        obstructions: [
          ...content.obstructions,
          {
            id,
            kind: tool === 'keepout' ? 'keepout' : 'obstruction',
            label: '',
            polygon: points,
            heightM: tool === 'keepout' ? 0 : 1,
          },
        ],
      });
      setSel({ kind: 'obstruction', id });
    }
    setTool('select');
  };

  const fill = (planes: Plane[]) => {
    if (!spec) return setMessage('Choose a panel model first.');
    setMessage(null);
    const ids = new Set(planes.map((p) => p.id));
    const placed: PlacedPanel[] = content.panels.filter((p) => !ids.has(p.planeId));
    for (const plane of planes)
      placed.push(...fillPlane(plane, spec, content.obstructions, content.gapM).panels);
    set({ ...content, panels: placed });
  };

  const addRect = () => {
    const w = Number(rect.w);
    const d = Number(rect.d);
    const pitch = Number(rect.pitch);
    const az = Number(rect.az);
    if (
      !(
        w > 0.5 &&
        w <= 100 &&
        d > 0.5 &&
        d <= 100 &&
        pitch >= 0 &&
        pitch <= 70 &&
        az >= 0 &&
        az <= 360
      )
    )
      return setMessage('Width and depth from 0.5 to 100 m, slope 0–70°, facing 0–360°.');
    setMessage(null);
    const r = (az * Math.PI) / 180;
    const down = { x: Math.sin(r), y: Math.cos(r) };
    const along = { x: Math.cos(r), y: -Math.sin(r) };
    const hd = d * Math.cos((pitch * Math.PI) / 180);
    const maxX = Math.max(0, ...content.roofPlanes.flatMap((p) => p.polygon.map((q) => q.x)));
    const off = content.roofPlanes.length ? maxX + 2 : 0;
    const P = (u: number, v: number): Pt => ({
      x: off + along.x * u - down.x * v,
      y: along.y * u - down.y * v,
    });
    const id = newId('p');
    set({
      ...content,
      roofPlanes: [
        ...content.roofPlanes,
        {
          id,
          name: `Plane ${content.roofPlanes.length + 1}`,
          polygon: [P(0, 0), P(w, 0), P(w, hd), P(0, hd)],
          pitchDeg: pitch,
          azimuthDeg: az,
          setbacks: { edgeM: settings.edgeSetbackM, ridgeM: settings.ridgeSetbackM },
          orientation: 'auto',
          source: 'manual',
        },
      ],
    });
    setSel({ kind: 'plane', id });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const target = e.target as Element;
    const p = toWorld(e);
    if (!readOnly && (tool === 'plane' || tool === 'obstruction' || tool === 'keepout')) {
      const q = { x: snap(p.x), y: snap(p.y) };
      const firstPt = draw[0];
      if (
        firstPt &&
        draw.length >= 3 &&
        Math.hypot(firstPt.x - q.x, firstPt.y - q.y) * view.current.s < 12
      )
        return finishShape(draw);
      return setDraw([...draw, q]);
    }
    const vIdx = target.getAttribute('data-vertex');
    if (!readOnly && tool === 'select' && vIdx !== null && selectedPlane) {
      drag.current = {
        kind: 'vertex',
        x: e.clientX,
        y: e.clientY,
        planeId: selectedPlane.id,
        idx: Number(vIdx),
      };
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }
    if (!readOnly && tool === 'panels' && spec) {
      const pi = target.getAttribute('data-panel');
      if (pi !== null)
        return set({ ...content, panels: content.panels.filter((_, i) => i !== Number(pi)) });
      for (const plane of content.roofPlanes) {
        const orient: Orientation =
          content.panels.find((x) => x.planeId === plane.id)?.orientation ??
          (plane.orientation === 'landscape' ? 'landscape' : 'portrait');
        const c = cellAt(
          plane,
          spec,
          content.obstructions,
          content.gapM,
          orient,
          p,
          content.panels,
        );
        if (c) return set({ ...content, panels: [...content.panels, c] });
      }
      return;
    }
    if (!readOnly && tool === 'eave' && selectedPlane) {
      const poly = selectedPlane.polygon;
      let best = -1;
      let bestD = Infinity;
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length]!;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) /
              ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1),
          ),
        );
        const d = Math.hypot(a.x + t * (b.x - a.x) - p.x, a.y + t * (b.y - a.y) - p.y);
        if (d < bestD) [best, bestD] = [i, d];
      });
      if (best >= 0 && bestD * view.current.s < 15) {
        const az = Math.round(
          azimuthFromEave(poly[best]!, poly[(best + 1) % poly.length]!, centroid(poly)),
        );
        updatePlane(selectedPlane.id, { azimuthDeg: az % 360 }, true);
        setTool('select');
      }
      return;
    }
    const planeId = target.getAttribute('data-plane');
    const obsId = target.getAttribute('data-obstruction');
    if (planeId) setSel({ kind: 'plane', id: planeId });
    else if (obsId) setSel({ kind: 'obstruction', id: obsId });
    drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, moved: false };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      view.current.tx += e.clientX - d.x;
      view.current.ty += e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      d.moved = true;
      applyView();
    } else {
      const p = toWorld(e);
      setVertexPreview({ planeId: d.planeId!, idx: d.idx!, p: { x: snap(p.x), y: snap(p.y) } });
    }
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    if (
      d?.kind === 'pan' &&
      !d.moved &&
      !(e.target as Element).getAttribute('data-plane') &&
      !(e.target as Element).getAttribute('data-obstruction')
    )
      setSel(null);
    if (d?.kind === 'vertex' && vertexPreview) {
      const plane = content.roofPlanes.find((p) => p.id === d.planeId)!;
      updatePlane(
        plane.id,
        { polygon: plane.polygon.map((q, i) => (i === d.idx ? vertexPreview.p : q)) },
        true,
      );
      setVertexPreview(null);
    }
  };
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = view.current;
    const k = Math.exp(-e.deltaY * 0.0015);
    const s = Math.min(400, Math.max(4, v.s * k));
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    v.tx = mx - ((mx - v.tx) * s) / v.s;
    v.ty = my - ((my - v.ty) * s) / v.s;
    v.s = s;
    applyView();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (e.key === 'Escape') setDraw([]);
      else if (e.key === 'Enter' && draw.length >= 3) finishShape(draw);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const saveVersion = async () => {
    setMessage(null);
    await autosaver.flush();
    const r = await saveDesignVersionAction(slug, designId, content).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    setMessage(r.ok ? `Saved as version ${r.version}.` : r.message);
    if (r.ok) setStatus('draft');
    if (r.ok && r.energy)
      setEnergy({
        report: r.energy,
        key: layoutKey(content),
        label: `Saved with version ${r.version}.`,
      });
  };

  const saveAndMarkReady = async () => {
    setMessage(null);
    await autosaver.flush();
    const r = await saveDesignVersionAction(slug, designId, content).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    if (!r.ok) return setMessage(r.message);
    if (r.energy)
      setEnergy({
        report: r.energy,
        key: layoutKey(content),
        label: `Saved with version ${r.version}.`,
      });
    const m = await markReadyAction(slug, designId).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    if (m.ok) {
      setStatus('ready');
      setMessage(`Saved as version ${r.version}. Ready for quote.`);
    } else {
      setStatus('draft');
      setMessage(`Saved as version ${r.version}. ${m.message}`);
    }
  };

  const runEnergy = async () => {
    setEnergyBusy(true);
    setEnergyError(null);
    const key = layoutKey(content);
    const r = await runEnergyAction(designId, content).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    setEnergyBusy(false);
    if (r.ok)
      setEnergy({ report: r.value, key, label: 'Not saved yet: save a version to keep it.' });
    else setEnergyError(r.message);
  };

  const shownPlanes = content.roofPlanes.map((p) =>
    vertexPreview && vertexPreview.planeId === p.id
      ? { ...p, polygon: p.polygon.map((q, i) => (i === vertexPreview.idx ? vertexPreview.p : q)) }
      : p,
  );
  const perPlane = new Map<string, number>();
  for (const pn of content.panels) perPlane.set(pn.planeId, (perPlane.get(pn.planeId) ?? 0) + 1);
  const saveText = {
    idle: '',
    waiting: 'Unsaved changes',
    saving: 'Saving…',
    saved: 'Autosaved',
    error: 'Not saved. Retrying…',
  }[save];
  const toolBtn = (t: Tool, label: string) => (
    <Button
      key={t}
      variant={tool === t ? 'primary' : 'secondary'}
      onClick={() => (setDraw([]), setTool(t))}
      aria-pressed={tool === t}
    >
      {label}
    </Button>
  );

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-extrabold">{designName}</h1>
        <span
          className="rounded-full border border-line px-3 py-1 text-sm font-bold"
          data-testid="design-status"
        >
          {{ draft: 'Draft', ready: 'Ready for quote', signed_off: 'Signed off' }[status]}
        </span>
        <span role="status" aria-live="polite" className="text-sm text-muted">
          {saveText}
        </span>
        {!readOnly ? (
          <div className="ml-auto flex gap-2">
            <Button
              variant="ghost"
              onClick={() => dispatch({ type: 'undo' })}
              disabled={!h.past.length}
            >
              Undo
            </Button>
            <Button
              variant="ghost"
              onClick={() => dispatch({ type: 'redo' })}
              disabled={!h.future.length}
            >
              Redo
            </Button>
            <Button variant="secondary" onClick={saveAndMarkReady}>
              Save and mark ready
            </Button>
            <Button onClick={saveVersion}>Save version</Button>
          </div>
        ) : null}
      </header>
      {status === 'signed_off' && signedOff ? (
        <WarningBanner tone="good" title={`Version ${signedOff.version} is signed off`}>
          By {signedOff.name ?? 'a licensed engineer'}, PRC REE No. {signedOff.prcNo}, on{' '}
          {new Date(signedOff.at).toLocaleString('en-PH', {
            timeZone: 'Asia/Manila',
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
          . Saving changes starts a new draft version; the signed one stays as it is.
        </WarningBanner>
      ) : null}
      {status === 'ready' && signers.length && canEdit ? (
        <section
          aria-label="Engineer sign-off"
          className="flex flex-wrap items-end gap-3 rounded-[10px] border border-line p-3"
        >
          {signers.length > 1 ? (
            <Select
              label="Sign with licence"
              value={signLicence}
              onChange={(e) => setSignLicence(e.target.value)}
              options={signers.map((s) => ({
                value: s.licenceId,
                label: `${s.fullName}, PRC REE No. ${s.licenceNo}`,
              }))}
            />
          ) : (
            <p className="text-sm">
              Signing as {signers[0]!.fullName}, PRC REE No. {signers[0]!.licenceNo}.
            </p>
          )}
          <label className="flex min-h-12 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={signConfirm}
              onChange={(e) => setSignConfirm(e.target.checked)}
            />
            I reviewed the saved version and its report.
          </label>
          <Button onClick={signOff} disabled={!signConfirm || !signLicence}>
            Sign off
          </Button>
        </section>
      ) : null}
      {!wide ? (
        <WarningBanner title="View only on phones">
          Open the studio on a computer to change the design.
        </WarningBanner>
      ) : null}
      {message ? (
        <WarningBanner
          tone={message.startsWith('Saved') && !/Fix|first/.test(message) ? 'good' : 'bad'}
          title={message}
        />
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[13rem_1fr_19rem]">
        {!readOnly ? (
          <nav aria-label="Tools" className="flex flex-col gap-2">
            {toolBtn('select', 'Select and move')}
            {toolBtn('plane', 'Draw roof plane')}
            {toolBtn('obstruction', 'Draw obstruction')}
            {toolBtn('keepout', 'Draw keep-out zone')}
            {toolBtn('panels', 'Add or remove panels')}
            <p className="text-xs text-muted">
              {tool === 'select'
                ? 'Drag the empty area to pan; scroll to zoom. Drag corner dots to reshape. Ctrl+Z undoes.'
                : tool === 'panels'
                  ? 'Click a panel to remove it, or an empty spot on a plane to add one.'
                  : tool === 'eave'
                    ? 'Click the lower (eave) edge of the plane.'
                    : 'Click to add corners (snaps to 10 cm). Click the first corner or press Enter to finish; Esc cancels.'}
            </p>
            <fieldset
              className="mt-2 flex flex-col gap-2 rounded-[10px] border border-line p-2"
              aria-label="Add a rectangular plane"
            >
              <legend className="px-1 text-sm font-bold">Rectangular plane</legend>
              <NumberInput
                label="Width along the eave"
                unit="m"
                value={rect.w}
                onChange={(e) => setRect({ ...rect, w: e.target.value })}
              />
              <NumberInput
                label="Depth up the slope"
                unit="m"
                value={rect.d}
                onChange={(e) => setRect({ ...rect, d: e.target.value })}
              />
              <NumberInput
                label="Slope"
                unit="°"
                value={rect.pitch}
                onChange={(e) => setRect({ ...rect, pitch: e.target.value })}
              />
              <NumberInput
                label="Faces (0 N, 90 E, 180 S)"
                unit="°"
                value={rect.az}
                onChange={(e) => setRect({ ...rect, az: e.target.value })}
              />
              <Button variant="secondary" onClick={addRect}>
                Add plane
              </Button>
            </fieldset>
          </nav>
        ) : (
          <div className="hidden lg:block" />
        )}

        <div className="relative h-[60vh] min-h-[420px] overflow-hidden rounded-[10px] border border-line bg-sunken">
          <svg
            ref={svgRef}
            className="h-full w-full touch-none select-none"
            role="img"
            aria-label={`Roof plan: ${content.roofPlanes.length} planes, ${content.panels.length} panels`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheel={onWheel}
          >
            <defs>
              <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse">
                <path d="M 1 0 L 0 0 0 1" fill="none" className="stroke-line" strokeWidth={0.02} />
              </pattern>
            </defs>
            <g ref={worldRef}>
              <rect x={-500} y={-500} width={1000} height={1000} fill="url(#grid)" />
              {shownPlanes.map((p) => (
                <polygon
                  key={p.id}
                  points={pts(p.polygon)}
                  data-plane={p.id}
                  className={
                    sel?.id === p.id ? 'fill-sun-soft stroke-sun' : 'fill-surface stroke-ink'
                  }
                  strokeWidth={0.06}
                  fillOpacity={0.9}
                />
              ))}
              {content.obstructions.map((o) => (
                <polygon
                  key={o.id}
                  points={pts(o.polygon)}
                  data-obstruction={o.id}
                  className={
                    o.kind === 'keepout' ? 'fill-bad/20 stroke-bad' : 'fill-ink/40 stroke-ink'
                  }
                  strokeDasharray={o.kind === 'keepout' ? '0.2 0.1' : undefined}
                  strokeWidth={sel?.id === o.id ? 0.1 : 0.04}
                />
              ))}
              <PanelLayer
                content={content}
                spec={spec}
                losses={heatMap && energy && !energyStale ? energy.report.panelLossPct : null}
              />
              {!readOnly && tool === 'select' && selectedPlane
                ? (vertexPreview?.planeId === selectedPlane.id
                    ? shownPlanes.find((p) => p.id === selectedPlane.id)!
                    : selectedPlane
                  ).polygon.map((q, i) => (
                    <circle
                      key={i}
                      cx={q.x}
                      cy={q.y}
                      r={6 / view.current.s}
                      className="fill-sun stroke-ink"
                      strokeWidth={0.03}
                      data-vertex={i}
                      style={{ cursor: 'move' }}
                    />
                  ))
                : null}
              {draw.length ? (
                <polyline
                  points={pts(draw)}
                  fill="none"
                  className="stroke-sun"
                  strokeWidth={0.08}
                />
              ) : null}
              {draw.map((q, i) => (
                <circle key={i} cx={q.x} cy={q.y} r={4 / view.current.s} className="fill-sun" />
              ))}
            </g>
          </svg>
          <p className="pointer-events-none absolute bottom-2 left-2 rounded bg-surface/90 px-2 py-1 text-xs">
            Grid: 1 m. Satellite map comes with the Google Maps key.
          </p>
        </div>

        <aside aria-label="System" className="flex flex-col gap-3">
          <section
            className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
            aria-labelledby="sys"
          >
            <h2 id="sys" className="font-bold">
              System
            </h2>
            <Select
              label="Panel model"
              value={content.panelModelId ?? ''}
              disabled={readOnly}
              onChange={(e) =>
                set({ ...content, panelModelId: e.target.value || null, panels: [] })
              }
              options={[
                { value: '', label: products.length ? 'Choose a panel' : 'No panels yet' },
                ...products.map((p) => ({
                  value: p.id,
                  label: `${p.brand} ${p.model} (${p.watts} W)`,
                })),
              ]}
            />
            <Link
              href={`/w/${slug}/designs/panels`}
              className="text-sm underline underline-offset-4"
            >
              Equipment catalogue
            </Link>
            <p className="text-2xl font-extrabold tabular-nums" data-testid="totals">
              {content.panels.length} panels · {kwp.toFixed(2)} kWp
            </p>
            <ul className="text-sm">
              {content.roofPlanes.map((p) => (
                <li key={p.id}>
                  {p.name || 'Plane'}: {perPlane.get(p.id) ?? 0} panels
                </li>
              ))}
            </ul>
            {!readOnly ? (
              <Button
                variant="secondary"
                onClick={() => fill(content.roofPlanes)}
                disabled={!content.roofPlanes.length}
              >
                Fill all planes
              </Button>
            ) : null}
          </section>

          {selectedPlane ? (
            <section
              className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
              aria-labelledby="plane"
            >
              <h2 id="plane" className="font-bold">
                Roof plane
              </h2>
              <Input
                label="Name"
                value={selectedPlane.name}
                disabled={readOnly}
                onChange={(e) =>
                  updatePlane(selectedPlane.id, { name: e.target.value.slice(0, 60) })
                }
              />
              <NumberInput
                label="Slope"
                unit="°"
                value={String(selectedPlane.pitchDeg)}
                disabled={readOnly}
                min="0"
                max="70"
                onChange={(e) =>
                  Number(e.target.value) >= 0 &&
                  Number(e.target.value) <= 70 &&
                  updatePlane(selectedPlane.id, { pitchDeg: Number(e.target.value) }, true)
                }
              />
              <NumberInput
                label="Faces (azimuth)"
                unit="°"
                value={String(selectedPlane.azimuthDeg)}
                disabled={readOnly}
                min="0"
                max="360"
                onChange={(e) =>
                  Number(e.target.value) >= 0 &&
                  Number(e.target.value) <= 360 &&
                  updatePlane(selectedPlane.id, { azimuthDeg: Number(e.target.value) }, true)
                }
              />
              {!readOnly ? (
                <Button variant="ghost" onClick={() => setTool('eave')}>
                  Take azimuth from the eave edge
                </Button>
              ) : null}
              <NumberInput
                label="Edge setback"
                unit="m"
                step="0.05"
                value={String(selectedPlane.setbacks.edgeM)}
                disabled={readOnly}
                onChange={(e) =>
                  Number(e.target.value) >= 0 &&
                  Number(e.target.value) <= 3 &&
                  updatePlane(
                    selectedPlane.id,
                    { setbacks: { ...selectedPlane.setbacks, edgeM: Number(e.target.value) } },
                    true,
                  )
                }
              />
              <NumberInput
                label="Ridge setback"
                unit="m"
                step="0.05"
                value={String(selectedPlane.setbacks.ridgeM)}
                disabled={readOnly}
                onChange={(e) =>
                  Number(e.target.value) >= 0 &&
                  Number(e.target.value) <= 3 &&
                  updatePlane(
                    selectedPlane.id,
                    { setbacks: { ...selectedPlane.setbacks, ridgeM: Number(e.target.value) } },
                    true,
                  )
                }
              />
              <Select
                label="Panel orientation"
                value={selectedPlane.orientation}
                disabled={readOnly}
                onChange={(e) =>
                  updatePlane(
                    selectedPlane.id,
                    { orientation: e.target.value as Plane['orientation'] },
                    true,
                  )
                }
                options={[
                  { value: 'auto', label: 'Whichever fits more' },
                  { value: 'portrait', label: 'Portrait' },
                  { value: 'landscape', label: 'Landscape' },
                ]}
              />
              {!readOnly ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => fill([selectedPlane])}>
                    Fill this plane
                  </Button>
                  <Button variant="ghost" onClick={() => updatePlane(selectedPlane.id, {}, true)}>
                    Clear panels
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      set({
                        ...content,
                        roofPlanes: content.roofPlanes.filter((p) => p.id !== selectedPlane.id),
                        panels: content.panels.filter((p) => p.planeId !== selectedPlane.id),
                      });
                      setSel(null);
                    }}
                  >
                    Delete plane
                  </Button>
                </div>
              ) : null}
            </section>
          ) : null}

          {selectedObs ? (
            <section
              className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
              aria-labelledby="obs"
            >
              <h2 id="obs" className="font-bold">
                {selectedObs.kind === 'keepout' ? 'Keep-out zone' : 'Obstruction'}
              </h2>
              <Input
                label="Label"
                value={selectedObs.label}
                disabled={readOnly}
                onChange={(e) => updateObs(selectedObs.id, { label: e.target.value.slice(0, 60) })}
              />
              {selectedObs.kind === 'obstruction' ? (
                <NumberInput
                  label="Height above the eave"
                  unit="m"
                  step="0.1"
                  value={String(selectedObs.heightM)}
                  disabled={readOnly}
                  onChange={(e) =>
                    Number(e.target.value) >= 0 &&
                    Number(e.target.value) <= 100 &&
                    updateObs(selectedObs.id, { heightM: Number(e.target.value) })
                  }
                />
              ) : null}
              {!readOnly ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    set({
                      ...content,
                      obstructions: content.obstructions.filter((o) => o.id !== selectedObs.id),
                    });
                    setSel(null);
                  }}
                >
                  Delete
                </Button>
              ) : null}
            </section>
          ) : null}

          <EnergyPanel
            report={energy?.report ?? null}
            label={energy?.label ?? null}
            stale={energyStale}
            running={energyBusy}
            error={energyError}
            canRun={!readOnly && content.panels.length > 0}
            onRun={runEnergy}
            heatMap={heatMap}
            onHeatMap={setHeatMap}
          />

          <section
            className="flex flex-col gap-1 rounded-[10px] border border-line p-3 text-sm"
            aria-labelledby="versions"
          >
            <h2 id="versions" className="font-bold">
              Versions
            </h2>
            {versions.length ? (
              <ul>
                {versions.map((v) => (
                  <li key={v.version}>
                    <Link
                      href={`/w/${slug}/designs/${designId}/report?v=${v.version}`}
                      className="inline-flex min-h-12 items-center underline underline-offset-4"
                    >
                      Version {v.version}
                    </Link>
                    : {v.panelCount} panels, {v.kwp.toFixed(2)} kWp ·{' '}
                    {new Date(v.createdAt).toLocaleString('en-PH', {
                      timeZone: 'Asia/Manila',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">No saved versions yet.</p>
            )}
          </section>
          <p className="text-xs text-muted">
            Data sources: roof drawn by hand; no satellite imagery or Solar API data yet; energy and
            shading as listed above. Design estimate. Final design verified on site and signed by a
            licensed engineer.
          </p>
        </aside>
      </div>
      <ElectricalPanel
        slug={slug}
        content={content}
        equipment={equipment}
        readOnly={readOnly}
        onChange={(electrical) => set({ ...content, electrical })}
      />
      <PartsPanel
        slug={slug}
        content={content}
        equipment={equipment}
        rules={bomRules}
        readOnly={readOnly}
        onChange={(parts) => set({ ...content, parts })}
      />
    </div>
  );
}
