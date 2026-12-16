import { describe, expect, it } from 'vitest';
import { buildAttribution, type AttrLead, type CampaignSpend, periodMonths } from './attribution';
import type { DashMove } from './dashboard';

/**
 * Seeded scenario (prompt 08 "attribution numbers match a seeded scenario test"):
 * December spend: Facebook ₱20,000, Google ₱9,000, a print flyer ₱3,000 (November ₱5,000 for
 * Facebook is outside the period). Leads: 4 from Facebook (2 reached a site survey, 1 won),
 * 3 from Google (1 survey, 0 won, 1 lost after the survey), 1 walk-in on the flyer, 2 walk-ins with no campaign.
 */
const campaigns: CampaignSpend[] = [
  {
    id: 'fb',
    name: 'Dec Facebook',
    channel: 'meta',
    spend: { '2026-11': 500_000, '2026-12': 2_000_000 },
  },
  { id: 'gg', name: 'Dec Google', channel: 'google', spend: { '2026-12': 900_000 } },
  { id: 'fl', name: 'Flyers', channel: 'print', spend: { '2026-12': 300_000 } },
  { id: 'old', name: 'Old test', channel: 'meta', spend: { '2026-06': 100_000 } },
];
const L = (
  id: string,
  source: AttrLead['source'],
  campaignId: string | null,
  stage: AttrLead['stage'],
): AttrLead => ({
  id,
  source,
  campaignId,
  stage,
  createdAt: '2026-12-05T00:00:00Z',
  valueCentavos: null,
});
const leads: AttrLead[] = [
  L('f1', 'meta_ads', 'fb', 'won'),
  L('f2', 'meta_ads', 'fb', 'site_survey'),
  L('f3', 'meta_ads', 'fb', 'contacted'),
  L('f4', 'landing_page', 'fb', 'new'),
  L('g1', 'google_ads', 'gg', 'lost'),
  L('g2', 'google_ads', 'gg', 'qualified'),
  L('g3', 'google_ads', 'gg', 'new'),
  L('w1', 'walk_in', 'fl', 'new'),
  L('w2', 'walk_in', null, 'design'),
  L('w3', 'walk_in', null, 'new'),
];
const moves: DashMove[] = [
  { leadId: 'f1', from: 'new', to: 'won', at: '2026-12-10T00:00:00Z' },
  { leadId: 'g1', from: 'new', to: 'site_survey', at: '2026-12-08T00:00:00Z' },
  { leadId: 'g1', from: 'site_survey', to: 'lost', at: '2026-12-09T00:00:00Z' },
];
const months = periodMonths('2026-12-01T00:00:00+08:00', new Date('2026-12-20T00:00:00Z'));
const r = buildAttribution(leads, moves, campaigns, months, (s) => s);

describe('attribution, seeded scenario', () => {
  it('by campaign', () => {
    const fb = r.byCampaign.find((c) => c.key === 'fb')!;
    expect(fb).toMatchObject({
      spendCentavos: 2_000_000,
      leads: 4,
      surveys: 2,
      won: 1,
      perLead: 500_000,
      perSurvey: 1_000_000,
      perWon: 2_000_000,
    });
    const gg = r.byCampaign.find((c) => c.key === 'gg')!;
    expect(gg).toMatchObject({
      spendCentavos: 900_000,
      leads: 3,
      surveys: 1,
      won: 0,
      perLead: 300_000,
      perSurvey: 900_000,
      perWon: null,
    });
    expect(r.byCampaign.find((c) => c.key === 'fl')).toMatchObject({ leads: 1, perLead: 300_000 });
    expect(r.byCampaign.find((c) => c.key === 'none')).toMatchObject({
      spendCentavos: null,
      leads: 2,
      surveys: 1,
      perLead: null,
    });
    expect(r.byCampaign.some((c) => c.key === 'old')).toBe(false);
    expect(r.byCampaign.map((c) => c.key)).toEqual(['fb', 'gg', 'fl', 'none']);
  });
  it('by source: ad spend counts toward the matching ad source only', () => {
    expect(r.bySource.find((s) => s.key === 'meta_ads')).toMatchObject({
      spendCentavos: 2_000_000,
      leads: 3,
      surveys: 2,
      won: 1,
      perLead: 666_667,
    });
    expect(r.bySource.find((s) => s.key === 'google_ads')).toMatchObject({
      spendCentavos: 900_000,
      leads: 3,
      perLead: 300_000,
    });
    expect(r.bySource.find((s) => s.key === 'walk_in')).toMatchObject({
      spendCentavos: null,
      leads: 3,
      surveys: 1,
    });
    expect(r.bySource.find((s) => s.key === 'landing_page')).toMatchObject({
      spendCentavos: null,
      leads: 1,
    });
  });
  it('all time counts every month', () => {
    const all = buildAttribution(leads, moves, campaigns, null, (s) => s);
    expect(all.byCampaign.find((c) => c.key === 'fb')!.spendCentavos).toBe(2_500_000);
    expect(all.byCampaign.find((c) => c.key === 'old')).toMatchObject({
      spendCentavos: 100_000,
      leads: 0,
      perLead: null,
    });
  });
});

describe('periodMonths', () => {
  it('lists months in Manila time across a year end', () => {
    expect([...periodMonths('2026-11-30T17:00:00Z', new Date('2027-02-01T00:00:00Z'))!]).toEqual([
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });
});
