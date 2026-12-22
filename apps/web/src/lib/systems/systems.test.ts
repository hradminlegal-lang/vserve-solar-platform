import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { claimEntries, recordEntries, recordHtml } from './export';
import type { Asset, RecordDoc, SystemDetail, Ticket } from './types';
import { addYears, responsibleNote, warrantyLines } from './warranty';
import { zip, type ZipEntry } from './zip';

const asset = (p: Partial<Asset>): Asset => ({
  id: p.serial ?? 'a',
  kind: 'panel',
  item: 'Trina 600',
  serial: 'TR1',
  supplier: null,
  purchasedOn: null,
  warrantyYears: 12,
  warrantyText: null,
  warrantyUntil: '2038-06-15',
  addedBy: 'handover',
  replacedAt: null,
  replacedBy: null,
  warning: null,
  ...p,
});
const doc = (id: string, p: Partial<RecordDoc> = {}): RecordDoc => ({
  id,
  ticketId: null,
  kind: 'cfei',
  bucket: 'record-files',
  path: id,
  name: `${id}.pdf`,
  mime: 'application/pdf',
  at: '2026-07-01T00:00:00Z',
  ...p,
});
const ticket: Ticket = {
  id: 't1',
  recordId: 'r',
  side: 'owner',
  category: 'inverter_error',
  description: 'Shows <F23>',
  errorCode: 'F23',
  status: 'open',
  routedTo: 'none',
  companyName: null,
  bookingId: null,
  shareWithTechnician: false,
  respondBy: null,
  createdAt: '2026-08-01T00:00:00Z',
  events: [],
  parts: [],
};
const sys: SystemDetail = {
  id: 'r',
  side: 'owner',
  source: 'platform',
  name: 'Home <b>',
  address: '12 Mabini St',
  city: 'Cabuyao',
  systemType: 'grid_tied',
  kwp: 6,
  startedOn: '2026-06-15',
  installer: { name: 'Buyer Solar' },
  installerOnPlatform: true,
  warranties: { workmanship_years: 2 },
  expectedKwh: [1, 2, 3, 4, 5, 6, 700.4, 8, 9, 10, 11, 12],
  pack: null,
  confirmedAt: null,
  createdAt: '2026-06-20T00:00:00Z',
  assets: [
    asset({}),
    asset({ serial: 'TR2' }),
    asset({ serial: '=HYPERLINK(1)', kind: 'inverter', item: 'Deye 5K', warrantyUntil: null }),
    asset({ serial: 'OLD9', kind: 'battery', item: 'Bat', replacedAt: '2026-09-01T00:00:00Z' }),
  ],
  documents: [
    doc('a', { name: 'papers.pdf' }),
    doc('b', { name: 'papers.pdf' }),
    doc('c', { kind: 'contract' }),
    doc('d', { ticketId: 't1', kind: 'photo', mime: 'image/png', name: 'ñ/../error.png' }),
    doc('e', { ticketId: 't2', kind: 'photo', mime: 'image/png' }),
  ],
  production: [{ month: '2026-07-01', kwh: 650 }],
  payments: [],
  shares: [],
  tickets: [ticket],
};
const all = async (g: AsyncIterable<ZipEntry>) => {
  const out = new Map<string, string>();
  for await (const e of g) out.set(e.name, new TextDecoder().decode(e.data));
  return out;
};
const load = async (d: RecordDoc) => new TextEncoder().encode(`file ${d.id}`);

describe('warranties', () => {
  it('adds years, also from 29 February', () => {
    expect(addYears('2026-06-15', 12)).toBe('2038-06-15');
    expect(addYears('2028-02-29', 1)).toBe('2029-02-28');
    expect(addYears('2026-12-31', 1)).toBe('2027-12-31');
    expect(addYears('2026-06-15', 1.5)).toBe('2027-12-15');
  });
  it('lists each model once, says when nothing is on file, and skips replaced parts', () => {
    expect(warrantyLines(sys, '2028-06-15').map((l) => [l.label, l.until, l.state])).toEqual([
      ['Workmanship', '2028-06-15', 'in_force'],
      ['Panels: Trina 600', '2038-06-15', 'in_force'],
      ['Inverter: Deye 5K', null, 'not_on_file'],
    ]);
    expect(warrantyLines(sys, '2028-06-16')[0]!.state).toBe('ended');
  });
  it('never promises cover', () => {
    const lines = warrantyLines(sys, '2050-01-01');
    expect(responsibleNote('leak', lines)).toMatch(/^No running warranty/);
    expect(responsibleNote('cleaning', warrantyLines(sys, '2026-07-01'))).toMatch(/upkeep/);
    expect(recordHtml(sys, '2026-07-01')).toContain('VServe does not promise warranty cover');
  });
});

describe('export', () => {
  it('has every document and every asset', async () => {
    const f = await all(recordEntries(sys, '2026-10-01', load));
    const docs = [...f.keys()].filter((k) => k.startsWith('documents/'));
    expect(docs).toHaveLength(sys.documents.length);
    expect(docs.map((k) => f.get(k))).toEqual(sys.documents.map((d) => `file ${d.id}`));
    for (const k of docs) expect(k).toMatch(/^documents\/\d{3}-[a-z]+-[A-Za-z0-9._-]+$/);
    for (const a of sys.assets) expect(f.get('equipment.csv')).toContain(a.serial);
    expect(f.get('equipment.csv')).toContain(`"'=HYPERLINK(1)"`);
    expect(f.get('production.csv')).toContain('"2026-07","650","700"');
    expect(f.get('system-record.html')).toContain('Home &lt;b&gt;');
    expect(f.has('MISSING-FILES.txt')).toBe(false);
  });
  it('says so when a file cannot be read', async () => {
    const f = await all(
      recordEntries(sys, '2026-10-01', async (d) => (d.id === 'b' ? null : load(d))),
    );
    expect(f.get('MISSING-FILES.txt')).toContain('CFEI: papers.pdf');
  });
  it('the claim packet leaves out the contract and other requests', async () => {
    const f = await all(claimEntries(sys, ticket, '2026-10-01', load));
    expect([...f.values()].filter((v) => v.startsWith('file '))).toEqual([
      'file a',
      'file b',
      'file d',
    ]);
    const html = f.get('claim-packet.html')!;
    expect(html).toContain('Shows &lt;F23&gt;');
    expect(html).toContain('TR1');
    for (const m of html.matchAll(/(?:src|href)="(documents\/[^"]+)"/g))
      expect(f.has(m[1]!)).toBe(true);
  });
  it('writes a ZIP that other programs open', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-'));
    const parts: Uint8Array[] = [];
    for await (const c of zip(recordEntries(sys, '2026-10-01', load))) parts.push(c);
    writeFileSync(join(dir, 'x.zip'), Buffer.concat(parts));
    execFileSync('python3', [
      '-I',
      '-c',
      'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;z.extractall(sys.argv[2])',
      join(dir, 'x.zip'),
      join(dir, 'out'),
    ]);
    expect(readFileSync(join(dir, 'out/system-record.html'), 'utf8')).toContain('Cabuyao');
  });
});
