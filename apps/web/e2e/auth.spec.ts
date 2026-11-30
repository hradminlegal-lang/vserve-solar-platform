import { expect, type Page, test } from '@playwright/test';

/** Runs against the in-memory account service (AUTH_DRIVER=fake): any email, code 123456. */

async function signIn(page: Page, email: string, next?: string) {
  await page.goto(next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();
  await page.getByLabel('Code from the email').fill('123 456');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const uniqueEmail = (tag: string) =>
  `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.ph`;

test('first sign-in asks for consent, then shows the profile', async ({ page }) => {
  const email = uniqueEmail('first');
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('not-an-email@x');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/That code is wrong or has expired/)).toBeVisible();

  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Before you continue' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Tick the box to continue.')).toBeVisible();
  await page.getByLabel(/I agree to VServe Solar processing my data/).check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  await expect(page.getByText('Nothing saved yet')).toBeVisible();
});

test('profile checks the mobile number and saves it', async ({ page }) => {
  await signIn(page, uniqueEmail('profile'));
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Name').fill('Ana Santos');
  await page.getByLabel('Mobile number').fill('12345');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText(/Enter a Philippine mobile number/)).toBeVisible();

  await page.getByLabel('Mobile number').fill('+63 917 123 4567');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  await expect(page.getByLabel('Mobile number')).toHaveValue('09171234567');
  await expect(page.getByLabel('Name')).toHaveValue('Ana Santos');
});

test('a signed-in customer saves a calculation and sees it on Me', async ({ page }) => {
  await page.goto('/calculators/battery?hours=8');
  await page.getByRole('button', { name: 'Save to my profile' }).click();
  await page.getByRole('link', { name: 'Go to sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=/);

  const email = uniqueEmail('saver');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(/\/calculators\/battery\?hours=8/);
  await page.getByRole('button', { name: 'Save to my profile' }).click();
  await expect(page.getByText('Saved to your profile.')).toBeVisible();

  await page.goto('/me');
  await expect(page.getByRole('link', { name: 'Battery backup' })).toBeVisible();
  await expect(page.getByText(/^Saved \w{3} \d/)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'Sign in to see your profile' })).toBeVisible();
});

test('sign-in never redirects to another site', async ({ page }) => {
  const email = uniqueEmail('redirect');
  await signIn(page, email, 'https://evil.example/');
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/me$/);
});

test('the code step without a pending email asks to start again', async ({ page }) => {
  await page.goto('/sign-in?step=code');
  await expect(page.getByLabel('Email')).toBeVisible();
});
