import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Customer onboarding link on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

test('the customer fills in their details and the lead is updated', async ({ page, browser }) => {
  const slug = unique('onb');
  await signIn(page, `${slug}@owner.test`, '/w/new');
  await page.getByLabel('Registered business name').fill(`Sunrise ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  await page.goto(`/w/${slug}/leads/new`);
  await page.getByLabel('Customer name').fill('R. Santos');
  await page.getByLabel('Mobile number').fill('0917 555 1234');
  await page.getByLabel('City or municipality').fill('Bacoor');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await page.getByRole('link', { name: 'R. Santos' }).click();
  await page.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  const leadUrl = page.url();

  await page.getByRole('button', { name: 'Make a link' }).click();
  const field = page.getByLabel('Link for the customer (works once, for 14 days)');
  await expect(field).toHaveValue(/\/onboard\/[0-9a-f]{48}$/);
  const path = new URL(await field.inputValue()).pathname;

  // The customer, in their own browser.
  const customerCtx = await browser.newContext();
  const customer = await customerCtx.newPage();
  await customer.goto(path);
  await expect(
    customer.getByRole('heading', { name: `Your solar details for Sunrise ${slug} Inc.` }),
  ).toBeVisible();
  await axe(customer);
  await customer.getByRole('link', { name: 'Sign in to continue' }).click();
  await signIn(customer, `${slug}@customer.test`, path);
  await customer.waitForURL(new RegExp(path));

  await customer.getByLabel('Your name').fill('Rosa Santos');
  await customer.getByRole('button', { name: /^Send to/ }).click();
  await expect(
    customer.getByText('Please agree so the company can use your details.'),
  ).toBeVisible();
  await expect(customer.getByLabel('Your name')).toHaveValue('Rosa Santos');
  await customer.getByLabel('Mobile number').fill('0917 555 1234');
  await customer.getByLabel('Do you own it or rent it?').selectOption('owner');
  await customer.getByLabel('Usual monthly bill (₱)').fill('6200');
  await customer.getByLabel('When do you want it installed? (months from now)').fill('2');
  await customer.getByLabel('Electric bills (photos or PDF)').setInputFiles({
    name: 'bill-oct.png',
    mimeType: 'image/png',
    buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  await customer.getByLabel(/^I agree that/).check();
  await axe(customer);
  await customer.getByRole('button', { name: /^Send to/ }).click();
  await expect(customer.getByText(`Your details were sent to Sunrise ${slug} Inc.`)).toBeVisible();

  // A link works once.
  await customer.goto(path);
  await expect(customer.getByText('These details were already sent.')).toBeVisible();
  await customerCtx.close();

  // Back to the company.
  await page.goto(leadUrl);
  await expect(page.getByRole('heading', { level: 1, name: 'Rosa Santos' })).toBeVisible();
  await expect(page.getByText('Warm · score 60')).toBeVisible();
  await expect(page.getByText('Bacoor', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/The customer sent their details/)).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Timeline' }).getByText('Customer filled in their details'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Read bill bill-oct.png' })).toBeVisible();
});

test('unknown links say so', async ({ page }) => {
  await page.goto(`/onboard/${'0'.repeat(48)}`);
  await expect(page.getByRole('heading', { name: 'Link not found' })).toBeVisible();
});
