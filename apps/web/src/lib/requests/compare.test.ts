import { DEFAULT_CONFIG } from '@vserve/calc';
import { describe, expect, it } from 'vitest';
import { emptyFields } from '../quotes/types';
import type { ProposalSnapshot, SnapshotOption } from '../quotes/snapshot';
import { compareProposals, snapshotDocs } from './compare';

const option = (o: Partial<SnapshotOption>): SnapshotOption =>
  ({
    position: 1,
    name: 'Option',
    systemType: 'grid_tied',
    systemLabel: 'Grid-tied',
    kwp: 5.4,
    panelCount: 9,
    totalCentavos: 31_200_000,
    batteryCentavos: 0,
    vatIncluded: true,
    included: [],
    milestones: [],
    layoutSvg: null,
    energy: {
      monthlyKwh: Array(12).fill(600),
      usageMonthlyKwh: null,
      annualKwh: 7200,
      coveragePct: null,
      selfUsePct: null,
    },
    savings: null,
    ...o,
  }) as SnapshotOption;
const snap = (options: SnapshotOption[], full: boolean): ProposalSnapshot =>
  ({
    v: 1,
    company: { name: 'A', slug: 'a', level: 'basic', engineer: null },
    customer: { name: 'Rosa', place: null },
    issuedOn: '2026-12-21',
    validUntil: '2027-01-10',
    quoteVersion: 1,
    options,
    equipment: full
      ? [
          { kind: 'Panels', name: 'P', detail: '', datasheetUrl: null },
          { kind: 'Inverter', name: 'I', detail: '', datasheetUrl: null },
        ]
      : [],
    fields: full
      ? {
          ...emptyFields(),
          mounting: 'Rails',
          protection: 'SPD',
          labourDays: 2,
          permitsIncluded: 'no',
          panelWarrantyYears: 12,
          panelPerformanceWarranty: '25 years 80%',
          inverterWarrantyYears: 10,
          workmanshipWarrantyYears: 2,
        }
      : emptyFields(),
    assumptionsNotIncluded: [],
    notes: null,
  }) as unknown as ProposalSnapshot;

describe('proposal comparison', () => {
  it('counts the 12 documentation items from what the customer was shown', () => {
    expect(snapshotDocs(snap([option({})], true), option({}))).toBe(12);
    expect(snapshotDocs(snap([option({})], false), option({}))).toBe(1);
  });

  it('scores with the same quote checker as everyone, price per kWp without the battery', () => {
    const [a, c] = compareProposals(
      [
        { id: 'a', company: 'A', snapshot: snap([option({})], true) },
        {
          id: 'c',
          company: 'C',
          snapshot: snap(
            [
              option({
                systemType: 'hybrid',
                kwp: 5.5,
                totalCentavos: 45_500_000,
                batteryCentavos: 15_000_000,
              }),
            ],
            true,
          ),
        },
      ],
      560,
      DEFAULT_CONFIG,
    );
    expect(a!.perKwpCentavos).toBe(Math.round(31_200_000 / 5.4));
    expect(c!.perKwpCentavos).toBe(Math.round(30_500_000 / 5.5));
    expect(a!.score).toBeGreaterThan(0);
    expect(c!.notes).toContain('Battery ₱150,000 shown separately');
  });

  it('says plainly when a production claim is missing or too high', () => {
    const [x] = compareProposals(
      [{ id: 'x', company: 'X', snapshot: snap([option({ energy: null })], false) }],
      560,
      DEFAULT_CONFIG,
    );
    expect(x!.notes).toContain('No production estimate given');
    expect(x!.notes.some((n) => n.startsWith('11 of 12 items not in writing'))).toBe(true);
    const [y] = compareProposals(
      [
        {
          id: 'y',
          company: 'Y',
          snapshot: snap(
            [
              option({
                energy: {
                  monthlyKwh: [],
                  usageMonthlyKwh: null,
                  annualKwh: 12_000,
                  coveragePct: null,
                  selfUsePct: null,
                },
              }),
            ],
            true,
          ),
        },
      ],
      560,
      DEFAULT_CONFIG,
    );
    expect(y!.notes.some((n) => /^Claims 1,000 kWh\/month, expect ~\d/.test(n))).toBe(true);
  });

  it('shows the best-scoring option and says how many there are', () => {
    const [m] = compareProposals(
      [
        {
          id: 'm',
          company: 'M',
          snapshot: snap(
            [option({ position: 1, totalCentavos: 90_000_000 }), option({ position: 2 })],
            true,
          ),
        },
      ],
      560,
      DEFAULT_CONFIG,
    );
    expect(m!.option.position).toBe(2);
    expect(m!.optionCount).toBe(2);
  });
});
