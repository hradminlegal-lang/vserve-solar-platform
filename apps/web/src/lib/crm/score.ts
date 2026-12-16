/** Lead qualification score (docs/sales-pipeline.md; decisions 2026-12-16). Server code only. */

export interface ScoreSettings {
  pointsPerCheck: number;
  hotMin: number;
  warmMin: number;
}
export const DEFAULT_SCORE_SETTINGS: ScoreSettings = {
  pointsPerCheck: 20,
  hotMin: 80,
  warmMin: 40,
};

export type Band = 'hot' | 'warm' | 'cold';
export const BAND_LABELS: Record<Band, string> = { hot: 'Hot', warm: 'Warm', cold: 'Cold' };

export function band(score: number | null, s: ScoreSettings = DEFAULT_SCORE_SETTINGS): Band | null {
  if (score === null) return null;
  if (score >= s.hotMin) return 'hot';
  if (score >= s.warmMin) return 'warm';
  return 'cold';
}

export function scoreSettingsFromRows(rows: { key: string; value: unknown }[]): ScoreSettings {
  const get = (k: string, d: number) => {
    const v = Number(rows.find((r) => r.key === `crm.score.${k}`)?.value);
    return Number.isFinite(v) ? v : d;
  };
  const s = {
    pointsPerCheck: get('pointsPerCheck', DEFAULT_SCORE_SETTINGS.pointsPerCheck),
    hotMin: get('hotMin', DEFAULT_SCORE_SETTINGS.hotMin),
    warmMin: get('warmMin', DEFAULT_SCORE_SETTINGS.warmMin),
  };
  return s.warmMin <= s.hotMin && s.pointsPerCheck * 5 <= 100 ? s : DEFAULT_SCORE_SETTINGS;
}

export async function loadScoreSettings(): Promise<ScoreSettings> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return DEFAULT_SCORE_SETTINGS;
  try {
    const res = await fetch(`${url}/rest/v1/settings?select=key,value&key=like.crm.score.*`, {
      headers: { apikey: key, authorization: `Bearer ${key}` },
      next: { revalidate: 3600 },
    });
    return res.ok ? scoreSettingsFromRows(await res.json()) : DEFAULT_SCORE_SETTINGS;
  } catch {
    return DEFAULT_SCORE_SETTINGS;
  }
}

export interface ScoreInputs {
  monthlyBillCentavos: number | null;
  monthlyKwh: number | null;
  occupancy: 'owner' | 'tenant' | null;
  budgetCentavos: number | null;
  estimateLowCentavos: number | null;
  timelineMonths: number | null;
  roofSuitable: boolean | null;
}

/** The five checks, in display order. The database trigger (lead_score) is the source of truth. */
export function scoreChecks(l: ScoreInputs): { label: string; met: boolean }[] {
  return [
    { label: 'Has bill data', met: l.monthlyBillCentavos !== null || l.monthlyKwh !== null },
    { label: 'Owns the home', met: l.occupancy === 'owner' },
    {
      label: 'Budget covers the estimate',
      met:
        l.budgetCentavos !== null &&
        l.estimateLowCentavos !== null &&
        l.budgetCentavos >= l.estimateLowCentavos,
    },
    { label: 'Wants it within 3 months', met: l.timelineMonths !== null && l.timelineMonths <= 3 },
    { label: 'Roof suitable', met: l.roofSuitable === true },
  ];
}

/** Same formula as the database's lead_score(); used by the local test stand-in. */
export function computeScore(l: ScoreInputs, s: ScoreSettings = DEFAULT_SCORE_SETTINGS): number {
  return Math.min(100, s.pointsPerCheck * scoreChecks(l).filter((c) => c.met).length);
}
