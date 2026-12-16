import { describe, expect, it } from 'vitest';
import {
  buildDashboard,
  type DashLead,
  type DashMove,
  OPEN_STAGES,
  periodStart,
} from './dashboard';

const lead = (id: string, over: Partial<DashLead> = {}): DashLead => ({
  id,
  source: 'manual',
  stage: 'new',
  createdAt: '2026-12-01T00:00:00Z',
  valueCentavos: null,
  ...over,
});
const move = (
  leadId: string,
  from: DashMove['from'],
  to: DashMove['to'],
  day: number,
): DashMove => ({
  leadId,
  from,
  to,
  at: `2026-12-${String(day).padStart(2, '0')}T00:00:00Z`,
});

describe('buildDashboard', () => {
  it('counts leads by source, most first', () => {
    const d = buildDashboard(
      [
        lead('a', { source: 'referral' }),
        lead('b', { source: 'walk_in' }),
        lead('c', { source: 'walk_in' }),
      ],
      [],
    );
    expect(d.bySource).toEqual([
      { source: 'walk_in', count: 2 },
      { source: 'referral', count: 1 },
    ]);
  });

  it('a lead counts for every stage up to the furthest it reached, even if later lost', () => {
    const d = buildDashboard(
      [lead('a', { stage: 'qualified' }), lead('b', { stage: 'lost' }), lead('c')],
      [
        move('a', 'new', 'contacted', 2),
        move('a', 'contacted', 'qualified', 3),
        move('b', 'new', 'contacted', 2),
        move('b', 'contacted', 'lost', 4),
      ],
    );
    expect(d.funnel.slice(0, 4).map((f) => [f.stage, f.reached])).toEqual([
      ['new', 3],
      ['contacted', 2],
      ['qualified', 1],
      ['site_survey', 0],
    ]);
    expect(d.funnel[1]!.fromPrevious).toBeCloseTo(2 / 3);
    expect(d.funnel[4]!.fromPrevious).toBeNull();
    expect(d.lost).toBe(1);
  });

  it('skipping stages still counts the stages in between as reached', () => {
    const d = buildDashboard(
      [lead('a', { stage: 'proposal_sent' })],
      [move('a', 'new', 'proposal_sent', 5)],
    );
    expect(d.funnel.find((f) => f.stage === 'design')!.reached).toBe(1);
  });

  it('averages days in each stage from stays that ended', () => {
    const d = buildDashboard(
      [lead('a', { stage: 'qualified' }), lead('b', { stage: 'contacted' })],
      [
        move('a', 'new', 'contacted', 3),
        move('a', 'contacted', 'qualified', 8),
        move('b', 'new', 'contacted', 5),
      ],
    );
    expect(d.daysInStage.find((s) => s.stage === 'new')).toEqual({
      stage: 'new',
      days: 3,
      stays: 2,
    });
    expect(d.daysInStage.find((s) => s.stage === 'contacted')).toEqual({
      stage: 'contacted',
      days: 5,
      stays: 1,
    });
    expect(d.daysInStage.find((s) => s.stage === 'qualified')!.days).toBeNull();
  });

  it('pipeline value is the deal value of leads not yet won', () => {
    const d = buildDashboard(
      [
        lead('a', { stage: 'proposal_sent', valueCentavos: 25_000_000 }),
        lead('b', { stage: 'won', valueCentavos: 40_000_000 }),
        lead('c', { stage: 'lost', valueCentavos: 10_000_000 }),
        lead('d', { stage: 'new' }),
      ],
      [],
    );
    expect(d.pipelineValueCentavos).toBe(25_000_000);
    expect(d.openLeads).toBe(2);
    expect(OPEN_STAGES.at(-1)).toBe('negotiation');
  });

  it('periods', () => {
    expect(periodStart('30', new Date('2026-12-31T00:00:00Z'))).toBe('2026-12-01T00:00:00.000Z');
    expect(periodStart('all', new Date())).toBeNull();
  });
});
