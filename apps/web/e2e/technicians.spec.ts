import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';

/** See and pick a technician: homeowners and solar companies (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const file = (name: string, mimeType: string) => ({ name, mimeType, buffer: Buffer.from('x') });
const day = (d: number) =>
  new Date(Date.now() + 8 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);

async function signIn(browser: Browser, email: string, next: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
  return page;
}
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};
const status = (page: Page, text: string) =>
  expect(page.locator('p[role=status]').filter({ hasText: text }).first()).toBeVisible();

async function technician(
  browser: Browser,
  admin: Page,
  tag: string,
  name: string,
  work: string[],
) {
  const p = await signIn(browser, `${name.toLowerCase()}-${tag}@tech.test`, '/technicians/apply');
  await p.getByLabel('Name shown to customers').fill(`${name} ${tag}`);
  await p.getByLabel('Mobile number').fill('09181112222');
  await p.getByLabel('Licence or certificate number').fill('T-123');
  await p.getByLabel('Valid until').fill('2030-12-31');
  await p.getByLabel('Photo of your licence').setInputFiles(file('l.pdf', 'application/pdf'));
  await p
    .getByLabel('Government ID (individuals)')
    .setInputFiles(file('id.pdf', 'application/pdf'));
  await p.getByLabel('Base city or town').fill(tag);
  await p.getByLabel('Latitude').fill('14.27');
  await p.getByLabel('Longitude').fill('121.12');
  await p.getByRole('button', { name: 'Send for review' }).click();
  await expect(p.getByText(/Sent for review/)).toBeVisible();
  await admin.goto('/admin/services');
  const app = admin.getByRole('form', { name: `Review ${name} ${tag}` });
  await app.getByRole('button', { name: 'Save decision' }).click();
  await expect(app).toHaveCount(0);

  await p.goto('/technicians/jobs');
  await expect(p.getByText('Customers cannot pick you yet')).toBeVisible();
  await p.goto('/technicians/apply');
  const form = p.getByRole('form', { name: 'Public profile' });
  await form.getByLabel(/Show my profile/).check();
  await form.getByRole('button', { name: 'Save profile' }).click();
  await expect(form.getByText('Choose the work you do, so people can find you.')).toBeVisible();
  await form.getByLabel(/Show my profile/).check();
  for (const w of work) await form.getByLabel(w).check();
  await form.getByLabel('Day rate (optional)').fill('1500');
  await form.getByRole('button', { name: 'Save profile' }).click();
  await expect(form.getByText('Saved. People can find and pick you.')).toBeVisible();
  return p;
}

async function fillJob(page: Page) {
  await page.getByLabel('System size').fill('4.5');
  await page.getByLabel('Street address').fill('12 Mabini St');
  await page.getByLabel('Barangay').fill('Pulo');
  await page.getByLabel('City or town').fill('Cabuyao');
  await page.getByLabel('Latitude').fill('14.271');
  await page.getByLabel('Longitude').fill('121.125');
  await page.getByLabel(/Visit date|Start date/).fill(day(4));
  await page.getByLabel('Mobile number').fill('09171234567');
}

test('homeowner picks a technician, is turned down, picks another, pays, and the job is theirs', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const tag = unique('pick');
  const admin = await signIn(browser, `${tag}@admin.vserve.test`, '/admin/services');
  const tony = await technician(browser, admin, tag, 'Tony', ['Inverter diagnostics']);
  const liza = await technician(browser, admin, tag, 'Liza', [
    'Inverter diagnostics',
    'Panel cleaning',
  ]);

  // Anyone can see them, without signing in.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/technicians');
  await visitor.getByLabel('City or town').fill(tag);
  await visitor.getByRole('button', { name: 'Search' }).click();
  await expect(visitor.getByRole('heading', { name: `Tony ${tag}` })).toBeVisible();
  await expect(visitor.getByRole('heading', { name: `Liza ${tag}` })).toBeVisible();
  expect(await visitor.content()).not.toMatch(/918\s?111|T-123/);
  await axe(visitor);
  await visitor.goto(`/technicians?service=cleaning&city=${tag}`);
  await expect(visitor.getByRole('heading', { name: `Liza ${tag}` })).toBeVisible();
  await expect(visitor.getByRole('heading', { name: `Tony ${tag}` })).toHaveCount(0);

  const cust = await signIn(
    browser,
    `${tag}@cust.test`,
    `/technicians?service=diagnostics&city=${tag}`,
  );
  await cust.goto(`/technicians?service=diagnostics&city=${tag}`);
  await cust.goto(
    (await cust.getByRole('link', { name: `See profile of Tony ${tag}` }).getAttribute('href'))!,
  );
  await axe(cust);
  await cust.goto(
    (await cust.getByRole('link', { name: 'Ask for my home' }).getAttribute('href'))!,
  );
  await fillJob(cust);
  await cust.getByLabel('What needs to be done').fill('Red light on the inverter');
  await axe(cust);
  await cust.getByRole('button', { name: `Ask Tony ${tag}` }).click();
  await cust.waitForURL(/\/me\/bookings\/[0-9a-f-]{36}$/);
  await status(cust, 'Waiting for the technician to answer');
  const url = cust.url();

  // Tony sees the job without the address, and says no.
  await tony.goto('/technicians/jobs');
  const card = tony.getByRole('listitem').filter({ hasText: 'Red light on the inverter' });
  await expect(card.getByText(/Pulo, Cabuyao/)).toBeVisible();
  expect(await tony.content()).not.toMatch(/12 Mabini|917\s?123/);
  await axe(tony);
  await card.getByRole('button', { name: 'Yes, I can do it' }).click();
  await expect(card.getByText('Enter your price, at least ₱100.')).toBeVisible();
  await card.getByText('I can’t do this job').click();
  await card.getByLabel('Reason (optional)').fill('Fully booked');
  await card.getByRole('button', { name: 'Say no' }).click();
  await expect(card).toHaveCount(0);

  // The customer picks Liza, nearest first, for the same booking.
  await cust.goto(url);
  await status(cust, 'Pick another technician');
  await expect(cust.getByText(/cannot take it: Fully booked/)).toBeVisible();
  await cust.goto(
    (await cust.getByRole('link', { name: 'See other technicians' }).getAttribute('href'))!,
  );
  await expect(cust.getByText(/about \d+ km away/).first()).toBeVisible();
  await cust.getByRole('button', { name: `Ask Liza ${tag}` }).click();
  await cust.waitForURL(url);
  await status(cust, 'Waiting for the technician to answer');

  await liza.goto('/technicians/jobs');
  const ask = liza.getByRole('listitem').filter({ hasText: 'Red light on the inverter' });
  await ask.getByLabel('Your price for the whole job').fill('3000');
  await expect(ask.getByText(/You get about ₱2,850 after VServe’s 5% fee/)).toBeVisible();
  await ask.getByRole('button', { name: 'Yes, I can do it' }).click();
  await expect(ask.getByText(/Waiting for the customer to pay/)).toBeVisible();

  await cust.goto(url);
  await expect(cust.getByText(`Liza ${tag} said yes`).first()).toBeVisible();
  await expect(cust.getByRole('heading', { name: 'Pay ₱3,000' })).toBeVisible();
  await axe(cust);
  await cust.getByRole('button', { name: 'Pay (test)' }).click();
  await status(cust, 'Technician assigned');
  await liza.goto('/technicians/jobs');
  await liza.goto(
    (await liza
      .getByRole('link', { name: /Inverter diagnostics/ })
      .first()
      .getAttribute('href'))!,
  );
  await expect(liza.getByText(/12 Mabini St/)).toBeVisible();
});

test('a solar company hires a technician for crew work', async ({ browser }) => {
  test.setTimeout(240_000);
  const tag = unique('hire');
  const admin = await signIn(browser, `${tag}@admin.vserve.test`, '/admin/services');
  const crew = await technician(browser, admin, tag, 'Rey', ['Installation crew work']);
  const owner = await signIn(browser, `${tag}@owner.test`, '/w/new');
  await owner.getByLabel('Registered business name').fill(`Araw ${tag}`);
  await owner.getByLabel('Web address').fill(tag);
  await owner.getByRole('button', { name: 'Create company' }).click();
  await owner.waitForURL(new RegExp(`/w/${tag}/settings`));
  await owner.goto(`/w/${tag}/hire`);
  await expect(owner.getByText('No hired jobs yet')).toBeVisible();
  await axe(owner);
  await owner.goto(`/technicians?company=${tag}&service=crew&city=${tag}`);
  await owner.goto(
    (await owner.getByRole('link', { name: `See profile of Rey ${tag}` }).getAttribute('href'))!,
  );
  await expect(owner.getByRole('link', { name: 'Ask for my home' })).toHaveCount(0);
  await owner.goto(
    (await owner.getByRole('link', { name: `Hire for Araw ${tag}` }).getAttribute('href'))!,
  );
  await fillJob(owner);
  await owner.getByLabel('How many days').fill('3');
  await owner.getByLabel('What needs to be done').fill('Mount 20 panels');
  await owner.getByRole('button', { name: `Ask Rey ${tag}` }).click();
  await owner.waitForURL(/\/me\/bookings\//);

  await crew.goto('/technicians/jobs');
  const card = crew.getByRole('listitem').filter({ hasText: 'Mount 20 panels' });
  await expect(card.getByText(`Hired by Araw ${tag}`)).toBeVisible();
  // Three days at the ₱1,500 day rate.
  await expect(card.getByLabel('Your price for the whole job')).toHaveValue('4500');
  await card.getByRole('button', { name: 'Yes, I can do it' }).click();
  await expect(card.getByText(/You get ₱4,275/)).toBeVisible();

  await owner.goto(`/w/${tag}/hire`);
  await expect(owner.getByText(/3 days · ₱4,500/)).toBeVisible();
  // It is the company's job, not a personal booking.
  await owner.goto('/me/bookings');
  await expect(owner.getByText('No bookings yet')).toBeVisible();

  // Homeowners cannot hire crews.
  const home = await signIn(browser, `${tag}@home.test`, `/technicians?city=${tag}`);
  await home.goto(`/technicians?city=${tag}`);
  await home.goto(
    (await home.getByRole('link', { name: `See profile of Rey ${tag}` }).getAttribute('href'))!,
  );
  await expect(home.getByText(/works for solar companies/)).toBeVisible();
});
