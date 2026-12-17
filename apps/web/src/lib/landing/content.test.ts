import { describe, expect, it } from 'vitest';
import { readContent, starterContent, utmFrom } from './content';

describe('landing content', () => {
  it('starts from the template text', () => {
    expect(readContent({}, 'roof', 'Sunrise').headline).toBe('Is your roof right for solar?');
    expect(starterContent('bill', 'Sunrise').seoTitle).toBe('Solar panels from Sunrise');
  });
  it('clips text, drops unknown colours, bad image paths and thin testimonials', () => {
    const c = readContent(
      {
        headline: `  ${'x'.repeat(100)}  `,
        accent: 'hotpink',
        heroPath: '../../etc/passwd',
        evil: '<script>',
        testimonials: [
          { quote: 'Our bill went from ₱9,000 to ₱2,500.', name: 'Rosa', place: 'Bacoor' },
          { quote: 'short', name: 'Ben' },
          { quote: 'Fast install, clean work, good after-sales.', name: 'Ana' },
          { quote: 'Third good one here for the limit.', name: 'Cora' },
          { quote: 'Fourth is over the limit of three.', name: 'Dan' },
        ],
      },
      'bill',
      'Sunrise',
    );
    expect(c.headline).toHaveLength(80);
    expect(c.accent).toBe('navy');
    expect(c.heroPath).toBeNull();
    expect(c).not.toHaveProperty('evil');
    expect(c.testimonials.map((t) => t.name)).toEqual(['Rosa', 'Ana', 'Cora']);
  });
  it('keeps a valid hero path', () => {
    const p =
      '11111111-1111-1111-1111-111111111111/landing/22222222-2222-2222-2222-222222222222.webp';
    expect(readContent({ heroPath: p }, 'bill', 'S').heroPath).toBe(p);
  });
  it('reads UTMs from the address', () => {
    expect(
      utmFrom({
        utm_campaign: 'dec-fb',
        utm_source: ['fb', 'x'],
        foo: 'bar',
        gclid: 'a'.repeat(200),
      }),
    ).toEqual({
      utm_campaign: 'dec-fb',
      utm_source: 'fb',
    });
  });
});
