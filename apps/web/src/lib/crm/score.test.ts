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
