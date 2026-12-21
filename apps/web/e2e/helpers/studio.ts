import { expect, type Page } from '@playwright/test';

/** Shared design-studio setup for end-to-end tests (in-memory services, AUTH_DRIVER=fake). */
export async function designForNewLead(page: Page, opts: { pin?: boolean } = {}): Promise<string> {
  return (await designAndLead(page, opts)).slug;
}

export async function designAndLead(
  page: Page,
  opts: { pin?: boolean } = {},
): Promise<{ slug: string; leadUrl: string }> {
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
  const leadUrl = page.url();
  if (opts.pin) {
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
  return { slug, leadUrl };
}

/**
 * A lead with a pin, use and daytime share; a signed-off design with energy, an inverter, strings
 * and a parts list. The owner is the company's PRC REE. Returns the slug and the lead page URL.
 */
export async function signedDesign(page: Page): Promise<{ slug: string; leadUrl: string }> {
  const { slug, leadUrl } = await designAndLead(page, { pin: true });
  const designUrl = page.url();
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
  await signing.getByLabel('I reviewed the saved version and its report.').check();
  await signing.getByRole('button', { name: 'Sign off' }).click();
  await expect(page.getByTestId('design-status')).toHaveText('Signed off');
  return { slug, leadUrl };
}
