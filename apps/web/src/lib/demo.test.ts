import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { type Category, designReady, parseSpecs } from './catalog/specs';
import { isValidSlug } from './companies/rules';
import { isDemo } from './demo';

const seed = readFileSync(new URL('../../../../supabase/demo/seed.sql', import.meta.url), 'utf8');

it('every sample product has complete, valid specs for its category', () => {
  const rows = [...seed.matchAll(/^ {2}\('(\w+)', 'Demo', '([^']+)', '(\{.*\})'\)/gm)];
  expect(rows).toHaveLength(24);
  for (const [, category, model, specs] of rows) {
    const s = JSON.parse(specs!);
    expect(parseSpecs(category as Category, s).success, model).toBe(true);
    if (['panel', 'inverter', 'battery'].includes(category!))
      expect(designReady(category!, s), model).toBe(true);
  }
});
it('only the seed can use a demo- address', () => {
  expect(isDemo('demo-solar-supply')).toBe(true);
  expect(isDemo('sun-demo')).toBe(false);
  expect(isValidSlug('demo-solar-supply')).toBe(false);
});
