import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** CRM pipeline on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function ownerWithCompany(page: Page): Promise<string> {
  const slug = unique('crm');
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`CRM ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  return slug;
}

const column = (page: Page, name: string) =>
  page
    .getByRole('region', { name: 'Pipeline' })
    .locator('section')
    .filter({ has: page.getByRole('heading', { name, exact: false }) })
    .first();

test('add a lead, move it, and losing it needs a reason', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/pipeline`);
  await expect(page.getByRole('heading', { name: 'No leads yet' })).toBeVisible();

  await page.getByRole('link', { name: 'Add lead' }).click();
  await page.getByLabel('Customer name').fill('Rosa Santos');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await expect(page.getByText('Enter a mobile number or an email.')).toBeVisible();
  await expect(page.getByLabel('Customer name')).toHaveValue('Rosa Santos');
  await page.getByLabel('Mobile number').fill('0917 555 1234');
  await page.getByLabel('City or municipality').fill('Bacoor');
  await page.getByLabel('Monthly electric bill (optional) (₱)').fill('9000');
  await page.getByRole('button', { name: 'Add lead' }).click();

  await expect(page.getByText('Lead added.')).toBeVisible();
  await expect(column(page, 'New').getByText('Rosa Santos', { exact: true })).toBeVisible();
  await expect(column(page, 'New').getByText('Bacoor · Bill ₱9,000')).toBeVisible();

  await page.getByLabel('Move Rosa Santos to').selectOption('contacted');
  await expect(column(page, 'Contacted').getByText('Rosa Santos', { exact: true })).toBeVisible();
  await page.reload();
  await expect(column(page, 'Contacted').getByText('Rosa Santos', { exact: true })).toBeVisible();

  await page.getByLabel('Move Rosa Santos to').selectOption('lost');
  const dialog = page.getByRole('dialog', { name: 'Why was Rosa Santos lost?' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Reason').selectOption('competitor');
  await dialog.getByRole('button', { name: 'Mark as lost' }).click();
  await expect(column(page, 'Lost').getByText('Rosa Santos', { exact: true })).toBeVisible();
  await page.reload();
  await expect(column(page, 'Lost').getByText('Rosa Santos', { exact: true })).toBeVisible();

  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});

test('closing the lost dialog leaves the lead where it was', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/leads/new`);
  await page.getByLabel('Customer name').fill('Jose Cruz');
  await page.getByLabel('Email (optional)').fill('jose@example.ph');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await page.getByLabel('Move Jose Cruz to').selectOption('lost');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(column(page, 'New').getByText('Jose Cruz', { exact: true })).toBeVisible();
});

test('a board with 500 leads renders only what is visible and flags overdue leads', async ({
  page,
}) => {
  const slug = await ownerWithCompany(page);
  const started = Date.now();
  await page.goto(`/w/${slug}/pipeline?seed=500`);
  await page.goto(`/w/${slug}/pipeline`);
  await expect(page.getByRole('region', { name: 'Pipeline' })).toBeVisible();
  const loadMs = Date.now() - started;

  await expect(column(page, 'New').locator('h3')).toContainText('250');
  const rendered = await page.getByRole('region', { name: 'Pipeline' }).locator('li').count();
  expect(rendered).toBeLessThan(300);
  expect(loadMs).toBeLessThan(15_000);

  // Scroll the New column to the end; the last cards appear.
  const scroller = column(page, 'New').locator('[data-virtual-column]');
  await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(column(page, 'New').getByText('Sample lead 250', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Overdue/).first()).toBeVisible();

  // Moving a card stays quick with 500 leads on the board.
  const t0 = Date.now();
  await page.getByLabel('Move Sample lead 250 to').selectOption('qualified');
  await expect(
    column(page, 'Qualified').getByText('Sample lead 250', { exact: true }),
  ).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(5_000);
});

test('filters by source and score', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/pipeline?seed=40`);
  await page.goto(`/w/${slug}/pipeline?source=meta_ads`);
  const chips = page
    .getByRole('region', { name: 'Pipeline' })
    .getByText('Meta ad', { exact: true });
  await expect(chips.first()).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Pipeline' }).getByText('Google ad', { exact: true }),
  ).toHaveCount(0);
  await page.goto(`/w/${slug}/pipeline?band=hot`);
  await expect(
    page.getByRole('region', { name: 'Pipeline' }).getByText('Warm', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Pipeline' }).getByText('Hot', { exact: true }).first(),
  ).toBeVisible();
});
