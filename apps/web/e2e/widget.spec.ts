import { expect, type Page, test } from '@playwright/test';

/** Website widget on the in-memory services (AUTH_DRIVER=fake). Company sites are faked with page.route. */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const platform = `http://localhost:${process.env.PORT ?? 3100}`;

// The fake company sites are not on this machine's network, so Chrome's local network checks would
// stop them loading the platform on localhost. Real company sites load the public platform URL.
test.use({
  launchOptions: {
    args: [
      '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights',
    ],
  },
});

async function ownerWithCompany(page: Page): Promise<string> {
  const slug = unique('wg');
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Widget ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  return slug;
}

/** Serves a fake company website at `origin` that embeds the widget (*.localhost, so Chrome lets it load the local platform). */
async function companySite(page: Page, origin: string, slug: string) {
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><head><title>Company site</title></head><body><h1>Our solar offers</h1>
        <script src="${platform}/widget.js" data-company="${slug}" async></script></body></html>`,
    }),
  );
}

test('the widget works on allowed websites only, and sends leads to the pipeline', async ({
  page,
  browser,
}) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/settings`);
  await expect(page.getByRole('link', { name: 'Website widget' })).toHaveAttribute(
    'href',
    `/w/${slug}/settings/widget`,
  );
  await page.goto(`/w/${slug}/settings/widget`);
  await expect(page.getByLabel('Widget code')).toContainText(`data-company="${slug}"`);
  const form = page.getByRole('form', { name: 'Widget settings' });
  await form.getByLabel('Your websites').fill('not a site!');
  await form.getByLabel('Widget is on').check();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Not a website address: not a site!')).toBeVisible();
  await form.getByLabel('Your websites').fill('http://allowed.localhost/solar');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Saved. The widget is on.')).toBeVisible();

  // A site that is not on the list.
  const ctx = await browser.newContext();
  const evil = await ctx.newPage();
  await companySite(evil, 'http://evil.localhost', slug);
  await evil.goto('http://evil.localhost/');
  await expect(
    evil
      .frameLocator('iframe[title="Solar estimate"]')
      .getByText('This widget is not set up for this website.'),
  ).toBeVisible();
  await expect(
    evil
      .frameLocator('iframe[title="Solar estimate"]')
      .getByRole('form', { name: 'Get a free estimate' }),
  ).toHaveCount(0);

  // Opening the widget directly (no embedding page) does not work either.
  const direct = await ctx.newPage();
  await direct.goto(`${platform}/embed/${slug}`);
  await expect(direct.getByText('This widget is not set up for this website.')).toBeVisible();

  // The allowed site.
  const site = await ctx.newPage();
  await companySite(site, 'http://allowed.localhost', slug);
  await site.goto('http://allowed.localhost/solar');
  const w = site.frameLocator('iframe[title="Solar estimate"]');
  await w.getByLabel('Monthly electric bill (₱)').fill('6000');
  await w.getByRole('button', { name: 'Estimate', exact: true }).click();
  await expect(w.getByText(/kWp \(\d+ panels\)/)).toBeVisible();
  const lead = w.getByRole('form', { name: 'Get a free estimate' });
  await lead.getByLabel('Your name').fill('Lito Garcia');
  await lead.getByLabel('Mobile number').fill('0918 222 3344');
  await lead.getByLabel(/^I agree that/).check();
  await lead.getByRole('button', { name: 'Get my free estimate' }).click();
  await expect(w.getByText(/will contact you about your estimate/)).toBeVisible();
  await ctx.close();

  await page.goto(`/w/${slug}/pipeline`);
  await expect(page.getByRole('link', { name: 'Lito Garcia' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Pipeline' }).getByText('Website widget'),
  ).toBeVisible();
});

test('a form copied off the widget cannot be sent with a forged token', async ({
  page,
  browser,
}) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/settings/widget`);
  const form = page.getByRole('form', { name: 'Widget settings' });
  await form.getByLabel('Your websites').fill('http://allowed.localhost');
  await form.getByLabel('Widget is on').check();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Saved. The widget is on.')).toBeVisible();

  const ctx = await browser.newContext();
  const site = await ctx.newPage();
  await companySite(site, 'http://allowed.localhost', slug);
  await site.goto('http://allowed.localhost/');
  const w = site.frameLocator('iframe[title="Solar estimate"]');
  const lead = w.getByRole('form', { name: 'Get a free estimate' });
  await expect(lead).toBeVisible();
  await lead
    .locator('input[name="token"]')
    .evaluate((el: HTMLInputElement) => (el.value = 'forged.token'));
  await lead.getByLabel('Your name').fill('Spam Bot');
  await lead.getByLabel('Mobile number').fill('0918 222 3344');
  await lead.getByLabel(/^I agree that/).check();
  await lead.getByRole('button', { name: 'Get my free estimate' }).click();
  await expect(w.getByText('This form is not set up for this website.')).toBeVisible();
  await ctx.close();
});
