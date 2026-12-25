import { expect, test } from '@playwright/test';

const LINK = '/sample/open/sample-link-for-tests-only-0000000000000000';

test('the private link opens each sample account without a code', async ({ page }) => {
  await page.goto(LINK);
  await expect(page.getByText('everyone with this link sees it')).toBeVisible();
  await page.getByRole('button', { name: 'Open as a customer' }).click();
  await page.waitForURL('**/me');
  await expect(page.getByText('sample-customer@vserve.test')).toBeVisible();

  await page.goto(LINK);
  await page.getByRole('button', { name: 'Open as a technician' }).click();
  await page.waitForURL('**/me');
  await expect(page.getByText('sample-technician@vserve.test')).toBeVisible();

  await page.goto(LINK);
  await page.getByRole('button', { name: 'Open as a company' }).click();
  await page.waitForURL('**/w');
});

test('a wrong or ended link opens nothing', async ({ page }) => {
  await page.goto('/sample/open/not-the-right-link');
  await expect(page.getByRole('heading', { name: 'This link has ended' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Open as/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Look inside' }).click();
  await page.waitForURL('**/sample');
  await page.goto('/me');
  await expect(page.getByText('Signed in as')).toHaveCount(0);
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /sign in/i })
      .first(),
  ).toBeVisible();
});

test('the link warns someone who is signed in as themselves', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('someone-real@example.ph');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/consent|\/me/);
  await page.goto(LINK);
  await expect(page.getByText('You are signed in with your own account')).toBeVisible();
});
