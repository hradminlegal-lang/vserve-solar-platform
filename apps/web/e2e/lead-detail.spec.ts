import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Lead screen on the in-memory services (AUTH_DRIVER=fake, test bill reader). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function leadPage(page: Page): Promise<string> {
  const slug = unique('lead');
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Lead ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  await page.goto(`/w/${slug}/leads/new`);
  await page.getByLabel('Customer name').fill('Rosa Santos');
  await page.getByLabel('Mobile number').fill('0917 555 1234');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await page.getByRole('link', { name: 'Rosa Santos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rosa Santos' })).toBeVisible();
  return slug;
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

test('edit details and the score follows the five checks', async ({ page }) => {
  await leadPage(page);
  await expect(page.getByText('Hot · score', { exact: false })).toHaveCount(0);
  await page.getByRole('link', { name: 'Edit details' }).click();
  await page.getByLabel('Lives there as').selectOption('owner');
  await page.getByLabel('Wants it within (months)').fill('2');
  await page.getByLabel('Monthly bill (₱)').fill('9000');
  await page.getByLabel('Latitude').fill('35');
  await page.getByLabel('Longitude').fill('121.07');
  await page.getByRole('button', { name: 'Save lead' }).click();
  await expect(page.getByText('Latitude in the Philippines is between 4 and 22.')).toBeVisible();
  await expect(page.getByLabel('Monthly bill (₱)')).toHaveValue('9000');
  await page.getByLabel('Latitude').fill('14.27');
  await page.getByRole('button', { name: 'Save lead' }).click();

  await expect(page.getByText('Lead saved.')).toBeVisible();
  await expect(page.getByText('Warm · score 60')).toBeVisible();
  await expect(page.getByText('₱9,000')).toBeVisible();
  await expect(page.getByText('14.27000, 121.07000')).toBeVisible();
  await axe(page);
});

test('notes, calls and tasks go on the timeline', async ({ page }) => {
  await leadPage(page);
  const timeline = page.getByRole('list', { name: 'Timeline' });
  await page.getByRole('button', { name: 'Add to timeline' }).click();
  await expect(page.getByText('Write a note.')).toBeVisible();
  await page.getByLabel('What happened').fill('Asked for a site visit on Saturday.');
  await page.getByRole('button', { name: 'Add to timeline' }).click();
  await expect(timeline.getByText('Asked for a site visit on Saturday.')).toBeVisible();
  await page.getByLabel('Type').selectOption('call');
  await page.getByLabel('What happened').fill('Confirmed 9am.');
  await page.getByRole('button', { name: 'Add to timeline' }).click();
  await expect(timeline.getByText('Confirmed 9am.')).toBeVisible();
  await expect(timeline.getByText('Call', { exact: true })).toBeVisible();

  await page.getByRole('textbox', { name: 'Task' }).fill('Site visit');
  await page.getByLabel('Due (Manila time)').fill('2030-01-05T09:00');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText('Due Jan 5, 2030', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Mark done: Site visit' }).click();
  await expect(page.getByText('No open tasks.')).toBeVisible();
  await expect(timeline.getByText('Done: Site visit')).toBeVisible();
});

test('reading a bill asks a person to check unsure values first', async ({ page }) => {
  await leadPage(page);
  await page.getByLabel('File', { exact: true }).setInputFiles({
    name: 'meralco-oct.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    ),
  });
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByText('File uploaded.')).toBeVisible();

  await page.getByRole('button', { name: 'Read bill meralco-oct.png' }).click();
  const reading = page.getByLabel('Bill reading');
  await expect(reading.getByLabel('kWh used')).toHaveValue('398');
  await expect(reading.getByText('Check this')).toBeVisible();
  const save = reading.getByRole('button', { name: 'Save to lead' });
  await expect(save).toBeDisabled();
  await reading.getByLabel('I checked the rate per kwh on the bill').check();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Bill values saved to the lead.')).toBeVisible();
  await expect(page.getByText('398 kWh')).toBeVisible();
  await expect(page.getByText('Bill read by AI')).toBeVisible();
  await axe(page);

  // At most 3 reads per lead per day.
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Read bill meralco-oct.png' }).click();
    await page.getByLabel('Bill reading').getByRole('button', { name: 'Discard' }).click();
  }
  await page.getByRole('button', { name: 'Read bill meralco-oct.png' }).click();
  await expect(
    page.getByText('This lead has had 3 bill reads today.', { exact: false }),
  ).toBeVisible();
});

test('a message from a template is copied and logged', async ({ page, context, browserName }) => {
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await leadPage(page);
  await page.getByLabel('Template').selectOption({ label: 'First reply (Viber)' });
  await expect(page.getByLabel('Message')).toHaveValue(/^Hi Rosa, thanks/);
  await page.getByRole('button', { name: 'Copy and log' }).click();
  await expect(page.getByText('Message copied and logged.')).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Timeline' }).getByText('Viber message copied'),
  ).toBeVisible();
});

test('board cards open the lead', async ({ page }) => {
  const slug = await leadPage(page);
  await page.goto(`/w/${slug}/pipeline`);
  await page.getByRole('link', { name: 'Rosa Santos' }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/leads/[0-9a-f-]{36}$`));
});
