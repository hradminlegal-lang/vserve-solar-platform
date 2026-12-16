import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Campaigns, monthly spend and cost reports on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function ownerWithCompany(page: Page): Promise<string> {
  const slug = unique('cmp');
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Camp ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  return slug;
}

test('add a campaign, enter spend, and see cost per lead', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/campaigns`);
  await expect(page.getByRole('heading', { name: 'No campaigns yet' })).toBeVisible();

  const form = page.getByRole('form', { name: 'New campaign' });
  await form.getByLabel('Campaign name', { exact: true }).fill('Bacoor flyers');
  await form.getByLabel('Where it runs').selectOption('print');
  await form.getByLabel('UTM campaign name (optional)').fill('Bad Name!');
  await form.getByRole('button', { name: 'Add campaign' }).click();
  await expect(
    form.getByText('Use lowercase letters, numbers, dots, dashes or underscores.'),
  ).toBeVisible();
  await form.getByLabel('UTM campaign name (optional)').fill('bacoor-flyers');
  await form.getByRole('button', { name: 'Add campaign' }).click();
  await expect(page.getByRole('heading', { name: 'Bacoor flyers' })).toBeVisible();

  const spend = page.getByRole('form', { name: 'Spend for Bacoor flyers' });
  await spend.getByLabel('Spent (₱)').fill('3000');
  await spend.getByRole('button', { name: 'Save spend' }).click();
  await expect(spend.getByText('Spend saved.')).toBeVisible();
  await expect(page.getByRole('cell', { name: '₱3,000' }).last()).toBeVisible();
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);

  for (const name of ['Ana Reyes', 'Ben Cruz']) {
    await page.goto(`/w/${slug}/leads/new`);
    await page.getByLabel('Customer name').fill(name);
    await page.getByLabel('Mobile number').fill('0917 555 1234');
    await page.getByLabel('Campaign (optional)').selectOption({ label: 'Bacoor flyers' });
    await page.getByRole('button', { name: 'Add lead' }).click();
    await expect(page.getByText('Lead added.')).toBeVisible();
  }
  await page.goto(`/w/${slug}/reports`);
  const table = page.getByRole('region', { name: 'Cost by campaign' });
  await expect(
    table.getByRole('row', { name: /^Bacoor flyers ₱3,000 2 ₱1,500 0 — 0 —$/ }),
  ).toBeVisible();
});
