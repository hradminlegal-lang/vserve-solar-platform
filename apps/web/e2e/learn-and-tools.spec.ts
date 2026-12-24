import { expect, test } from '@playwright/test';

test('a quick calculator works out new numbers and flags a bad design in words', async ({
  page,
}) => {
  await page.goto('/tools/string-size');
  await expect(page.getByTestId('quick-result')).toHaveText('3 to 11 panels');
  await expect(page.getByText(/signed by a licensed engineer/)).toBeVisible();
  await page.getByLabel(/^Inverter highest input voltage/).fill('500');
  await page.getByRole('button', { name: 'Show results' }).click();
  await expect(page.getByTestId('quick-result')).toHaveText('3 to 9 panels');
  await page.goto('/tools/string-size?imax=10');
  await expect(page.getByText('Too high for this inverter')).toBeVisible();
  await page.goto('/tools/wire-size?len=300&mm=4');
  await expect(page.getByText('voltage drop. Too much for your limit.')).toBeVisible();
  // A size that is not sold falls back to the example.
  await page.goto('/tools/wire-size?mm=5');
  await expect(page.getByLabel('Wire size, mm²')).toHaveValue('4');
});

test('the roof tool draws the panels', async ({ page }) => {
  await page.goto('/tools/panel-fit');
  await expect(page.getByRole('img', { name: /9 panels in 3 rows of 3/ })).toBeVisible();
  await page.goto('/tools/nope');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('guides open from the list, say who checked them, and lead to a tool', async ({ page }) => {
  await page.goto('/learn');
  await page.getByRole('button', { name: 'Ipakita sa Tagalog' }).click();
  await expect(page.getByText(/Ito ang binabayaran mo sa bill/)).toBeVisible();
  await page.getByRole('group', { name: 'Show guides for' }).getByText('Technicians').click();
  await expect(page.getByRole('link', { name: /How to choose a solar company/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Clean solar panels the right way/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Clean solar panels the right way',
  );
  await expect(page.getByText('Checked by Rachanee Munar, Dec 24, 2026')).toBeVisible();
  await expect(page.getByText('Draft guide')).toHaveCount(0);
  await page.getByRole('link', { name: 'Is a cleaning worth it?' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Will a cleaning pay for itself?',
  );
});

test('every promo and rule shows its source and the day it was checked', async ({ page }) => {
  await page.goto('/promos');
  await expect(page.getByRole('heading', { name: 'Government rules that help' })).toBeVisible();
  const lines = page.getByRole('main').getByRole('listitem');
  for (const line of await lines.all()) {
    await expect(line.getByRole('link').first()).toHaveAttribute('href', /^https:\/\//);
    await expect(line).toContainText(/Checked \d+ \w+ \d{4}|Checked \w+ \d+, \d{4}/);
  }
});

test('a visitor looks inside the sample accounts without signing in', async ({ page }) => {
  await page.goto('/join');
  await page.getByRole('link', { name: 'Look inside a sample account first' }).click();
  await page.getByRole('link', { name: /Ana’s account/ }).click();
  await expect(page.getByRole('heading', { name: 'Kumusta, Ana!' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Offers side by side' });
  await expect(table.getByRole('columnheader', { name: 'Demo Sun Trading' })).toBeVisible();
  await expect(table.getByText('Not in writing').first()).toBeVisible();
  await expect(page.getByText('Ask questions first')).toBeVisible();
  const others = page.getByRole('navigation', { name: 'Sample accounts' });
  await others.getByRole('link', { name: 'Jun' }).click();
  await expect(page.getByRole('heading', { name: 'They picked Jun' })).toBeVisible();
  await others.getByRole('link', { name: 'Marco' }).click();
  await page.getByRole('link', { name: 'Open the sample pipeline' }).click();
  await expect(page).toHaveURL(/\/w\/demo\/pipeline$/);
});
