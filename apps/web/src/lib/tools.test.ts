import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { quickTool } from './quick-tools';
import { bestFor, needsSignIn, PEOPLE, sortedFor, toolHref, TOOLS } from './tools';

const app = fileURLToPath(new URL('../app/', import.meta.url));

describe('tools', () => {
  it('have unique ids and at least one label', () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
    expect(TOOLS.every((t) => t.who.length > 0)).toBe(true);
  });

  it('open pages that exist', () => {
    for (const t of TOOLS) {
      if ('href' in t.to && t.to.href.startsWith('/tools/')) {
        expect(quickTool(t.to.href.slice(7)), t.id).not.toBeNull();
        continue;
      }
      const path =
        'href' in t.to ? `(customer)${t.to.href}/page.tsx` : `w/[company]/${t.to.section}/page.tsx`;
      expect(existsSync(app + path), `${t.id}: ${path}`).toBe(true);
    }
  });

  it('give each kind of person 6 to 8 best tools, in order, that carry their label', () => {
    for (const p of PEOPLE) {
      const best = bestFor(p);
      expect(best.length).toBeGreaterThanOrEqual(6);
      expect(best.length).toBeLessThanOrEqual(8);
      expect(best.map((t) => t.best![p])).toEqual(best.map((_, i) => i + 1));
      expect(best.every((t) => t.who.includes(p))).toBe(true);
    }
  });

  it('keep every tool open to everyone, own tools first', () => {
    for (const p of PEOPLE) {
      const list = sortedFor(p);
      expect(list).toHaveLength(TOOLS.length);
      const firstOther = list.findIndex((t) => !t.who.includes(p));
      expect(list.slice(firstOther).some((t) => t.who.includes(p))).toBe(false);
    }
  });

  it('open workspace tools in the person’s own company', () => {
    const quotes = TOOLS.find((t) => t.id === 'quotes')!;
    expect(toolHref(quotes, 'sun-co')).toBe('/w/sun-co/quotes');
    expect(toolHref(quotes)).toBe('/w');
    expect(needsSignIn(quotes)).toBe(true);
    expect(needsSignIn(TOOLS.find((t) => t.id === 'bill')!)).toBe(false);
  });
});
