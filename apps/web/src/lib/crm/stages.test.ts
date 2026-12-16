import { describe, expect, it } from 'vitest';
import { addWorkingHours, slaState, stageLabel, STAGES } from './stages';

// Manila = UTC+8. 2026-12-14 is a Monday.
const mnl = (s: string) => new Date(`${s}+08:00`);

describe('working hours (Mon–Sat 8:00–17:00 Manila)', () => {
  it('adds within the same day', () => {
    expect(addWorkingHours(mnl('2026-12-14T09:00:00'), 2)).toEqual(mnl('2026-12-14T11:00:00'));
  });
  it('a lead at night counts from 8:00 next morning', () => {
    expect(addWorkingHours(mnl('2026-12-14T22:30:00'), 2)).toEqual(mnl('2026-12-15T10:00:00'));
    expect(addWorkingHours(mnl('2026-12-15T06:00:00'), 2)).toEqual(mnl('2026-12-15T10:00:00'));
  });
  it('carries over closing time', () => {
    expect(addWorkingHours(mnl('2026-12-14T16:00:00'), 2)).toEqual(mnl('2026-12-15T09:00:00'));
  });
  it('skips Sunday', () => {
    // Saturday 16:30 + 2 h -> Monday 09:30
    expect(addWorkingHours(mnl('2026-12-19T16:30:00'), 2)).toEqual(mnl('2026-12-21T09:30:00'));
    expect(addWorkingHours(mnl('2026-12-20T10:00:00'), 2)).toEqual(mnl('2026-12-21T10:00:00'));
  });
  it('respects a company that works Mon–Fri', () => {
    const wh = { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00' };
    expect(addWorkingHours(mnl('2026-12-18T16:00:00'), 2, wh)).toEqual(mnl('2026-12-21T09:00:00'));
  });
  it('treats broken hours as plain hours', () => {
    expect(
      addWorkingHours(mnl('2026-12-14T09:00:00'), 2, { days: [1], start: '17:00', end: '08:00' }),
    ).toEqual(mnl('2026-12-14T11:00:00'));
  });
});

describe('SLA', () => {
  it('new leads are due within 2 working hours', () => {
    const s = slaState('new', mnl('2026-12-14T09:00:00'), mnl('2026-12-14T14:30:00'));
    expect(s.dueAt).toEqual(mnl('2026-12-14T11:00:00'));
    expect(s.overdue).toBe(true);
    expect(s.lateHours).toBe(3);
  });
  it('not overdue before the due time', () => {
    expect(slaState('new', mnl('2026-12-14T09:00:00'), mnl('2026-12-14T10:59:00')).overdue).toBe(
      false,
    );
  });
  it('stages without an SLA, lost and handover are never overdue', () => {
    expect(slaState('design', mnl('2026-01-01T09:00:00'), mnl('2026-12-14T09:00:00')).overdue).toBe(
      false,
    );
    expect(
      slaState('lost', mnl('2026-01-01T09:00:00'), mnl('2026-12-14T09:00:00'), { lost: 1 }).overdue,
    ).toBe(false);
  });
  it('uses company SLAs', () => {
    expect(
      slaState('design', mnl('2026-12-14T09:00:00'), mnl('2026-12-14T12:00:00'), { design: 2 })
        .overdue,
    ).toBe(true);
  });
});

describe('labels', () => {
  it('has 14 stages ending in lost and uses custom labels', () => {
    expect(STAGES).toHaveLength(14);
    expect(stageLabel('site_survey')).toBe('Site survey');
    expect(stageLabel('site_survey', { site_survey: 'Ocular' })).toBe('Ocular');
    expect(stageLabel('site_survey', { site_survey: '  ' })).toBe('Site survey');
  });
});
