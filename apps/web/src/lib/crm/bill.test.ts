import { describe, expect, it } from 'vitest';
import { needsConfirmation, parseReading, TOOL } from '@fn/read-bill/bill';

const good = {
  utility: 'Meralco',
  period_start: '2026-10-15',
  period_end: '2026-11-14',
  kwh: 412,
  amount_php: 6204.5,
  rate_php_per_kwh: 15.06,
  account_last4: '4821',
  confidence: { utility: 0.99, period: 0.95, kwh: 0.97, amount: 0.75, rate: 0.6, account: 0.9 },
};

describe('read-bill output check', () => {
  it('keeps valid values', () => {
    expect(parseReading(good)).toEqual({
      utility: 'Meralco',
      periodStart: '2026-10-15',
      periodEnd: '2026-11-14',
      kwh: 412,
      amountPhp: 6204.5,
      ratePhpPerKwh: 15.06,
      accountLast4: '4821',
      confidence: { utility: 0.99, period: 0.95, kwh: 0.97, amount: 0.75, rate: 0.6, account: 0.9 },
    });
  });
  it('asks a person to confirm fields under 0.8', () => {
    expect(needsConfirmation(parseReading(good)!)).toEqual(['amount', 'rate']);
  });
  it('turns impossible values into blanks with zero confidence', () => {
    const r = parseReading({
      ...good,
      kwh: -5,
      account_last4: '12345',
      period_start: '2026-13-40',
      rate_php_per_kwh: 900,
    })!;
    expect(r.kwh).toBeNull();
    expect(r.accountLast4).toBeNull();
    expect(r.periodStart).toBeNull();
    expect(r.ratePhpPerKwh).toBeNull();
    expect(r.confidence).toMatchObject({ kwh: 0, account: 0, period: 0, rate: 0 });
    expect(needsConfirmation(r)).toEqual(['amount']);
  });
  it('keeps a real zero', () => {
    expect(parseReading({ ...good, kwh: 0 })!.confidence.kwh).toBe(0.97);
  });
  it('drops a period that ends before it starts', () => {
    const r = parseReading({ ...good, period_start: '2026-11-14', period_end: '2026-10-15' })!;
    expect([r.periodStart, r.periodEnd]).toEqual([null, null]);
  });
  it('clamps confidence and rejects non-objects', () => {
    expect(
      parseReading({ ...good, confidence: { ...good.confidence, kwh: 7 } })!.confidence.kwh,
    ).toBe(1);
    expect(parseReading('nope')).toBeNull();
    expect(parseReading(null)).toBeNull();
  });
  it('the tool schema requires every field', () => {
    expect(TOOL.input_schema.required).toHaveLength(8);
    expect(TOOL.input_schema.properties.confidence.required).toEqual([
      'utility',
      'period',
      'kwh',
      'amount',
      'rate',
      'account',
    ]);
  });
});
