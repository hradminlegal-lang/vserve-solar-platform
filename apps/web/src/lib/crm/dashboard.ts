/**
 * CRM dashboard figures (docs/sales-pipeline.md "Dashboards"): leads by source, stage
 * conversion, average days per stage, pipeline value. Pure; server code feeds it.
 */
import { type Source, SOURCES, type Stage, STAGES } from './stages';

/** Stages before a deal is won. Their deal values make up the pipeline value. */
export const OPEN_STAGES: readonly Stage[] = STAGES.slice(0, STAGES.indexOf('won'));
/** The forward path, without the "lost" exit. */
export const PATH: readonly Stage[] = STAGES.filter((s) => s !== 'lost');

export interface DashLead {
  id: string;
  source: Source;
  stage: Stage;
  createdAt: string;
  valueCentavos: number | null;
}
export interface DashMove {
  leadId: string;
  from: Stage | null;
  to: Stage;
  at: string;
}

export interface Dashboard {
  total: number;
  bySource: { source: Source; count: number }[];
  /** For each stage on the path: leads that got at least that far, and the share of the step before. */
  funnel: { stage: Stage; reached: number; fromPrevious: number | null }[];
  /** Average days spent in each stage, from stays that have ended. */
  daysInStage: { stage: Stage; days: number | null; stays: number }[];
  pipelineValueCentavos: number;
  openLeads: number;
  lost: number;
}

const DAY = 86_400_000;
const pathIndex = (s: Stage | null) => (s && s !== 'lost' ? PATH.indexOf(s) : -1);

/** Index on PATH of the furthest stage a lead reached (now or at any earlier move). */
export function furthestIndex(stage: Stage, moves: DashMove[]): number {
  let far = Math.max(0, pathIndex(stage));
  for (const m of moves) far = Math.max(far, pathIndex(m.to), pathIndex(m.from));
  return far;
}

export function buildDashboard(leads: DashLead[], moves: DashMove[]): Dashboard {
  const byLead = new Map<string, DashMove[]>();
  for (const m of moves) {
    const list = byLead.get(m.leadId) ?? [];
    list.push(m);
    byLead.set(m.leadId, list);
  }

  const sourceCount = new Map<Source, number>();
  const furthest: number[] = [];
  const stay = new Map<Stage, { total: number; n: number }>();

  for (const l of leads) {
    sourceCount.set(l.source, (sourceCount.get(l.source) ?? 0) + 1);
    const ms = (byLead.get(l.id) ?? []).slice().sort((a, b) => a.at.localeCompare(b.at));
    furthest.push(furthestIndex(l.stage, ms));

    // Stays: the lead starts in "new" when created, then each move starts a new stay.
    let current: Stage = 'new';
    let since = l.createdAt;
    for (const m of ms) {
      const days = (Date.parse(m.at) - Date.parse(since)) / DAY;
      if (days >= 0 && current !== 'lost') {
        const s = stay.get(current) ?? { total: 0, n: 0 };
        s.total += days;
        s.n += 1;
        stay.set(current, s);
      }
      current = m.to;
      since = m.at;
    }
  }

  const funnel = PATH.map((stage, i) => ({
    stage,
    reached: furthest.filter((f) => f >= i).length,
    fromPrevious: null as number | null,
  }));
  for (let i = 1; i < funnel.length; i++) {
    const prev = funnel[i - 1]!.reached;
    funnel[i]!.fromPrevious = prev > 0 ? funnel[i]!.reached / prev : null;
  }

  const open = leads.filter((l) => OPEN_STAGES.includes(l.stage));
  return {
    total: leads.length,
    bySource: SOURCES.map((source) => ({ source, count: sourceCount.get(source) ?? 0 }))
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count),
    funnel,
    daysInStage: PATH.map((stage) => {
      const s = stay.get(stage);
      return { stage, days: s ? Math.round((s.total / s.n) * 10) / 10 : null, stays: s?.n ?? 0 };
    }),
    pipelineValueCentavos: open.reduce((a, l) => a + (l.valueCentavos ?? 0), 0),
    openLeads: open.length,
    lost: leads.filter((l) => l.stage === 'lost').length,
  };
}

export const PERIODS = { '30': 30, '90': 90, '365': 365, all: null } as const;
export type Period = keyof typeof PERIODS;
export function periodStart(p: Period, now: Date): string | null {
  const days = PERIODS[p];
  return days === null ? null : new Date(now.getTime() - days * DAY).toISOString();
}
