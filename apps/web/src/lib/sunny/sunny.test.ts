import {
  chatBody,
  type Facts,
  instructions,
  olderFormat,
  photoBody,
  readBill,
  readCertificate,
  readReply,
  readTurns,
  scrub,
} from '@fn/sunny/sunny';
import { describe, expect, it } from 'vitest';

const facts: Facts = {
  ratePhpPerKwh: 15.06,
  priceLowPerKwp: 50000,
  priceHighPerKwp: 70000,
  loans: ['GSIS Solar: up to ₱500,000, 5% a year, 5 years.'],
};
const gemini = (v: unknown) => ({
  candidates: [{ content: { parts: [{ text: typeof v === 'string' ? v : JSON.stringify(v) }] } }],
});

describe('what leaves the site', () => {
  it('never holds an email, a link, a phone or an account number', () => {
    expect(scrub('I am ana@x.ph, 0917 555 0143, account 1234-5678-9012, see https://a.b/c')).toBe(
      'I am [email], [number], account [number], see [link]',
    );
    expect(scrub('Text +63 (917) 555-0143 now')).toBe('Text [number] now');
  });
  it('keeps the numbers a solar question needs', () => {
    const q = 'My bill is ₱6,000 for 398 kWh. Is a 3 kWp system for ₱195,000 to ₱210,000 fair?';
    expect(scrub(q)).toBe(q);
  });
  it('is the last 8 turns, starting and ending with the person', () => {
    const t = (me: boolean, text: string) => ({ me, text });
    expect(readTurns([t(false, 'Kumusta!'), t(true, 'Hi')])).toEqual([t(true, 'Hi')]);
    expect(readTurns([t(true, 'Hi'), t(false, 'Hello')])).toBeNull();
    expect(readTurns([t(true, '  ')])).toBeNull();
    expect(readTurns('hi')).toBeNull();
    expect(readTurns([{ me: 'yes', text: 'x' }])).toBeNull();
    const many = Array.from({ length: 21 }, (_, i) => t(i % 2 === 0, `m${i}`));
    expect(readTurns(many)).toHaveLength(7);
    expect(readTurns([t(true, 'a'.repeat(5000))])![0]!.text).toHaveLength(600);
  });
  it('puts today’s numbers and the safety rules in the instructions', () => {
    const s = instructions(facts);
    expect(s).toContain('₱50,000 to ₱70,000 for each kWp');
    expect(s).toContain('GSIS Solar');
    expect(s).toMatch(/licensed electrician/);
    expect(instructions({ ...facts, loans: [], ratePhpPerKwh: null })).toContain(
      'We list no loans now',
    );
  });
  it('has the roles and the format the API asks for, and an older format to fall back on', () => {
    const b = chatBody(
      [
        { me: true, text: 'Hi' },
        { me: false, text: 'Hello' },
        { me: true, text: 'Battery?' },
      ],
      facts,
    );
    expect((b.contents as { role: string }[]).map((c) => c.role)).toEqual([
      'user',
      'model',
      'user',
    ]);
    const old = olderFormat(b).generationConfig as Record<string, unknown>;
    expect(old).toMatchObject({ responseMimeType: 'application/json', maxOutputTokens: 1500 });
    expect(old).not.toHaveProperty('responseFormat');
    expect(JSON.stringify(photoBody('bill', 'image/jpeg', 'AAAA'))).toContain(
      'Do not report names',
    );
  });
});

describe('what comes back', () => {
  it('keeps only tools and guides that exist, and plain text', () => {
    expect(
      readReply(
        gemini({
          text: '**Oo**, kaya. See https://evil.test now',
          tools: ['battery', 'battery', 'hack'],
          guides: ['solar-in-a-brownout', 'x'],
        }),
      ),
    ).toEqual({
      text: 'Oo, kaya. See  now',
      tools: ['battery'],
      guides: ['solar-in-a-brownout'],
    });
  });
  it('is nothing when the answer was blocked, cut off or empty', () => {
    for (const v of [null, {}, { candidates: [] }, gemini('{"text": "cut'), gemini({ text: ' ' })])
      expect(readReply(v)).toBeNull();
  });
  it('drops a bill that cannot be right', () => {
    expect(readBill(gemini({ kwh: 398, amountPhp: 5994.12 }))).toEqual({
      kwh: 398,
      amountPhp: 5994.12,
    });
    expect(readBill(gemini({ kwh: 398, amountPhp: 59941 }))).toEqual({
      kwh: null,
      amountPhp: null,
    });
    expect(readBill(gemini({ kwh: null, amountPhp: 6000 }))).toEqual({
      kwh: null,
      amountPhp: 6000,
    });
    expect(readBill(gemini({ kwh: '398', amountPhp: -4 }))).toEqual({ kwh: null, amountPhp: null });
  });
  it('checks a certificate the same way the form does', () => {
    expect(readCertificate(gemini({ legalName: ' Araw  Solar ', regNo: '1234567' }))).toEqual({
      legalName: 'Araw Solar',
      regNo: '1234567',
    });
    expect(readCertificate(gemini({ legalName: 'A', regNo: 'no. 12/34' }))).toEqual({
      legalName: null,
      regNo: null,
    });
  });
});
