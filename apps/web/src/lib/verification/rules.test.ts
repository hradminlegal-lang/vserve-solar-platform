import { describe, expect, it } from 'vitest';
import { checkDocFile, checkLogoFile, docPath, documentLevel, todayManila } from './rules';

describe('document level', () => {
  const ok = (docType: string, expiresAt: string | null = null) =>
    ({ docType, status: 'approved', expiresAt }) as never;
  it('follows the trust rules', () => {
    expect(documentLevel([], '2026-12-09')).toBe('unverified');
    expect(documentLevel([ok('owner_id'), ok('dti_sec')], '2026-12-09')).toBe('basic');
    expect(
      documentLevel(
        [ok('owner_id'), ok('dti_sec'), ok('business_permit'), ok('prc_licence')],
        '2026-12-09',
      ),
    ).toBe('verified');
    expect(
      documentLevel(
        [ok('owner_id'), ok('dti_sec'), ok('business_permit'), ok('prc_licence'), ok('insurance')],
        '2026-12-09',
      ),
    ).toBe('pro');
  });
  it('ignores pending, rejected and expired documents', () => {
    const docs = [
      ok('owner_id'),
      { docType: 'dti_sec', status: 'pending', expiresAt: null } as never,
    ];
    expect(documentLevel(docs, '2026-12-09')).toBe('unverified');
    expect(documentLevel([ok('owner_id', '2026-12-08'), ok('dti_sec')], '2026-12-09')).toBe(
      'unverified',
    );
    expect(documentLevel([ok('owner_id', '2026-12-09'), ok('dti_sec')], '2026-12-09')).toBe(
      'basic',
    );
  });
});

describe('files', () => {
  it('checks documents', () => {
    expect(checkDocFile({ size: 1000, type: 'application/pdf' })).toEqual({ ok: true, ext: 'pdf' });
    expect(checkDocFile({ size: 0, type: 'application/pdf' }).ok).toBe(false);
    expect(checkDocFile({ size: 1000, type: 'application/zip' }).ok).toBe(false);
    expect(checkDocFile({ size: 11 * 1024 * 1024, type: 'image/png' }).ok).toBe(false);
  });
  it('checks logos', () => {
    expect(checkLogoFile({ size: 1000, type: 'image/webp' })).toEqual({ ok: true, ext: 'webp' });
    expect(checkLogoFile({ size: 1000, type: 'application/pdf' }).ok).toBe(false);
  });
  it('puts files in the company folder', () => {
    expect(docPath('c1', 'dti_sec', 'pdf', 'x')).toBe('c1/dti_sec-x.pdf');
  });
  it('uses Manila dates', () => {
    expect(todayManila(new Date('2026-12-09T17:00:00Z'))).toBe('2026-12-10');
  });
});
