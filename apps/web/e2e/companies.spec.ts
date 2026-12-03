import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Company sign-up and team, on the in-memory services (AUTH_DRIVER=fake; code 123456). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page, email: string, next = '/me') {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

async function createCompany(page: Page, name: string) {
  await page.goto('/w/new');
  await page.getByLabel('Registered business name').fill(`${name} Solar Inc.`);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByText('Your company is created. You are the owner.')).toBeVisible();
}

test('a company workspace needs sign-in', async ({ page }) => {
  await page.goto('/w/some-company/settings');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fw%2Fsome-company/);
});

test('owner registers a company, fills details and adds an engineer', async ({ page }) => {
  const slug = unique('sunrise');
  await signIn(page, `${slug}@owner.test`, '/w/new');
  await page.getByLabel('Registered business name').fill('Sunrise Solar Inc.');
  await page.getByLabel('Web address').fill('demo');
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByText('That web address is reserved. Try another.')).toBeVisible();
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/settings\\?welcome=1`));
  await expect(page.getByTestId('level')).toHaveText('Not verified yet');

  await page.getByLabel('DTI or SEC registration number').fill('x');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Use the number on your DTI or SEC certificate.')).toBeVisible();
  await page.getByLabel('DTI or SEC registration number').fill('cs2019-12345');
  await page.getByLabel('Cities and municipalities you serve').fill('Bacoor, Imus, bacoor');
  await page.getByLabel('Default margin on quotes (%)').fill('22.5');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Company details saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('DTI or SEC registration number')).toHaveValue('CS2019-12345');
  await expect(page.getByLabel('Cities and municipalities you serve')).toHaveValue('Bacoor, Imus');

  await page.getByLabel('Name on the licence').fill('Engr. Maria Cruz');
  await page.getByLabel('Licence number').fill('0045678');
  await page.getByRole('button', { name: 'Add licensed person' }).click();
  await expect(page.getByText('Engr. Maria Cruz added.')).toBeVisible();
  await expect(page.getByText('PRC REE · No. 0045678')).toBeVisible();
});

test('owner invites a teammate who joins with the right role and sees view-only settings', async ({
  browser,
}) => {
  const owner = await (await browser.newContext()).newPage();
  const name = unique('team');
  await signIn(owner, `${name}@owner.test`, '/w/new');
  await createCompany(owner, name);
  const slug = new URL(owner.url()).pathname.split('/')[2]!;

  await owner.goto(`/w/${slug}/team`);
  const member = `${name}@member.test`;
  await owner.getByLabel('Their email').fill(member);
  await owner.getByLabel('Role').selectOption('engineer');
  await owner.getByRole('button', { name: 'Create invite link' }).click();
  const link = await owner.getByLabel('Invite link').inputValue();
  expect(link).toMatch(/\/invite\/[0-9a-f]{48}$/);
  await expect(owner.getByText(new RegExp(`${member} · Engineer`))).toBeVisible();

  // Someone else cannot use it.
  const stranger = await (await browser.newContext()).newPage();
  await signIn(stranger, `${name}@stranger.test`);
  await stranger.goto(new URL(link).pathname);
  await stranger.getByRole('button', { name: 'Accept invite' }).click();
  await expect(
    stranger.getByText('This invite was sent to a different email address.'),
  ).toBeVisible();
  await stranger.goto(`/w/${slug}/settings`);
  await expect(stranger.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  // The invited person signs in from the link and joins.
  const joiner = await (await browser.newContext()).newPage();
  await joiner.goto(new URL(link).pathname);
  await joiner.getByRole('link', { name: 'Sign in to accept' }).click();
  await joiner.getByLabel('Email').fill(member);
  await joiner.getByRole('button', { name: 'Send code' }).click();
  await joiner.getByLabel('Code from the email').fill('123456');
  await joiner.getByRole('button', { name: 'Sign in' }).click();
  await joiner.getByLabel(/I agree/).check();
  await joiner.getByRole('button', { name: 'Continue' }).click();
  await joiner.getByRole('button', { name: 'Accept invite' }).click();
  await expect(joiner).toHaveURL(new RegExp(`/w/${slug}/settings`));
  await expect(joiner.getByText('View only')).toBeVisible();
  await expect(joiner.getByRole('button', { name: 'Save details' })).toHaveCount(0);

  // The link works once.
  await joiner.goto(new URL(link).pathname);
  await joiner.getByRole('button', { name: 'Accept invite' }).click();
  await expect(joiner.getByText('That invite has already been used.')).toBeVisible();

  // Owner sees the member and can change the role; the owner row has no controls.
  await owner.reload();
  await expect(owner.getByText(/Joined/)).toBeVisible();
  await owner.getByLabel(`Role for ${member}`).selectOption('admin');
  await owner.getByRole('button', { name: 'Change' }).click();
  await expect(owner.getByLabel(`Role for ${member}`)).toHaveValue('admin');
  await expect(owner.getByRole('button', { name: /Remove .*owner\.test/ })).toHaveCount(0);

  await joiner.goto(`/w/${slug}/settings`);
  await expect(joiner.getByRole('button', { name: 'Save details' })).toBeVisible();
});

test('owner can cancel an invite and it stops working', async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage();
  const name = unique('cancel');
  await signIn(owner, `${name}@owner.test`, '/w/new');
  await createCompany(owner, name);
  const slug = new URL(owner.url()).pathname.split('/')[2]!;
  await owner.goto(`/w/${slug}/team`);
  await owner.getByLabel('Their email').fill(`${name}@later.test`);
  await owner.getByRole('button', { name: 'Create invite link' }).click();
  const link = await owner.getByLabel('Invite link').inputValue();
  await owner.getByRole('button', { name: `Cancel invite for ${name}@later.test` }).click();
  await expect(owner.getByText('Cancelled')).toBeVisible();

  const later = await (await browser.newContext()).newPage();
  await signIn(later, `${name}@later.test`);
  await later.goto(new URL(link).pathname);
  await later.getByRole('button', { name: 'Accept invite' }).click();
  await expect(later.getByText('That invite was cancelled. Ask for a new one.')).toBeVisible();
});

test('Me links to the company workspace', async ({ page }) => {
  const name = unique('me');
  await signIn(page, `${name}@owner.test`, '/w/new');
  await createCompany(page, name);
  await page.goto('/me');
  await expect(
    page.getByRole('link', { name: new RegExp(`Open ${name} Solar Inc. workspace`, 'i') }),
  ).toBeVisible();
});

test('signed-in company pages pass the accessibility check', async ({ page }) => {
  const name = unique('axe');
  await signIn(page, `${name}@owner.test`, '/w/new');
  const check = async () => {
    const r = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([]);
  };
  await check();
  await createCompany(page, name);
  await check();
  const slug = new URL(page.url()).pathname.split('/')[2]!;
  await page.goto(`/w/${slug}/team`);
  await page.getByLabel('Their email').fill(`${name}@x.test`);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  await expect(page.getByLabel('Invite link')).toBeVisible();
  await check();
  await page.goto('/w');
  await check();
});
