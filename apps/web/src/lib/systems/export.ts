/** The record and the warranty claim packet as one printable page, and as a ZIP with every file. */
import { formatCentavos } from '@vserve/ui';
import { day } from '../delivery/types';
import { SYSTEM_TYPE_LABEL } from '../quotes/types';
import {
  ASSET_KIND,
  type Asset,
  CATEGORY,
  DOC_KIND,
  EVENT_TEXT,
  type RecordDoc,
  type SystemDetail,
  type Ticket,
  type TicketDetail,
  ticketStatus,
} from './types';
import { WARRANTY_NOTE, warrantyLines } from './warranty';
import type { ZipEntry } from './zip';

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);
/** Spreadsheet apps run cells that start with = + - @, so those get a leading apostrophe. */
const cell = (v: unknown) => {
  const s = String(v ?? '');
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
const csv = (rows: unknown[][]) => `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`;
const table = (head: string[], rows: unknown[][]) =>
  `<table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
const svg = (s: string | null | undefined, alt: string) =>
  s
    ? `<img alt="${esc(alt)}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}">`
    : '';
const d = (x: string | null | undefined) => (x ? day(x) : '');

const page = (title: string, body: string, bar: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
body{font:16px/1.5 system-ui,sans-serif;color:#0f1c2e;background:#fff;max-width:800px;margin:0 auto;padding:16px}
h1{font-size:26px;margin:0}h2{font-size:19px;margin:28px 0 6px}img{max-width:100%;border:1px solid #ccd}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:6px;border-bottom:1px solid #ccd;overflow-wrap:break-word;vertical-align:top}
.bar{display:flex;gap:12px;align-items:center;margin-bottom:16px}.bar a,.bar button{display:inline-flex;align-items:center;min-height:48px;font:inherit;color:inherit}.bar button{background:#f2a50c;border:0;border-radius:10px;padding:0 16px;font-weight:700}
.wide{overflow-x:auto}.wide table{min-width:600px}@media print{.wide table{min-width:0}.bar{display:none}h2{break-after:avoid}img,tr{break-inside:avoid}}</style></head><body>${bar}<main>${body}</main></body></html>`;
/** Shown only when opened on the site; the copy inside the ZIP has no buttons. */
const bar = (back: string | null) =>
  back
    ? `<nav class="bar" aria-label="Page"><a href="${esc(back)}">← Back</a><button type="button" onclick="print()">Print or save as PDF</button></nav>`
    : '';

const assetRows = (assets: Asset[]) =>
  assets.map((a) => [
    ASSET_KIND[a.kind],
    a.item,
    a.serial +
      (a.replacedAt
        ? ` (replaced ${d(a.replacedAt)}${a.replacedBy ? ` by ${a.replacedBy}` : ''})`
        : ''),
    [a.supplier, d(a.purchasedOn)].filter(Boolean).join(', '),
    a.warrantyUntil ? `until ${d(a.warrantyUntil)}` : 'not on file',
  ]);
const ASSET_HEAD = ['Type', 'Brand and model', 'Serial number', 'Bought from', 'Warranty'];
const warrantyHtml = (s: SystemDetail, on: string) =>
  `${table(
    ['Warranty', 'Who to ask', 'On paper'],
    warrantyLines(s, on).map((l) => [
      l.label,
      l.holder,
      l.state === 'not_on_file'
        ? 'Not on file'
        : `${l.state === 'ended' ? 'Ended' : 'Until'} ${d(l.until)}`,
    ]),
  )}${s.warranties.panel_performance ? `<p>Panel performance: ${esc(s.warranties.panel_performance)}</p>` : ''}<p>${esc(WARRANTY_NOTE)}</p>`;
const testsHtml = (s: SystemDetail) => {
  const c = s.pack?.commissioning;
  return c
    ? `<h2>Commissioning tests</h2><p>Tested ${d(c.tested_on)}${c.engineer ? ` by ${esc(c.engineer.name)}, ${esc(c.engineer.type)} No. ${esc(c.engineer.no)}` : ''}</p>${
        c.strings
          ? table(
              ['String', 'Open-circuit (V)', 'Short-circuit (A)'],
              c.strings.map((x) => [x.label, x.voc_v, x.isc_a]),
            )
          : ''
      }<p>Insulation ${esc(c.insulation_mohm)} MΩ, earth ${esc(c.earth_ohm)} Ω, AC ${esc(c.ac_voltage_v)} V</p>`
    : '';
};
const head = (s: SystemDetail) =>
  `<p>${esc(s.kwp)} kWp${s.systemType ? ` ${esc(SYSTEM_TYPE_LABEL[s.systemType].toLowerCase())}` : ''}${s.address || s.city ? ` · ${esc([s.address, s.city].filter(Boolean).join(', '))}` : ''}<br>
Installed by ${esc(s.installer.name ?? 'not stated')}${s.installer.contact ? ` (${esc(s.installer.contact)})` : ''}${s.startedOn ? ` · running since ${d(s.startedOn)}` : ''}${s.installer.engineer ? `<br>Engineer: ${esc(s.installer.engineer.name)}, ${esc(s.installer.engineer.type)} No. ${esc(s.installer.engineer.no)}` : ''}</p>${s.source === 'owner_entered' ? '<p><strong>Owner-entered:</strong> VServe did not check these details.</p>' : ''}`;
const ticketHtml = (t: Ticket) =>
  `<h3>${esc(CATEGORY[t.category])}, ${d(t.createdAt)} (${esc(ticketStatus(t))})</h3><p>${esc(t.description)}${t.errorCode ? `<br>Error code: ${esc(t.errorCode)}` : ''}</p><ul>${t.events
    .map(
      (e) =>
        `<li>${d(e.at)}: ${esc(EVENT_TEXT[e.kind] ?? e.kind)}${e.note ? `. ${esc(e.note)}` : ''}</li>`,
    )
    .join('')}</ul>${
    t.parts.length
      ? table(
          ['Old serial', 'New part', 'New serial'],
          t.parts.map((p) => [p.old ?? '', p.item, p.serial]),
        )
      : ''
  }`;

export function recordHtml(s: SystemDetail, on: string, back: string | null = null): string {
  const p = s.pack;
  return page(
    `System record: ${s.name}`,
    `<h1>System record: ${esc(s.name)}</h1>${head(s)}
<h2>Equipment</h2><div class="wide" tabindex="0" role="region" aria-label="Equipment list">${table(ASSET_HEAD, assetRows(s.assets))}</div>
<h2>Warranties</h2>${warrantyHtml(s, on)}
${p?.layoutSvg ? `<h2>As-built layout</h2>${svg(p.layoutSvg, 'Roof plan with the installed panels')}` : ''}
${p?.sldSvg ? `<h2>Single-line diagram</h2>${svg(p.sldSvg, 'Single-line diagram')}<p>Design estimate. Final design verified on site and signed by a licensed engineer.</p>` : ''}
${testsHtml(s)}
${p?.monitoring ? `<h2>Monitoring</h2><p>${esc(p.monitoring)}</p>` : ''}${p?.maintenance ? `<h2>Maintenance schedule</h2><p>${esc(p.maintenance)}</p>` : ''}
<h2>Documents</h2>${
      s.documents.length
        ? table(
            ['Type', 'File', 'Added'],
            s.documents.map((x) => [DOC_KIND[x.kind], x.name, d(x.at)]),
          )
        : '<p>None.</p>'
    }
${
  s.payments.length
    ? `<h2>Payments through VServe</h2>${table(
        ['Stage', 'Amount', 'Paid', 'Reference'],
        s.payments.map((x) => [
          x.label,
          formatCentavos(x.amountCentavos, true),
          d(x.paidAt),
          x.reference ?? '',
        ]),
      )}`
    : ''
}
<h2>Production</h2>${s.production.length ? table(['Month', 'kWh', 'Expected kWh'], productionRows(s)) : '<p>No months entered.</p>'}
<h2>Service history</h2>${s.tickets.length ? s.tickets.map(ticketHtml).join('') : '<p>No service requests.</p>'}`,
    bar(back),
  );
}
export const productionRows = (s: SystemDetail) =>
  s.production.map((x) => {
    const e = s.expectedKwh?.[Number(x.month.slice(5, 7)) - 1];
    return [x.month.slice(0, 7), x.kwh, e === undefined ? '' : Math.round(e)];
  });

/** Everything a warranty holder normally asks for. Photos come as links on screen, files in the ZIP. */
export function claimHtml(
  s: SystemDetail,
  t: TicketDetail | Ticket,
  docs: { doc: RecordDoc; href: string | null }[],
  on: string,
  back: string | null = null,
): string {
  const photos = docs.filter((x) => x.doc.ticketId === t.id && x.doc.mime.startsWith('image/'));
  const papers = docs.filter((x) => !photos.includes(x));
  return page(
    `Warranty claim packet: ${s.name}`,
    `<h1>Warranty claim packet</h1><p>${esc(s.name)} · prepared ${d(on)}</p>${head(s)}
<h2>The problem</h2>${ticketHtml(t)}
<h2>Equipment and purchase details</h2><div class="wide" tabindex="0" role="region" aria-label="Equipment list">${table(ASSET_HEAD, assetRows(s.assets))}</div>
<h2>Warranties on file</h2>${warrantyHtml(s, on)}
${testsHtml(s)}
<h2>Photos of the problem</h2>${
      photos.length
        ? photos
            .map(({ doc, href }) =>
              href
                ? `<figure><img src="${esc(href)}" alt="${esc(doc.name)}"><figcaption>${esc(doc.name)}</figcaption></figure>`
                : `<p>${esc(doc.name)}</p>`,
            )
            .join('')
        : '<p>None added.</p>'
    }
<h2>Papers to send with this</h2>${papers.length ? `<ul>${papers.map(({ doc, href }) => `<li>${esc(DOC_KIND[doc.kind])}: ${href ? `<a href="${esc(href)}">${esc(doc.name)}</a>` : esc(doc.name)}</li>`).join('')}</ul>` : '<p>None on file.</p>'}`,
    bar(back),
  );
}

/** A short, safe and unique file name per document: 003-cfei-inspection.pdf */
export function zipNames(docs: RecordDoc[]): Map<string, string> {
  return new Map(
    docs.map((x, i) => {
      const clean = x.name
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .replace(/^[-.]+/, '')
        .slice(-60);
      return [x.id, `documents/${String(i + 1).padStart(3, '0')}-${x.kind}-${clean || 'file'}`];
    }),
  );
}
type Load = (doc: RecordDoc) => Promise<Uint8Array | null>;
const text = (name: string, s: string): ZipEntry => ({ name, data: new TextEncoder().encode(s) });

async function* files(docs: RecordDoc[], load: Load): AsyncGenerator<ZipEntry> {
  const missing: string[] = [];
  const names = zipNames(docs);
  for (const doc of docs) {
    const data = await load(doc);
    if (data) yield { name: names.get(doc.id)!, data };
    else missing.push(`${DOC_KIND[doc.kind]}: ${doc.name}`);
  }
  // Never drop a file silently.
  if (missing.length)
    yield text(
      'MISSING-FILES.txt',
      `These files could not be read. Try the download again, or tell VServe.\r\n\r\n${missing.join('\r\n')}`,
    );
}
export async function* recordEntries(s: SystemDetail, on: string, load: Load) {
  yield text('system-record.html', recordHtml(s, on));
  yield text(
    'equipment.csv',
    csv([
      [
        'Type',
        'Brand and model',
        'Serial number',
        'Supplier',
        'Purchased',
        'Warranty until',
        'Replaced',
        'Replaced by',
      ],
      ...s.assets.map((a) => [
        ASSET_KIND[a.kind],
        a.item,
        a.serial,
        a.supplier,
        a.purchasedOn,
        a.warrantyUntil,
        a.replacedAt?.slice(0, 10),
        a.replacedBy,
      ]),
    ]),
  );
  yield text('production.csv', csv([['Month', 'kWh', 'Expected kWh'], ...productionRows(s)]));
  yield* files(s.documents, load);
}
/** The papers a claim needs: everything but the contract and photos of other requests. */
export const claimDocs = (s: SystemDetail, ticketId: string) =>
  s.documents.filter((x) => (x.ticketId ? x.ticketId === ticketId : x.kind !== 'contract'));
export async function* claimEntries(s: SystemDetail, t: Ticket, on: string, load: Load) {
  const docs = claimDocs(s, t.id);
  const names = zipNames(docs);
  yield text(
    'claim-packet.html',
    claimHtml(
      s,
      t,
      docs.map((doc) => ({ doc, href: names.get(doc.id)! })),
      on,
    ),
  );
  yield* files(docs, load);
}
