import { expect, test } from '@playwright/test';

test('the bill slider updates the estimate without a page load', async ({ page }) => {
  await page.goto('/');
  const result = page.getByTestId('hero-estimate');
  await expect(result).toContainText('₱4,265');
  await expect(result).toContainText('panels, 3 kWp');
  const slider = page.getByRole('slider', { name: 'My monthly bill' });
  await slider.fill('10000');
  await expect(result).toContainText('8');
  await expect(result).not.toContainText('₱4,265');
  await expect(page.getByRole('link', { name: 'Make this estimate mine' })).toHaveAttribute(
    'href',
    /bill=10000$/,
  );
});

test('the picture explains why plain solar stops in a brownout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Brownout' }).click();
  await expect(page.getByText(/Everything is off, even in full sun/)).toBeVisible();
  await page.getByRole('button', { name: 'Hybrid' }).click();
  await expect(page.getByText(/lights, ref and fans stay on/)).toBeVisible();
});

test('Sunny says coming soon', async ({ page }) => {
  await page.goto('/tools');
  await page.getByRole('button', { name: /Ask Sunny/ }).click();
  await expect(page.getByRole('dialog', { name: 'Sunny is coming soon' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('tools carry labels, and the filter keeps only the chosen kind', async ({ page }) => {
  await page.goto('/tools');
  const list = page.getByRole('region', { name: 'All tools' });
  await expect(list.getByRole('link', { name: /Bill to solar size/ })).toContainText('Customers');
  await list.getByRole('button', { name: 'Technicians' }).click();
  await expect(list.getByRole('link', { name: /Find jobs near me/ })).toBeVisible();
  await expect(list.getByRole('link', { name: /Bill to solar size/ })).toHaveCount(0);
});

test('the join page has a door for each kind of person and a sign-in box', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Join or sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Join or sign in' })).toBeVisible();
  for (const name of ['Get solar', 'Clean and repair solar', 'Run my solar company'])
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  await page.getByLabel('Email').fill(`back-${Date.now()}@example.ph`);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByText(/We sent a 6-digit code/)).toBeVisible();
});

test('the top menu stays on one line on small laptops', async ({ page }) => {
  for (const width of [1024, 1040, 1180, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/promos');
    const header = await page.locator('header').first().boundingBox();
    expect(header!.height, `${width} px wide`).toBeLessThan(70);
  }
});
