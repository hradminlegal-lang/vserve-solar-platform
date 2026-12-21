/** Screen C3: proposals from different companies on one fair basis (server only). */
import { type CalcConfig, quoteScore } from '@vserve/calc';
import { documentationItems } from '../quotes/pricing';
import type { ProposalSnapshot, SnapshotOption } from '../quotes/snapshot';

export interface CompareInput {
  id: string;
  company: string;
  snapshot: ProposalSnapshot;
}
export interface CompareCard {
  id: string;
  company: string;
  option: SnapshotOption;
  optionCount: number;
  score: number;
  flag: 'good' | 'check';
  perKwpCentavos: number;
  notes: string[];
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-PH');

/** The 12 items of docs/quote-format.md, read from what the customer was shown. */
export function snapshotDocs(s: ProposalSnapshot, o: SnapshotOption): number {
  const kinds = new Set(s.equipment.map((e) => e.kind));
  const lines = [
    ...(kinds.has('Panels') ? [{ key: 'panel', battery: false }] : []),
    ...(kinds.has('Inverter') ? [{ key: 'inverter:x', battery: false }] : []),
    ...(kinds.has('Battery') ? [{ key: 'battery', battery: true }] : []),
  ];
  return documentationItems(s.fields, { systemType: o.systemType, lines }).filter((d) => d.done)
    .length;
}

function scoreOption(s: ProposalSnapshot, o: SnapshotOption, usageKwh: number, c: CalcConfig) {
  const claimed = o.energy ? o.energy.annualKwh / 12 : 0;
  const docs = snapshotDocs(s, o);
  const r = quoteScore(
    {
      totalPricePhp: o.totalCentavos / 100,
      kwp: o.kwp,
      batteryPricePhp: o.batteryCentavos / 100,
      claimedKwhMonth: claimed,
      itemsInWriting: docs,
    },
    usageKwh,
    c,
  );
  const notes: string[] = [];
  if (docs === 12) notes.push('All 12 items in writing');
  else notes.push(`${12 - docs} of 12 items not in writing`);
  if (!o.energy) notes.push('No production estimate given');
  else if (r.claimFlag === 'plausible') notes.push('Production claim checks out');
  else notes.push(`Claims ${n0(claimed)} kWh/month, expect ~${n0(r.expectedKwh)}`);
  if (o.batteryCentavos > 0) notes.push(`Battery ₱${n0(o.batteryCentavos / 100)} shown separately`);
  if (r.priceFlag === 'above_range') notes.push('Price per kWp above the usual range');
  if (r.priceFlag === 'below_range')
    notes.push('Price per kWp below the usual range: ask what is left out');
  if (usageKwh > 0 && r.sizeFlag === 'undersized') notes.push('Smaller than your usage');
  if (usageKwh > 0 && r.sizeFlag === 'oversized') notes.push('Bigger than your usage');
  return { r, notes };
}

export function compareProposals(
  list: CompareInput[],
  usageKwh: number,
  c: CalcConfig,
): CompareCard[] {
  return list.map((p) => {
    const scored = p.snapshot.options.map((o) => ({
      o,
      ...scoreOption(p.snapshot, o, usageKwh, c),
    }));
    const best = scored.reduce((a, b) => (b.r.score > a.r.score ? b : a));
    return {
      id: p.id,
      company: p.company,
      option: best.o,
      optionCount: p.snapshot.options.length,
      score: best.r.score,
      flag: best.r.score >= 85 ? 'good' : 'check',
      perKwpCentavos: Math.round((best.o.totalCentavos - best.o.batteryCentavos) / best.o.kwp),
      notes: best.notes,
    };
  });
}
