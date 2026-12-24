import { describe, expect, it } from 'vitest';
import { placesLeft } from '../requests/types';
import { placeList, postDates, PostSchema, postTitle, starsText } from './types';

const post = {
  company_id: null,
  service: 'repair',
  details: 'The inverter shows a red light',
  declared_kwp: 5,
  people: 1,
  days: 1,
  day_price_centavos: null,
  start_date: '2027-01-05',
  visit_window: 'morning',
  address: '12 Mabini St',
  barangay: '',
  city: 'Biñan',
  province: '',
  lat: 14.33,
  lng: 121.08,
  contact_phone: '+639171234567',
  photo_path: null,
  on_board: false,
};

describe('marketplace posts', () => {
  it('writes dates the way people say them', () => {
    expect(postDates('2027-01-05', 1)).toBe('5 January');
    expect(postDates('2027-01-05', 3)).toBe('5 to 7 January');
    expect(postDates('2027-01-30', 3)).toBe('30 January to 1 February');
  });
  it('names the work, and the crew when it is more than one person', () => {
    expect(postTitle({ service: 'repair', people: 1 })).toBe('Repair');
    expect(postTitle({ service: 'crew', people: 4 })).toBe('Installation crew, 4 people');
  });
  it('accepts a normal post and refuses cleaning, empty words and a place outside the country', () => {
    expect(PostSchema.safeParse(post).success).toBe(true);
    for (const bad of [{ service: 'cleaning' }, { details: 'Help' }, { lat: 48 }, { people: 0 }])
      expect(PostSchema.safeParse({ ...post, ...bad }).success).toBe(false);
  });
});

describe('marketplace lists', () => {
  it('lists cities in plain words', () => {
    expect(placeList(['Cabuyao'])).toBe('Cabuyao');
    expect(placeList(['Cabuyao', 'Biñan', 'San Pedro'])).toBe('Cabuyao, Biñan and San Pedro');
    expect(placeList(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('A, B, C, D and 2 more');
  });
  it('shows stars only when there are reviews', () => {
    expect(starsText(4.66, 3)).toEqual({ big: '4.7 of 5', small: '3 reviews' });
    expect(starsText(null, 0)).toEqual({ big: 'No reviews', small: 'yet' });
  });
  it('keeps a place for companies that are still deciding', () => {
    expect(
      placesLeft([
        { inviteStatus: 'offered' },
        { inviteStatus: 'accepted' },
        { inviteStatus: 'declined' },
        { inviteStatus: 'expired' },
      ]),
    ).toBe(1);
  });
});
