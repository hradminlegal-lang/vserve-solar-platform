import { describe, expect, it } from 'vitest';
import { band, DEFAULT_SCORE_SETTINGS, scoreSettingsFromRows } from './score';

describe('score bands', () => {
  it('Hot 80+, Warm 40–79, Cold below 40', () => {
    expect(band(100)).toBe('hot');
    expect(band(80)).toBe('hot');
    expect(band(79)).toBe('warm');
    expect(band(40)).toBe('warm');
    expect(band(39)).toBe('cold');
    expect(band(0)).toBe('cold');
    expect(band(null)).toBeNull();
  });
  it('reads settings rows and rejects nonsense', () => {
    expect(scoreSettingsFromRows([{ key: 'crm.score.hotMin', value: '75' }])).toEqual({
      ...DEFAULT_SCORE_SETTINGS,
      hotMin: 75,
    });
    expect(scoreSettingsFromRows([{ key: 'crm.score.warmMin', value: 90 }])).toEqual(
      DEFAULT_SCORE_SETTINGS,
    );
    expect(scoreSettingsFromRows([{ key: 'crm.score.pointsPerCheck', value: 30 }])).toEqual(
      DEFAULT_SCORE_SETTINGS,
    );
  });
});

import { computeScore, scoreChecks } from './score';

describe('computeScore (mirrors lead_score in the database)', () => {
  const none = {
    monthlyBillCentavos: null,
    monthlyKwh: null,
    occupancy: null,
    budgetCentavos: null,
    estimateLowCentavos: null,
    timelineMonths: null,
    roofSuitable: null,
  } as const;
  it('scores 20 per check', () => {
    expect(computeScore(none)).toBe(0);
    expect(computeScore({ ...none, monthlyKwh: 300 })).toBe(20);
    expect(computeScore({ ...none, monthlyKwh: 300, occupancy: 'owner', timelineMonths: 3 })).toBe(
      60,
    );
    expect(
      computeScore({
        monthlyBillCentavos: 900_000,
        monthlyKwh: null,
        occupancy: 'owner',
        budgetCentavos: 20_000_000,
        estimateLowCentavos: 18_000_000,
        timelineMonths: 1,
        roofSuitable: true,
      }),
    ).toBe(100);
  });
  it('a budget below the estimate and a 4-month timeline do not count', () => {
    const l = { ...none, budgetCentavos: 1, estimateLowCentavos: 2, timelineMonths: 4 };
    expect(scoreChecks(l).every((c) => !c.met)).toBe(true);
  });
  it('uses points per check from settings', () => {
    expect(
      computeScore({ ...none, monthlyKwh: 1 }, { pointsPerCheck: 10, hotMin: 80, warmMin: 40 }),
    ).toBe(10);
  });
});
