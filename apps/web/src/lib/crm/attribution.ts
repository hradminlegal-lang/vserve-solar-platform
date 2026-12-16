/**
 * Cost per lead, per site survey and per won project, by campaign and by source
 * (prompt 08; docs/sales-pipeline.md "Dashboards"). Pure; server code feeds it.
 */
import { type DashLead, type DashMove, furthestIndex, PATH } from './dashboard';
import type { Source } from './stages';

export interface CampaignSpend {
  id: string;
  name: string;
  channel: 'meta' | 'google' | 'tiktok' | 'print' | 'event' | 'other';
  spend: Record<string, number>; // "YYYY-MM" -> centavos
}
export type AttrLead = DashLead & { campaignId: string | null };

export interface AttrRow {
  key: string;
  label: string;
  spendCentavos: number | null;
  leads: number;
  surveys: number;
  won: number;
  perLead: number | null;
  perSurvey: number | null;
  perWon: number | null;
}

/** Which lead source an ad channel's spend belongs to. Other channels have no matching source. */
export const CHANNEL_SOURCE: Partial<Record<CampaignSpend['channel'], Source>> = {
  meta: 'meta_ads',
  google: 'google_ads',
};

const SURVEY = PATH.indexOf('site_survey');
const WON = PATH.indexOf('won');

/** Months ("YYYY-MM", Manila time) from `since` to `now`; null means every month. */
export function periodMonths(since: string | null, now: Date): Set<string> | null {
  if (!since) return null;
  const month = (d: Date) => new Date(d.getTime() + 8 * 3_600_000).toISOString().slice(0, 7);
  const out = new Set<string>();
  const end = month(now);
  let [y, m] = month(new Date(since)).split('-').map(Number) as [number, number];
  for (let guard = 0; guard < 600; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.add(key);
    if (key >= end) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export function spendIn(c: CampaignSpend, months: Set<string> | null): number {
  return Object.entries(c.spend).reduce(
    (a, [k, v]) => (months === null || months.has(k) ? a + v : a),
    0,
  );
}

const per = (spend: number | null, n: number) =>
  spend === null || n === 0 ? null : Math.round(spend / n);

function row(
  key: string,
  label: string,
  spend: number | null,
  counts: { leads: number; surveys: number; won: number },
): AttrRow {
  return {
    key,
    label,
    spendCentavos: spend,
    ...counts,
    perLead: per(spend, counts.leads),
    perSurvey: per(spend, counts.surveys),
    perWon: per(spend, counts.won),
  };
}

export function buildAttribution(
  leads: AttrLead[],
  moves: DashMove[],
  campaigns: CampaignSpend[],
  months: Set<string> | null,
  sourceLabel: (s: Source) => string,
): { byCampaign: AttrRow[]; bySource: AttrRow[] } {
  const movesBy = new Map<string, DashMove[]>();
  for (const m of moves) movesBy.set(m.leadId, [...(movesBy.get(m.leadId) ?? []), m]);
  const blank = () => ({ leads: 0, surveys: 0, won: 0 });
  const byCampaign = new Map<string | null, ReturnType<typeof blank>>();
  const bySource = new Map<Source, ReturnType<typeof blank>>();
  for (const l of leads) {
    const far = furthestIndex(l.stage, movesBy.get(l.id) ?? []);
    for (const c of [
      byCampaign.get(l.campaignId) ?? byCampaign.set(l.campaignId, blank()).get(l.campaignId)!,
      bySource.get(l.source) ?? bySource.set(l.source, blank()).get(l.source)!,
    ]) {
      c.leads += 1;
      if (far >= SURVEY) c.surveys += 1;
      if (far >= WON) c.won += 1;
    }
  }

  const campaignRows = campaigns
    .map((c) => row(c.id, c.name, spendIn(c, months), byCampaign.get(c.id) ?? blank()))
    .filter((r) => r.leads > 0 || (r.spendCentavos ?? 0) > 0)
    .sort((a, b) => (b.spendCentavos ?? 0) - (a.spendCentavos ?? 0) || b.leads - a.leads);
  const none = byCampaign.get(null);
  if (none) campaignRows.push(row('none', 'No campaign', null, none));

  const sourceSpend = new Map<Source, number>();
  for (const c of campaigns) {
    const s = CHANNEL_SOURCE[c.channel];
    if (s) sourceSpend.set(s, (sourceSpend.get(s) ?? 0) + spendIn(c, months));
  }
  const sources = new Set<Source>([
    ...bySource.keys(),
    ...[...sourceSpend.entries()].filter(([, v]) => v > 0).map(([k]) => k),
  ]);
  const sourceRows = [...sources]
    .map((s) =>
      row(
        s,
        sourceLabel(s),
        sourceSpend.has(s) ? sourceSpend.get(s)! : null,
        bySource.get(s) ?? blank(),
      ),
    )
    .sort((a, b) => b.leads - a.leads);

  return { byCampaign: campaignRows, bySource: sourceRows };
}
