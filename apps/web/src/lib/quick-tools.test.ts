import { describe, expect, it } from 'vitest';
import { QUICK_TOOLS, type QuickContext, quickTool, SEED_REFERRAL } from './quick-tools';
import { SEED_SETTINGS } from './settings';

const c: QuickContext = {
  settings: SEED_SETTINGS,
  cleaning: [
    { maxKwp: 3, priceCentavos: 150_000 },
    { maxKwp: 5, priceCentavos: 250_000 },
    { maxKwp: 10, priceCentavos: 400_000 },
  ],
  referral: SEED_REFERRAL,
};
const run = (id: string, over: Record<string, number> = {}) => {
  const t = quickTool(id)!;
  return t.run({ ...t.defaults(c), ...over }, c);
};

describe('quick tools', () => {
  it('work at the lowest, highest and starting value of every field', () => {
    for (const [id, t] of Object.entries(QUICK_TOOLS)) {
      const d = quickTool(id)!.defaults(c) as Record<string, number>;
      expect(Object.keys(d).sort(), id).toEqual(t.fields.map((x) => x.key).sort());
      for (const x of t.fields) {
        expect(d[x.key], `${id}.${x.key}`).toBeGreaterThanOrEqual(x.min);
        expect(d[x.key], `${id}.${x.key}`).toBeLessThanOrEqual(x.max);
        for (const v of [x.min, x.max]) {
          const r = run(id, { [x.key]: v });
          const text = JSON.stringify([r.big, r.caption, r.rows]);
          expect(text, `${id} ${x.key}=${v}`).not.toMatch(/NaN|undefined|Infinity|null/);
        }
      }
    }
  });

  it('match the worked examples of the calculator engine', () => {
    expect(run('string-size').big).toBe('3 to 11 panels');
    expect(run('wire-size').big).toBe('0.89%');
    expect(run('string-fuse').big).toBe('25 A');
    expect(run('string-fuse', { par: 2 }).big).toBe('Not needed');
    expect(run('inverter-match').big).toBe('1.08');
    expect(run('panel-fit').big).toBe('9 panels');
    expect(run('yearly-power', { ay: 1300, by: 1250 }).big).toBe('7,463 kWh');
    expect(run('cleaning-worth')).toMatchObject({ big: '₱366' });
    expect(run('cleaning-worth').rows).toContainEqual(['Pays for itself in', '6.8 months']);
    expect(run('borrow').big).toBe('₱13,000');
    expect(run('referral-earnings').big).toBe('₱10,500');
  });

  it('say so when something is wrong, not only with a colour', () => {
    expect(run('string-size', { vmax: 100, lo: 200 })).toMatchObject({
      big: 'No safe number',
      tone: 'bad',
    });
    expect(run('string-size', { imax: 10 }).rows).toContainEqual([
      'Current',
      'Too high for this inverter',
    ]);
    expect(run('wire-size', { len: 300 }).caption).toMatch(/Too much/);
    expect(run('string-fuse', { mod: 20 }).tone).toBe('bad');
    expect(run('cleaning-worth', { kwp: 12 }).rows).toContainEqual([
      'Cleaning price',
      'Ask for a price',
    ]);
  });

  it('does not find names that are not tools', () => {
    expect(quickTool('toString')).toBeNull();
    expect(quickTool('nope')).toBeNull();
  });
});
