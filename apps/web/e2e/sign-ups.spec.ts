import { expect, type Page, test } from '@playwright/test';

/** The three sign-ups, with the in-memory services (AUTH_DRIVER=fake): the code is always 123456. */
const mail = (tag: string) =>
  `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.ph`;

async function account(page: Page, tag: string) {
  await page.getByLabel('Email').fill(mail(tag));
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByText('Tick the box so we can save your details.')).toBeVisible();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code from the email').fill('000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/That code is wrong or has expired/)).toBeVisible();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
}
const next = (page: Page) => page.getByRole('button', { name: 'Next', exact: true }).click();
const paper = { name: 'paper.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') };

test('a customer goes from the home page slider to a saved plan', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('slider', { name: 'My monthly bill' }).fill('10000');
  await page.getByRole('link', { name: 'Make this estimate mine' }).click();
  await expect(page.getByRole('heading', { name: 'Tell us about your place' })).toBeVisible();
  await next(page);
  await expect(page.getByText('Type your city or town.')).toBeVisible();
  await page.getByRole('button', { name: 'Townhouse' }).click();
  await page.getByLabel('City or town').fill('Biñan, Laguna');
  await next(page);
  await page.getByRole('button', { name: /Power during brownouts/ }).click();
  await page.getByRole('button', { name: 'Show my estimate' }).click();
  await expect(page.getByRole('heading', { name: 'Solar could save you about' })).toBeVisible();
  await expect(page.getByText('8 panels, 4.8 kWp')).toBeVisible();
  const saving = (await page
    .getByText(/^₱[\d,]+$/)
    .first()
    .textContent())!;

  // The phone's back button goes back one screen and keeps the answers.
  await page.goBack();
  await expect(page.getByRole('button', { name: /Power during brownouts/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Show my estimate' }).click();
  await page.getByRole('button', { name: 'Save it and get offers' }).click();
  await account(page, 'ana');
  await page.waitForURL(/\/me\?welcome=1$/);
  await expect(page.getByText('Saved. This is your dashboard.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Finish your solar profile' })).toBeVisible();
  await expect(page.getByRole('link', { name: /you could save a month/ })).toContainText(saving);
  await expect(
    page.getByRole('region', { name: 'Best tools for you' }).getByRole('link').first(),
  ).toContainText('Bill to solar size');
  // Everyone can open every tool. Phones show the first eight, then a button.
  const more = page.getByRole('button', { name: /^Show all \d+ tools$/ });
  if (await more.isVisible()) await more.click();
  await expect(
    page.getByRole('region', { name: 'All tools' }).getByRole('link', { name: /Quote maker/ }),
  ).toBeVisible();

  await page.goto('/me/solar-profile');
  await expect(page.getByLabel('City or town')).toHaveValue('Biñan, Laguna');
  await expect(page.getByLabel('Property')).toHaveValue('townhouse');
  await expect(page.getByLabel(/Average monthly use/)).toHaveValue('664');
  await expect(page.getByLabel('What you want most')).toHaveValue('backup');
  await expect(page.getByLabel(/Budget/)).toHaveValue('');
});

test('nobody can jump ahead in a sign-up', async ({ page }) => {
  await page.goto('/start/customer?at=5');
  await expect(page.getByRole('heading', { name: /Welcome! Let’s see/ })).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Take a photo of my bill/ }).click();
  await expect(page.getByRole('dialog', { name: 'Reading bills: coming soon' })).toBeVisible();
});

test('a technician applies with papers and a city', async ({ page }) => {
  await page.goto('/start/technician');
  await expect(page.getByText('What you earn for panel cleaning')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'My company' }).click();
  await expect(page.getByRole('link', { name: 'Register my company' })).toBeVisible();
  await page.getByRole('button', { name: 'Myself' }).click();
  await page.getByLabel('Name customers see').fill('Jun Castro');
  await page.getByLabel('Mobile number').fill('123');
  await next(page);
  await expect(page.getByText('Type a mobile number like 0917 123 4567.')).toBeVisible();
  await page.getByLabel('Mobile number').fill('0917 555 0143');
  await next(page);
  await account(page, 'jun');

  await expect(page.getByRole('heading', { name: 'Show us your licence' })).toBeVisible();
  await page.getByLabel('Licence or certificate number').fill('TEST-001');
  await page.getByLabel('Valid until').fill('2020-01-01');
  await next(page);
  await expect(page.getByText('This licence has expired. Use a valid one.')).toBeVisible();
  await page.getByLabel('Valid until').fill('2031-06-30');
  await next(page);
  await expect(page.getByText('Add a photo of the licence.')).toBeVisible();
  await page.getByLabel(/Photo of the licence/).setInputFiles(paper);
  await expect(page.getByText('Photo of the licence: added')).toBeVisible();
  await next(page);
  await expect(page.getByRole('heading', { name: 'One government ID' })).toBeVisible();
  await page.getByLabel(/Photo of your ID/).setInputFiles(paper);
  await next(page);
  await page.getByLabel('Base city or town').fill('Nowhere');
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText(/We don’t have that town yet/)).toBeVisible();
  await page.getByLabel('Base city or town').fill('sta. rosa');
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByRole('heading', { name: /We’re checking your papers/ })).toBeVisible();

  await page.goto('/technicians/apply');
  await expect(page.getByText('Waiting for VServe to check your papers.')).toBeVisible();
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'We’re checking your papers' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Best tools for you' }).getByRole('link').first(),
  ).toContainText('Find jobs near me');
  // Coming back shows where things stand, not an empty form.
  await page.goto('/start/technician');
  await expect(page.getByRole('heading', { name: /We’re checking your papers/ })).toBeVisible();
});

test('a company gets a workspace, and going back edits it', async ({ page }) => {
  const name = `Araw at Hangin ${Date.now()}`;
  await page.goto('/start/company');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /We build bigger projects/ }).click();
  await page.getByRole('button', { name: 'Manage my projects' }).click();
  await next(page);
  await next(page);
  await expect(page.getByText('Type your registered business name.')).toBeVisible();
  await page.getByLabel('Registered business name').fill(name);
  await page.getByRole('button', { name: 'Cabuyao' }).click();
  await page.getByLabel('Other cities, with commas between').fill('Lipa, Tanauan');
  await next(page);
  await account(page, 'marco');

  await expect(page.getByRole('heading', { name: 'Add papers to get customers' })).toBeVisible();
  await page.getByLabel(/DTI or SEC registration/).setInputFiles(paper);
  await expect(page.getByText('DTI or SEC registration: added')).toBeVisible();
  await page.getByLabel(/Mayor’s or business permit/).setInputFiles(paper);
  await page.getByLabel('Valid until').fill('2031-12-31');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByText('Mayor’s or business permit: added')).toBeVisible();

  await page.getByRole('button', { name: 'Go back one step' }).click();
  await page.getByLabel('DTI or SEC number').fill('DTI-12345');
  await next(page);
  await page.getByRole('button', { name: 'Do it later' }).click();
  await page.getByLabel('Their email').fill('engineer@example.ph');
  await page.getByRole('button', { name: 'Create invite link' }).click();
  await expect(page.getByLabel('Invite link')).toHaveValue(/\/invite\//);
  await page.getByRole('button', { name: 'Open my workspace' }).click();
  await page.waitForURL(/\/w\/araw-at-hangin-\d+/);

  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  // "Manage my projects" was the first wish, so it leads the tools.
  await expect(
    page.getByRole('region', { name: 'Best tools for you' }).getByRole('link').first(),
  ).toContainText('Project tracker');

  const slug = page.url().match(/\/w\/([^/]+)/)![1]!;
  await page.goto(`/w/${slug}/settings`);
  await expect(page.getByLabel('Registered business name')).toHaveValue(name);
  await expect(page.getByLabel(/DTI or SEC/).first()).toHaveValue('DTI-12345');
  await expect(page.getByText('Lipa')).toBeVisible();
  await page.goto('/w');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
});

test('someone with a home and a company can switch dashboards', async ({ page }) => {
  await page.goto('/start/customer?bill=6000');
  await page.getByLabel('City or town').fill('Calamba, Laguna');
  await next(page);
  await page.getByRole('button', { name: 'Show my estimate' }).click();
  await page.getByRole('button', { name: 'Save it and get offers' }).click();
  await account(page, 'both');
  await page.waitForURL(/\/me/);
  await page.getByRole('link', { name: /Run a solar company/ }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await next(page);
  await page.getByLabel('Registered business name').fill(`Dalawa Solar ${Date.now()}`);
  // Already signed in, so there is no email step.
  await next(page);
  await expect(page.getByRole('heading', { name: 'Add papers to get customers' })).toBeVisible();
  await page.goto('/me');
  const tabs = page.getByRole('navigation', { name: 'Dashboards' });
  await expect(tabs.getByRole('link', { name: 'My home' })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'My company' }).click();
  await expect(page.getByRole('link', { name: /^Open Dalawa Solar/ })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'My company' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
