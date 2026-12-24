import { describe, expect, it } from 'vitest';
import { isReservedSlug, isValidSlug } from '../companies/rules';
import { CustomerDraftSchema, slugChoices, startProfile } from './draft';
import { PLACE_NAMES, placePoint, PLACES } from './places';

const draft = {
  bill: 6000,
  property: 'house',
  roof: 'metal',
  city: 'Biñan, Laguna',
  goal: 'both',
  months: 3,
} as const;

describe('customer sign-up draft', () => {
  it('turns the bill into monthly kWh with the rate from settings', () => {
    expect(startProfile(CustomerDraftSchema.parse(draft), 15.06)).toEqual({
      city: 'Biñan, Laguna',
      propertyType: 'house',
      roofType: 'metal',
      monthlyKwh: 398,
      goal: 'both',
      timelineMonths: 3,
    });
  });
  it('leaves the roof open when they are not sure', () => {
    const p = startProfile(CustomerDraftSchema.parse({ ...draft, roof: 'unknown' }), 15.06);
    expect(p.roofType).toBeNull();
  });
  it('refuses bills off the slider and empty cities', () => {
    expect(CustomerDraftSchema.safeParse({ ...draft, bill: 0 }).success).toBe(false);
    expect(CustomerDraftSchema.safeParse({ ...draft, city: ' ' }).success).toBe(false);
  });
});

describe('company web address', () => {
  it('offers valid, unreserved choices', () => {
    for (const name of ['Sun & Sons Solar Inc.', 'Ñ', 'VServe Copy', 'Demo Rooftop', 'Admin']) {
      const good = slugChoices(name).filter((s) => isValidSlug(s) && !isReservedSlug(s));
      expect(good.length, name).toBeGreaterThanOrEqual(3);
    }
    expect(slugChoices('Sun & Sons Solar Inc.')[0]).toBe('sun-and-sons-solar-inc');
  });
});

describe('places', () => {
  it('are all in the Philippines and near where they should be', () => {
    for (const [name, [lat, lng]] of Object.entries(PLACES)) {
      expect(lat, name).toBeGreaterThan(5);
      expect(lat, name).toBeLessThan(19);
      expect(lng, name).toBeGreaterThan(117);
      expect(lng, name).toBeLessThan(127);
    }
    // Everything in Laguna is within 50 km of Calamba.
    const [a, b] = PLACES['Calamba, Laguna']!;
    for (const n of PLACE_NAMES.filter((x) => x.endsWith('Laguna'))) {
      const [lat, lng] = PLACES[n]!;
      expect(Math.hypot((lat - a) * 111, (lng - b) * 107.6), n).toBeLessThan(50);
    }
  });
  it('are found the way people type them', () => {
    const rosa = placePoint('Santa Rosa, Laguna');
    expect(rosa).not.toBeNull();
    for (const s of ['Sta. Rosa', 'santa rosa', 'Santa Rosa City, Laguna', 'STA ROSA, LAGUNA'])
      expect(placePoint(s), s).toEqual(rosa);
    expect(placePoint('binan')).toEqual(placePoint('Biñan, Laguna'));
    expect(placePoint('Nowhere')).toBeNull();
  });
});
