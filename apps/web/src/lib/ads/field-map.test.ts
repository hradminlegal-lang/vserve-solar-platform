import { expect, it } from 'vitest';
import { formatFieldMap, parseFieldMap } from './field-map';

it('reads one mapping per line and reports bad lines', () => {
  const r = parseFieldMap(
    'magkano_bill = monthly_bill\n\nRoof type = NOTE\npromo = somewhere\nno equals',
  );
  expect(r.map).toEqual({ magkano_bill: 'monthly_bill', 'Roof type': 'note' });
  expect(r.bad).toEqual(['promo = somewhere', 'no equals']);
  expect(formatFieldMap(r.map)).toBe('magkano_bill = monthly_bill\nRoof type = note');
});
