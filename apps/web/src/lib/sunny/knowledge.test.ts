import { expect, it } from 'vitest';
import { type Guide, GUIDES, WORDS } from '../learn/guides';
import { PROMOS } from '../learn/promos';
import { PERSON_LABEL, TOOLS } from '../tools';

/**
 * Builds supabase/functions/sunny/knowledge.ts from the site's own tools, guides, words and rules, so
 * Sunny never knows something the site does not say. After a change to those files, rebuild it with
 * `npx vitest run src/lib/sunny/knowledge.test.ts -u` and deploy the function again.
 */
const block = (b: Guide['body'][number]) =>
  'h' in b
    ? `${b.h}:`
    : 'p' in b
      ? b.p
      : 'table' in b
        ? b.table.rows
            .map((r) => r.map((c, i) => (i ? `${b.table.head[i]} ${c}` : c)).join(', '))
            .join('. ')
        : ('ol' in b ? b.ol : b.ul).join(' ');

it('keeps Sunny’s notes the same as the site', async () => {
  const notes = [
    'TOOLS (id: name. what it does. who it is for)',
    ...TOOLS.map(
      (t) => `${t.id}: ${t.name}. ${t.text}. ${t.who.map((w) => PERSON_LABEL[w]).join(', ')}.`,
    ),
    'GUIDES (id: question. answer)',
    ...GUIDES.map((g) => `${g.id}: ${g.title} ${g.answer} ${g.body.map(block).join(' ')}`),
    'WORDS',
    ...WORDS.map((w) => `${w.word}: ${w.en}`),
    'OFFERS AND RULES',
    ...PROMOS.map((p) => `${p.title}. ${p.text} (${p.source.name}, checked ${p.checkedOn})`),
  ].join('\n');
  // A small prompt keeps answers quick and the free limit far away.
  expect(notes.length).toBeLessThan(20_000);
  const file = `// Built from the site by apps/web/src/lib/sunny/knowledge.test.ts. Do not edit by hand.
// prettier-ignore
export const TOOL_IDS: readonly string[] = ${JSON.stringify(TOOLS.map((t) => t.id))};
// prettier-ignore
export const GUIDE_IDS: readonly string[] = ${JSON.stringify(GUIDES.map((g) => g.id))};
// prettier-ignore
export const KNOWLEDGE = ${JSON.stringify(notes)};
`;
  await expect(file).toMatchFileSnapshot('../../../../../supabase/functions/sunny/knowledge.ts');
});
