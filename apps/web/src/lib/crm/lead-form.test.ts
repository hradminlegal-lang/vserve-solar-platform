import { describe, expect, it } from 'vitest';
import { fillTemplate, manilaLocalToIso, parseLeadForm } from './lead-form';

const form = (v: Record<string, string>) => (k: string) => v[k] ?? '';

describe('parseLeadForm', () => {
  it('turns pesos into centavos and blanks into null', () => {
    const { patch, errors } = parseLeadForm(
      form({
        fullName: 'Rosa Santos',
        bill: '6,204.50',
        budget: '₱200,000',
        kwh: '412',
        timeline: '3',
        occupancy: 'owner',
        roofSuitable: 'yes',
      }),
    );
    expect(errors).toEqual({});
    expect(patch).toMatchObject({
      fullName: 'Rosa Santos',
      monthlyBillCentavos: 620_450,
      budgetCentavos: 20_000_000,
      monthlyKwh: 412,
      timelineMonths: 3,
      occupancy: 'owner',
      roofSuitable: true,
      email: null,
      lat: null,
      lng: null,
    });
  });
  it('rejects bad values with plain messages', () => {
    const { errors } = parseLeadForm(
      form({
        fullName: '',
        phone: '123',
        bill: '-5',
        timeline: '2.5',
        lat: '14.2',
        daytime: '120',
      }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'bill',
      'daytime',
      'fullName',
      'lat',
      'phone',
      'timeline',
    ]);
  });
  it('needs both coordinates and keeps them inside the Philippines', () => {
    expect(parseLeadForm(form({ fullName: 'Ana', lat: '35', lng: '139' })).errors).toMatchObject({
      lat: expect.any(String),
      lng: expect.any(String),
    });
    expect(
      parseLeadForm(form({ fullName: 'Ana', lat: '14.27', lng: '121.07' })).patch,
    ).toMatchObject({ lat: 14.27, lng: 121.07 });
  });
  it('ignores unknown choices', () => {
    expect(
      parseLeadForm(form({ fullName: 'Ana', goal: 'mine', preferredChannel: 'fax' })).patch,
    ).toMatchObject({
      goal: null,
      preferredChannel: null,
    });
  });
});

describe('helpers', () => {
  it('reads task times as Manila time', () => {
    expect(manilaLocalToIso('2026-12-18T09:00')).toBe('2026-12-18T01:00:00.000Z');
    expect(manilaLocalToIso('tomorrow')).toBeNull();
  });
  it('fills {name} with the first name', () => {
    expect(fillTemplate('Hi {name}!', 'Rosa Santos')).toBe('Hi Rosa!');
  });
});
