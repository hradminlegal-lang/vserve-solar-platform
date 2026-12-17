import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Design studio part 1 without the map (prompt 10). In-memory services (AUTH_DRIVER=fake). */

async function designForNewLead(page: Page): Promise<string> {
  const slug = `ds-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Design ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));

  // A panel model with complete datasheet values.
  await page.goto(`/w/${slug}/designs/panels`);
  const f = page.getByRole('form', { name: 'New panel model' });
  await f.getByLabel('Brand').fill('Test');
  await f.getByLabel('Model').fill('TP-600');
  await f.getByLabel('Power (Pmax) (W)').fill('600');
  await f.getByRole('button', { name: 'Add panel model' }).click();
  await expect(f.getByText(/Fill every datasheet value/)).toBeVisible();
  const values: [string, string][] = [
    ['Width (mm)', '1134'],
    ['Length (mm)', '2382'],
    ['Voc (V)', '52.6'],
    ['Isc (A)', '14.6'],
    ['Vmp (V)', '44.2'],
    ['Imp (A)', '13.6'],
    ['Temp. coefficient of Pmax (%/°C)', '-0.29'],
    ['Temp. coefficient of Voc (%/°C)', '-0.25'],
    ['Max system voltage (V)', '1500'],
    ['Max series fuse (A)', '25'],
  ];
  await f.getByLabel('Power (Pmax) (W)').fill('600');
  for (const [l, v] of values) await f.getByLabel(l, { exact: true }).fill(v);
  await f.getByRole('button', { name: 'Add panel model' }).click();
  await expect(page.getByText('Test TP-600 added.')).toBeVisible();

  await page.goto(`/w/${slug}/leads/new`);
  await page.getByLabel('Customer name').fill('Rosa Santos');
  await page.getByLabel('Mobile number').fill('0917 555 1234');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await page.getByRole('link', { name: 'Rosa Santos' }).click();
  await page.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  await page.getByRole('button', { name: 'New design' }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  return slug;
}

const totals = (page: Page) => page.getByTestId('totals');

test('lay out panels: rectangle fill, click to remove, undo and redo, autosave, versions', async ({
  page,
}, info) => {
  test.skip(
    info.project.name === 'mobile',
    'The studio edits on computers; phones get a read-only view (next test).',
  );
  await designForNewLead(page);
  await expect(page.getByRole('heading', { name: 'Option A' })).toBeVisible();
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  // 8 m × 5 m south-facing plane at 20°: 0.4 m edges, 0.6 m ridge -> 9 panels in landscape.
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  await expect(totals(page)).toHaveText('9 panels · 5.40 kWp');

  await page.getByRole('button', { name: 'Add or remove panels' }).click();
  await page.locator('polygon[data-panel="0"]').click();
  await expect(totals(page)).toHaveText('8 panels · 4.80 kWp');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(totals(page)).toHaveText('9 panels · 5.40 kWp');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(totals(page)).toHaveText('8 panels · 4.80 kWp');
  await page.keyboard.press('Control+z');
  await expect(totals(page)).toHaveText('9 panels · 5.40 kWp');

  // Autosave keeps the work through a reload.
  await expect(page.getByText('Autosaved')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(totals(page)).toHaveText('9 panels · 5.40 kWp');

  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved as version 1.')).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^Version 1: 9 panels, 5\.40 kWp/)).toBeVisible();
  await expect(
    page.getByText(
      /Design estimate\. Final design verified on site and signed by a licensed engineer\./,
    ),
  ).toBeVisible();
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});

test('phones get a read-only view', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Phone view only.');
  await designForNewLead(page);
  await expect(page.getByText('View only on phones')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Tools' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save version' })).toHaveCount(0);
});

test('panning with 200+ panels stays smooth', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  await designForNewLead(page);
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  await page.getByLabel('Width along the eave (m)').fill('60');
  await page.getByLabel('Depth up the slope (m)').fill('12');
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  const n = Number((await totals(page).textContent())!.split(' ')[0]);
  expect(n).toBeGreaterThanOrEqual(200);

  const box = (await page.getByRole('img', { name: /^Roof plan/ }).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  const fps = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const t0 = performance.now();
        const tick = () => {
          frames++;
          if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
          else resolve((frames * 1000) / (performance.now() - t0));
        };
        requestAnimationFrame(tick);
      }),
  );
  for (let i = 0; i < 60; i++) await page.mouse.move(box.x + 20 + i * 5, box.y + 20 + i * 2);
  await page.mouse.up();
  console.log(`studio idle frame rate with ${n} panels: ${fps.toFixed(0)} fps`);
  // Panning moves one transform; it never re-renders the panels.
  const moved = await page.evaluate(async () => {
    const svg = document.querySelector('svg[aria-label^="Roof plan"]')!;
    const g = svg.querySelector('g')!;
    const before = g.getAttribute('transform');
    const r = svg.getBoundingClientRect();
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) {
      svg.dispatchEvent(
        new PointerEvent('pointerdown', {
          clientX: r.left + 10,
          clientY: r.top + 10,
          bubbles: true,
          pointerId: 1,
        }),
      );
      svg.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: r.left + 14,
          clientY: r.top + 12,
          bubbles: true,
          pointerId: 1,
        }),
      );
      svg.dispatchEvent(
        new PointerEvent('pointerup', {
          clientX: r.left + 14,
          clientY: r.top + 12,
          bubbles: true,
          pointerId: 1,
        }),
      );
      await new Promise((res) => requestAnimationFrame(res));
    }
    const ms = performance.now() - t0;
    return { changed: g.getAttribute('transform') !== before, fps: (60 * 1000) / ms };
  });
  console.log(`studio panning: ${moved.fps.toFixed(0)} frames per second`);
  expect(moved.changed).toBe(true);
  expect(moved.fps).toBeGreaterThan(30);
});
