import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** Ad lead form connections on the in-memory services (AUTH_DRIVER=fake). Webhooks are unit-tested. */

test('connect Google and Meta lead forms and map extra questions', async ({ page }) => {
  const slug = `ads-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Ads ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  await expect(page.getByRole('link', { name: 'Ad lead forms' })).toBeVisible();
  await page.goto(`/w/${slug}/settings/ads`);

  const google = page.getByRole('form', { name: 'Google Ads key' });
  await google.getByRole('button', { name: 'Make a webhook key' }).click();
  await expect(google.getByText('Copy the key now. It is shown only once.')).toBeVisible();
  await expect(google.getByLabel('Key (paste into Google Ads)')).toHaveValue(/^[0-9a-f]{48}$/);
  await expect(google.getByLabel('Webhook URL (paste into Google Ads)')).toHaveValue(
    /\/functions\/v1\/google-leads$/,
  );

  const map = page.getByRole('form', { name: 'Google field mapping' });
  await map
    .getByLabel('Extra form questions')
    .fill('MONTHLY_BILL = monthly_bill\npromo = somewhere');
  await map.getByRole('button', { name: 'Save mapping' }).click();
  await expect(map.getByText('Check these lines: promo = somewhere')).toBeVisible();
  await map.getByLabel('Extra form questions').fill('MONTHLY_BILL = monthly_bill');
  await map.getByRole('button', { name: 'Save mapping' }).click();
  await expect(map.getByText('Field mapping saved.')).toBeVisible();

  const meta = page.getByRole('form', { name: 'Facebook Page' });
  await meta.getByLabel('Facebook Page ID').fill('my page');
  await meta.getByRole('button', { name: 'Save Page' }).click();
  await expect(
    meta.getByText('The Page ID is the number in your Page’s About section.'),
  ).toBeVisible();
  const pageId = String(Date.now()) + String(Math.floor(Math.random() * 1000)); // unique: a Page belongs to one company
  await meta.getByLabel('Facebook Page ID').fill(pageId);
  await meta.getByLabel('Page access token').fill('EAAB-test-token-0123456789');
  await meta.getByRole('button', { name: 'Save Page' }).click();
  await expect(meta.getByText('Facebook Page saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByText(new RegExp(`Page ${pageId}\\. Token saved`))).toBeVisible();
  await expect(page.getByLabel('Page access token')).toHaveValue('');

  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});
