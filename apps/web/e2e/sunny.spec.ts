import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** The cookie vs_sunny=on stands in for the AI key (local browser tests only). */
const photo = { name: 'bill.png', mimeType: 'image/png', buffer: Buffer.from('not a real photo') };

test('without the key, every Sunny door says coming soon', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Ask Sunny/ }).click();
  await expect(page.getByRole('dialog', { name: 'Sunny is coming soon' })).toBeVisible();
  await page.goto('/start/customer');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Take a photo of my bill/ }).click();
  await expect(page.getByRole('dialog', { name: 'Reading bills: coming soon' })).toBeVisible();
});

test.describe('with the key', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([
      { name: 'vs_sunny', value: 'on', url: baseURL ?? 'http://localhost:3100' },
    ]);
  });

  test('Sunny answers, points to a tool, and hides a phone number', async ({ page }) => {
    await page.goto('/tools');
    await page.getByRole('button', { name: /Ask Sunny/ }).click();
    const box = page.getByRole('dialog', { name: 'Ask Sunny' });
    await expect(box.getByText(/is an AI by Google and can be wrong/)).toBeVisible();
    await box.getByLabel('Your question for Sunny').fill('Call me at 0917 555 0143 about solar');
    await box.getByRole('button', { name: 'Send' }).click();
    await expect(box.getByText('Sample answer to: Call me at [number] about solar')).toBeVisible();
    expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
    await box.getByRole('link', { name: 'Battery for brownouts' }).click();
    await expect(page).toHaveURL(/\/calculators\/battery$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a bill photo moves the slider, and the person checks it', async ({ page }) => {
    await page.goto('/start/customer');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('slider').fill('15000');
    await page.getByLabel(/Take a photo of my bill/).setInputFiles(photo);
    await expect(page.getByText('We read ₱5,994 and 398 kWh.')).toBeVisible();
    await expect(page.getByRole('slider')).toHaveValue('6000');
  });

  test('a certificate photo fills in the company name and number', async ({ page }) => {
    await page.goto('/start/company');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByLabel(/Scan my DTI or SEC certificate/).setInputFiles(photo);
    await expect(page.getByText('Filled in below. Check it against your paper.')).toBeVisible();
    await expect(page.getByLabel('Registered business name')).toHaveValue('Araw Solar');
    await expect(page.getByLabel('DTI or SEC number')).toHaveValue('1234567');
  });
});
