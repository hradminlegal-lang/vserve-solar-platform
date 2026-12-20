import { describe, expect, it } from 'vitest';
import { type BomInput, type BomRule, buildBom } from '../src/index';

const rule = (r: Partial<BomRule> & Pick<BomRule, 'id' | 'basis' | 'qtyPer'>): BomRule => ({
  item: r.id,
  category: 'mounting',
  roofType: null,
  unit: 'pc',
  roundUp: true,
  ...r,
});

const base = (over: Partial<BomInput> = {}): BomInput => ({
  panel: { id: 'p', label: 'Test TP-600 (600 W)' },
  panelCount: 9,
  kwp: 5.4,
  inverters: [{ id: 'i', label: 'Test TI-5' }],
  battery: null,
  stringCount: 2,
  mpptCount: 2,
  fusedStrings: 0,
  fuseRatingA: null,
  dcRunM: 20,
  acRunM: 15,
  roofType: 'metal',
  rules: [],
  edits: { qty: {}, removed: [], extra: [] },
  ...over,
});

describe('buildBom', () => {
  it('lists the equipment from the design', () => {
    const r = buildBom(
      base({
        inverters: [
          { id: 'i', label: 'Test TI-5' },
          { id: 'i', label: 'Test TI-5' },
        ],
        battery: { id: 'b', label: 'Test B-10' },
        fusedStrings: 3,
        fuseRatingA: 25,
      }),
    );
    expect(r.lines.map((l) => [l.key, l.qty, l.source])).toEqual([
      ['panel', 9, 'design'],
      ['inverter:i', 2, 'design'],
      ['battery', 1, 'design'],
      ['fuse', 3, 'design'],
    ]);
    expect(r.lines.find((l) => l.key === 'fuse')!.item).toBe('String fuse, 25 A');
  });

  it('applies each rule basis and rounds up counts', () => {
    const r = buildBom(
      base({
        rules: [
          rule({ id: 'clamp', basis: 'per_panel', qtyPer: 4 }),
          rule({ id: 'rail', basis: 'per_panel', qtyPer: 0.55, unit: 'pc' }),
          rule({
            id: 'labour',
            category: 'labour',
            basis: 'per_kwp',
            qtyPer: 1,
            unit: 'kWp',
            roundUp: false,
          }),
          rule({ id: 'mc4', category: 'cable', basis: 'per_string', qtyPer: 2 }),
          rule({ id: 'iso', category: 'protection', basis: 'per_mppt', qtyPer: 1 }),
          rule({ id: 'spd', category: 'protection', basis: 'per_inverter', qtyPer: 2 }),
          rule({ id: 'bkr', category: 'protection', basis: 'per_battery', qtyPer: 1 }),
          rule({ id: 'permit', category: 'other', basis: 'per_design', qtyPer: 1 }),
          rule({
            id: 'dc',
            category: 'cable',
            basis: 'per_dc_metre',
            qtyPer: 2.2,
            unit: 'm',
            roundUp: false,
          }),
          rule({ id: 'ac', category: 'cable', basis: 'per_ac_metre', qtyPer: 3.3, unit: 'm' }),
        ],
      }),
    );
    const q = Object.fromEntries(r.lines.map((l) => [l.key, l.qty]));
    expect(q['rule:clamp']).toBe(36);
    expect(q['rule:rail']).toBe(5); // 4.95 → 5
    expect(q['rule:labour']).toBe(5.4);
    expect(q['rule:mc4']).toBe(4);
    expect(q['rule:iso']).toBe(2);
    expect(q['rule:spd']).toBe(2);
    expect('rule:bkr' in q).toBe(false); // no battery: zero lines are left out
    expect(q['rule:permit']).toBe(1);
    expect(q['rule:dc']).toBe(44);
    expect(q['rule:ac']).toBe(50); // 49.5 → 50
    expect(r.missing).toEqual([]);
  });

  it('uses rules for this roof type and rules for any roof', () => {
    const rules = [
      rule({ id: 'hook-tile', basis: 'per_panel', qtyPer: 2, roofType: 'tile' }),
      rule({ id: 'screw-metal', basis: 'per_panel', qtyPer: 4, roofType: 'metal' }),
      rule({ id: 'clamp', basis: 'per_panel', qtyPer: 4 }),
    ];
    expect(buildBom(base({ rules })).lines.map((l) => l.key)).toEqual([
      'panel',
      'inverter:i',
      'rule:screw-metal',
      'rule:clamp',
    ]);
    const none = buildBom(base({ rules, roofType: null }));
    expect(none.lines.map((l) => l.key)).toContain('rule:clamp');
    expect(none.notes).toContain('roof_type_missing');
  });

  it('marks cable lines that need a length instead of guessing', () => {
    const r = buildBom(
      base({
        dcRunM: null,
        rules: [
          rule({ id: 'dc', category: 'cable', basis: 'per_dc_metre', qtyPer: 2.2, unit: 'm' }),
        ],
      }),
    );
    expect(r.lines.find((l) => l.key === 'rule:dc')).toMatchObject({
      qty: null,
      needs: 'dc_length',
    });
  });

  it('says which kinds of rule are missing', () => {
    expect(buildBom(base()).missing).toEqual(['mounting', 'cable', 'protection', 'labour']);
    expect(
      buildBom(base({ rules: [rule({ id: 'x', basis: 'per_panel', qtyPer: 1 })] })).missing,
    ).toEqual(['cable', 'protection', 'labour']);
  });

  it('keeps hand edits: changed quantities, removed lines and extra lines', () => {
    const r = buildBom(
      base({
        rules: [rule({ id: 'clamp', basis: 'per_panel', qtyPer: 4 })],
        edits: {
          qty: { 'rule:clamp': 40, panel: 99, gone: 3 },
          removed: ['inverter:i'],
          extra: [{ key: 'manual:1', item: 'Cable ties', category: 'other', qty: 100, unit: 'pc' }],
        },
      }),
    );
    expect(r.lines.map((l) => [l.key, l.qty, l.edited])).toEqual([
      ['panel', 99, true],
      ['rule:clamp', 40, true],
      ['manual:1', 100, true],
    ]);
    expect(r.lines.at(-1)!.source).toBe('manual');
  });
});
