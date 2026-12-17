import { describe, expect, it } from 'vitest';
import {
  embedderOrigin,
  normalizeOrigin,
  parseOrigins,
  readWidgetToken,
  widgetToken,
} from './origin';

describe('origins', () => {
  it('keeps scheme, host and port only', () => {
    expect(normalizeOrigin('https://www.alpha.ph/contact?x=1')).toBe('https://www.alpha.ph');
    expect(normalizeOrigin('alpha.ph')).toBe('https://alpha.ph');
    expect(normalizeOrigin('http://localhost:8080/')).toBe('http://localhost:8080');
    expect(normalizeOrigin('ftp://alpha.ph')).toBeNull();
    expect(normalizeOrigin('https://user:pw@alpha.ph')).toBeNull();
    expect(normalizeOrigin('*')).toBeNull();
  });
  it('parses a list and reports bad lines', () => {
    expect(
      parseOrigins('https://alpha.ph\nhttps://alpha.ph/x, www.alpha.ph\n\nnot a url!'),
    ).toEqual({
      origins: ['https://alpha.ph', 'https://www.alpha.ph'],
      bad: ['not a url!'],
    });
  });
  it('reads the embedding page from the Referer', () => {
    expect(embedderOrigin(new Headers({ referer: 'https://www.alpha.ph/solar' }))).toBe(
      'https://www.alpha.ph',
    );
    expect(embedderOrigin(new Headers())).toBeNull();
  });
});

describe('widget token', () => {
  const now = Date.parse('2026-12-17T00:00:00Z');
  const t = widgetToken('alpha', 'https://www.alpha.ph', 'secret', now);
  it('round-trips for the same company', () => {
    expect(readWidgetToken(t, 'alpha', 'secret', now)).toEqual({ origin: 'https://www.alpha.ph' });
  });
  it('fails for another company, another secret, a changed body or after 2 hours', () => {
    expect(readWidgetToken(t, 'beta', 'secret', now)).toBeNull();
    expect(readWidgetToken(t, 'alpha', 'other', now)).toBeNull();
    const forged = `${Buffer.from('alpha|https://evil.test|9999999999').toString('base64url')}.${t.split('.')[1]}`;
    expect(readWidgetToken(forged, 'alpha', 'secret', now)).toBeNull();
    expect(readWidgetToken(t, 'alpha', 'secret', now + 3 * 3600_000)).toBeNull();
    expect(readWidgetToken('junk', 'alpha', 'secret', now)).toBeNull();
  });
});
