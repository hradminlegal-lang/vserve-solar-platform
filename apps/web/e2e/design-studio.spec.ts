import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Design studio part 1 without the map (prompt 10). In-memory services (AUTH_DRIVER=fake). */

async function designForNewLead(page: Page, opts: { pin?: boolean } = {}): Promise<string> {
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
  if (opts.pin) {
    const leadUrl = page.url();
    await page.getByRole('link', { name: 'Edit details' }).click();
    await page.getByLabel('Latitude').fill('14.27');
    await page.getByLabel('Longitude').fill('121.07');
    await page.getByLabel(/^Monthly use/).fill('400');
    await page.getByLabel(/^Daytime use/).fill('40');
    await page.getByRole('button', { name: 'Save lead' }).click();
    await expect(page.getByText('Lead saved.')).toBeVisible();
    await page.goto(leadUrl);
  }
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

test('energy and shading: estimate, heat map, saved with the version', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  await designForNewLead(page, { pin: true });
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  await expect(totals(page)).toHaveText('9 panels · 5.40 kWp');

  await page.getByRole('button', { name: 'Estimate energy' }).click();
  const total = page.getByTestId('energy-total');
  await expect(total).toHaveText(/kWh a year$/);
  const clear = Number((await total.textContent())!.replace(/[^0-9]/g, ''));
  expect(clear).toBeGreaterThan(6000);
  await expect(page.getByTestId('self-use')).toContainText('used in the daytime');
  await expect(page.getByTestId('energy-sources')).toContainText('Test data (no API call)');
  await expect(page.getByTestId('energy-sources')).toContainText('System losses 14%');

  // A tall obstruction east of the plane shades the nearest panels.
  await page.getByRole('button', { name: 'Draw obstruction' }).click();
  // The 8 m plane runs west from x = 0 (its east edge); draw a box 0.5–2 m east of it.
  const pb = (await page.locator('polygon[data-plane]').boundingBox())!;
  const pxPerM = pb.width / 8;
  const east = pb.x + pb.width;
  const bottom = pb.y + pb.height;
  for (const [x, y] of [
    [0.5, 0.2] as const,
    [2, 0.2] as const,
    [2, 4.5] as const,
    [0.5, 4.5] as const,
  ])
    await page.mouse.click(east + x * pxPerM, bottom - y * pxPerM);
  await page.keyboard.press('Enter');
  await page.getByLabel('Height above the eave').fill('4');
  await expect(page.getByText('The layout changed after this estimate. Update it.')).toBeVisible();
  await page.getByRole('button', { name: 'Update estimate' }).click();
  await expect(page.getByText('The layout changed after this estimate.')).toHaveCount(0);
  await expect
    .poll(async () => Number((await total.textContent())!.replace(/[^0-9]/g, '')))
    .toBeLessThan(clear);

  await page.getByLabel('Show shading on panels').check();
  const losses = await page
    .locator('polygon[data-loss]')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-loss'))));
  expect(losses).toHaveLength(9);
  expect(Math.max(...losses)).toBeGreaterThan(Math.min(...losses));
  await expect(page.getByRole('list', { name: 'Shading legend' })).toBeVisible();

  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved as version 1.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Saved with version 1.')).toBeVisible();
  await expect(total).toHaveText(/kWh a year$/);
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});

test('a design without a location explains what to do', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  await designForNewLead(page);
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  await page.getByRole('button', { name: 'Estimate energy' }).click();
  await expect(page.getByText(/This design has no location/)).toBeVisible();
});

test('electrical: inverter catalogue, strings, warnings, override, ready for quote', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  const slug = await designForNewLead(page);
  const designUrl = page.url();

  await page.goto(`/w/${slug}/designs/panels`);
  const f = page.getByRole('form', { name: 'New inverter' });
  await f.getByLabel('Brand').fill('Test');
  await f.getByLabel('Model').fill('TI-5');
  await f.getByLabel('Rated AC power (kW)').fill('5');
  await f.getByRole('button', { name: 'Add inverter' }).click();
  await expect(f.getByText(/Fill every datasheet value/)).toBeVisible();
  for (const [l, v] of [
    ['Rated AC power (kW)', '5'],
    ['AC voltage (V)', '230'],
    ['Max DC input voltage (V)', '600'],
    ['Number of MPPTs', '2'],
    ['MPPT range, low (V)', '90'],
    ['MPPT range, high (V)', '550'],
    ['Max short-circuit current per MPPT (A)', '20'],
    ['String inputs per MPPT', '1'],
  ] as const)
    await f.getByLabel(l, { exact: true }).fill(v);
  await f.getByRole('button', { name: 'Add inverter' }).click();
  await expect(page.getByText('Test TI-5 added.')).toBeVisible();

  await page.goto(designUrl);
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  await expect(totals(page)).toHaveText('9 panels · 5.40 kWp');

  await page.getByLabel('Add an inverter').selectOption({ label: 'Test TI-5 (5 kW, grid-tied)' });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByTestId('design-status')).toHaveText('Draft');
  await page.getByRole('button', { name: 'Save and mark ready' }).click();
  await expect(page.getByText(/Fix or override every warning/)).toBeVisible();

  await page.getByLabel('Lowest air temperature (°C)').fill('18');
  await page.getByLabel('Hottest cell temperature (°C)').fill('70');
  await page.getByLabel('DC cable length (m)').fill('20');
  await page.getByLabel('DC cable size (mm²)').fill('4');
  await page.getByLabel('AC cable length (m)').fill('15');
  await page.getByLabel('AC cable size (mm²)').fill('6');
  await page.getByLabel('DC drop target (%)').fill('2');
  await page.getByLabel('AC drop target (%)').fill('0.5');
  await page.getByRole('button', { name: 'Suggest strings' }).click();
  await expect(page.getByLabel('Row 1: panels in series')).toHaveValue('9');
  await expect(page.getByTestId('open-warnings')).toHaveText('(1 open, 1 in all)');
  const warnings = page.getByRole('list', { name: 'Electrical warnings' });
  await expect(warnings).toContainText('AC voltage drop');

  await warnings.getByLabel(/Reason to override/).fill('Short');
  await expect(warnings.getByRole('button', { name: 'Override' })).toBeDisabled();
  await warnings
    .getByLabel(/Reason to override/)
    .fill('Run measured on site; engineer accepts 0.8%.');
  await warnings.getByRole('button', { name: 'Override' }).click();
  await expect(page.getByTestId('open-warnings')).toHaveText('(0 open, 1 in all)');

  await page.getByRole('button', { name: 'Save and mark ready' }).click();
  await expect(page.getByText(/Ready for quote\.$/)).toBeVisible();
  await expect(page.getByTestId('design-status')).toHaveText('Ready for quote');
  await page.reload();
  await expect(page.getByTestId('design-status')).toHaveText('Ready for quote');
  await expect(page.getByText(/Reason: Run measured on site/)).toBeVisible();

  // Any new version goes back to draft.
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByTestId('design-status')).toHaveText('Draft');
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});

test('parts list: company rules, roof type, hand edits, saved with the version', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  const slug = await designForNewLead(page);
  const designUrl = page.url();

  await page.goto(`/w/${slug}/settings/parts`);
  const f = page.getByRole('form', { name: 'New parts rule' });
  await f.getByLabel('Item').fill('Mid clamp');
  await f.getByLabel('Quantity').fill('2');
  await f.getByLabel('Roof type').selectOption({ label: 'Metal sheet' });
  await f.getByRole('button', { name: 'Add rule' }).click();
  await expect(page.getByText('Mid clamp added.')).toBeVisible();
  await f.getByLabel('Item').fill('PV cable 4 mm²');
  await f.getByLabel('Kind').selectOption({ label: 'Cable and connectors' });
  await f.getByLabel('Quantity').fill('2.2');
  await f.getByLabel('For each').selectOption({ label: 'metre of DC run' });
  await f.getByLabel('Unit').fill('m');
  await f.getByRole('button', { name: 'Add rule' }).click();
  await expect(page.getByText('PV cable 4 mm² added.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Parts rules' }).getByRole('listitem')).toHaveCount(
    2,
  );

  await page.goto(designUrl);
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  const table = page.getByTestId('parts-table');
  await expect(table.locator('[data-line="panel"]')).toBeVisible();
  await expect(table.locator('[data-line^="rule:"]')).toHaveCount(1);
  await expect(page.getByTestId('parts-missing')).toContainText('mounting');

  await page.getByLabel('Roof type', { exact: true }).selectOption({ label: 'Metal sheet' });
  await expect(page.getByLabel('Quantity of Mid clamp')).toHaveValue('18');
  await expect(table).toContainText('Enter the DC cable length in Electrical.');
  await expect(page.getByTestId('parts-missing')).toHaveText(/protection, labour/);
  await page.getByLabel('DC cable length (m)').fill('20');
  await page.getByLabel('DC cable size (mm²)').fill('4');
  await expect(page.getByLabel('Quantity of PV cable 4 mm²')).toHaveValue('44');

  await page.getByLabel('Quantity of Mid clamp').fill('20');
  await expect(table).toContainText('Mid clamp (changed)');
  await page.getByLabel('Add an item').fill('Cable ties');
  await page.getByLabel('Quantity', { exact: true }).fill('100');
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.getByLabel('Quantity of Cable ties')).toHaveValue('100');

  await expect(page.getByText('Autosaved')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.getByLabel('Quantity of Mid clamp')).toHaveValue('20');
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved as version 1.')).toBeVisible();
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});

test('sign-off: PRC REE with own licence, report, signed version stays locked', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  const slug = await designForNewLead(page);
  const designUrl = page.url();

  // The owner is also the company's electrical engineer.
  await page.goto(`/w/${slug}/settings`);
  await page.getByLabel('Name on the licence').fill('Ana Reyes');
  await page.getByLabel('Licence', { exact: true }).selectOption('PRC REE');
  await page.getByLabel('Licence number').fill('REE-12345');
  await page.getByLabel('Team member who holds it').selectOption({ index: 1 });
  await page.getByLabel('Valid until (optional)').fill('2030-12-31');
  await page.getByRole('button', { name: 'Add licensed person' }).click();
  await expect(page.getByText(/team member:/)).toBeVisible();

  await page.goto(`/w/${slug}/designs/panels`);
  const f = page.getByRole('form', { name: 'New inverter' });
  await f.getByLabel('Brand').fill('Test');
  await f.getByLabel('Model').fill('TI-5');
  for (const [l, v] of [
    ['Rated AC power (kW)', '5'],
    ['AC voltage (V)', '230'],
    ['Max DC input voltage (V)', '600'],
    ['Number of MPPTs', '2'],
    ['MPPT range, low (V)', '90'],
    ['MPPT range, high (V)', '550'],
    ['Max short-circuit current per MPPT (A)', '20'],
    ['String inputs per MPPT', '1'],
  ] as const)
    await f.getByLabel(l, { exact: true }).fill(v);
  await f.getByRole('button', { name: 'Add inverter' }).click();
  await expect(page.getByText('Test TI-5 added.')).toBeVisible();

  await page.goto(designUrl);
  await page.getByLabel('Panel model').selectOption({ label: 'Test TP-600 (600 W)' });
  await page.getByRole('button', { name: 'Add plane' }).click();
  await page.getByRole('button', { name: 'Fill all planes' }).click();
  await page.getByLabel('Add an inverter').selectOption({ label: 'Test TI-5 (5 kW, grid-tied)' });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  for (const [l, v] of [
    ['Lowest air temperature (°C)', '18'],
    ['Hottest cell temperature (°C)', '70'],
    ['DC cable length (m)', '20'],
    ['DC cable size (mm²)', '4'],
    ['AC cable length (m)', '15'],
    ['AC cable size (mm²)', '6'],
    ['DC drop target (%)', '2'],
    ['AC drop target (%)', '2'],
  ] as const)
    await page.getByLabel(l).fill(v);
  await page.getByRole('button', { name: 'Suggest strings' }).click();
  await expect(page.getByTestId('open-warnings')).toHaveText('(0 open, 0 in all)');
  await page.getByRole('button', { name: 'Save and mark ready' }).click();
  await expect(page.getByTestId('design-status')).toHaveText('Ready for quote');

  await page.reload();
  const signing = page.getByRole('region', { name: 'Engineer sign-off' });
  await expect(signing).toContainText('Signing as Ana Reyes, PRC REE No. REE-12345.');
  await expect(signing.getByRole('button', { name: 'Sign off' })).toBeDisabled();
  await signing.getByLabel('I reviewed the saved version and its report.').check();
  await signing.getByRole('button', { name: 'Sign off' }).click();
  await expect(page.getByTestId('design-status')).toHaveText('Signed off');
  await page.reload();
  await expect(page.getByText('Version 1 is signed off')).toBeVisible();

  await page.getByRole('link', { name: 'Version 1' }).click();
  await expect(page.getByRole('heading', { name: 'Solar design report' })).toBeVisible();
  await expect(page.getByTestId('report-signoff')).toContainText(
    'Signed off by Ana Reyes, PRC REE No. REE-12345',
  );
  await expect(page.getByRole('img', { name: /^Layout plan/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Single-line diagram/ })).toBeVisible();
  await expect(
    page.getByText(
      'Design estimate. Final design verified on site and signed by a licensed engineer.',
    ),
  ).toBeVisible();
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);

  // Saving again starts a new draft; version 1 stays signed.
  await page.goto(designUrl);
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  await expect(page.getByTestId('design-status')).toHaveText('Draft');
  await page.goto(`${designUrl}/report?v=1`);
  await expect(page.getByTestId('report-signoff')).toContainText('Signed off by Ana Reyes');
  await page.goto(`${designUrl}/report?v=2`);
  await expect(page.getByTestId('report-signoff')).toHaveText('Not signed off yet.');
});
