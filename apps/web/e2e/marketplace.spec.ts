import { expect, type Page, test } from '@playwright/test';
import { axe, customer, day, installer, signIn, technician, unique } from './helpers/people';

/** The marketplace: posts, answers, picking, open customers and company profiles (AUTH_DRIVER=fake). */

async function place(p: Page, city: string) {
  await p.getByLabel('System size').fill('5');
  await p.getByLabel('City or town').fill(city);
  await p.getByLabel('Street address').fill('12 Mabini St');
  await p.getByLabel('Barangay').fill('Pulo');
  await p.getByLabel('Latitude').fill('14.271');
  await p.getByLabel('Longitude').fill('121.125');
  await p.getByLabel('Mobile number').fill('09171234567');
}

test('homeowner asks for prices, two technicians answer, one is picked and paid', async ({
  browser,
  page: visitor,
}) => {
  test.setTimeout(240_000);
  const t = unique('fix');
  const city = `Bayan ${t}`;
  const admin = await signIn(browser, `${t}@admin.vserve.test`, '/admin/services');
  const tony = await technician(browser, admin, `Tony ${t}`, `tony-${t}@tech.test`);
  const liza = await technician(browser, admin, `Liza ${t}`, `liza-${t}@tech.test`);

  // Rosa posts. Other work than cleaning starts here, also from the services page.
  const rosa = await signIn(browser, `${t}@home.test`, '/services/book?service=diagnostics');
  await rosa.waitForURL(/\/market\/post\?service=diagnostics/);
  await expect(rosa.getByLabel('Kind of work')).toHaveValue('diagnostics');
  await axe(rosa);
  await rosa.getByLabel('Kind of work').selectOption('repair');
  await rosa.getByLabel('What is wrong?').fill('Red light. Call me on 0917 123 4567');
  await rosa.getByLabel('Best day for a visit').fill(day(4));
  await place(rosa, city);
  await rosa.getByRole('button', { name: 'Ask technicians' }).click();
  await expect(rosa.getByText(/Leave phone numbers, emails and links out/)).toBeVisible();
  // Nothing typed is lost.
  await expect(rosa.getByLabel('Kind of work')).toHaveValue('repair');
  await expect(rosa.getByLabel('Street address')).toHaveValue('12 Mabini St');
  await rosa.getByLabel('What is wrong?').fill('The inverter shows a red light since yesterday');
  await rosa.getByLabel('Show it in the marketplace').check();
  await rosa.getByRole('button', { name: 'Ask technicians' }).click();
  await rosa.waitForURL(/\/market\/[0-9a-f-]{36}$/);
  const url = rosa.url();
  await expect(rosa.getByRole('heading', { name: 'Nobody answered yet' })).toBeVisible();

  // A visitor finds it, but not her words, barangay, address or phone.
  await visitor.goto(`/market?show=repairs&city=${encodeURIComponent(city)}`);
  await expect(visitor.getByRole('heading', { name: `Repair in ${city}` })).toBeVisible();
  await axe(visitor);
  await visitor.goto(url);
  await expect(visitor.getByRole('link', { name: 'Sign in to answer' })).toBeVisible();
  const html = await visitor.content();
  for (const secret of ['red light', 'Pulo', 'Mabini', '9171234567'])
    expect(html).not.toContain(secret);

  // Technicians see what is wrong, never the address, and send a price.
  await tony.goto(url);
  await expect(tony.getByText('The inverter shows a red light since yesterday')).toBeVisible();
  expect(await tony.content()).not.toContain('Mabini');
  await tony.getByLabel('Your price (₱)').fill('2,000');
  await tony.getByLabel('Message (optional)').fill('I can come Monday morning');
  await tony.getByRole('button', { name: 'Send my price' }).click();
  await expect(tony.getByRole('heading', { name: 'Your answer is sent' })).toBeVisible();
  await tony.getByLabel('Your price (₱)').fill('1800');
  await tony.getByRole('button', { name: 'Change my answer' }).click();
  await expect(tony.getByText('Sent. We tell you when they pick someone.')).toBeVisible();
  await axe(tony);
  await liza.goto(url);
  await liza.getByLabel('Your price (₱)').fill('2200');
  await liza.getByRole('button', { name: 'Send my price' }).click();
  await expect(liza.getByRole('heading', { name: 'Your answer is sent' })).toBeVisible();

  // Rosa compares and picks. Then she pays, and only then Tony has the address.
  await rosa.goto('/me/bookings');
  await rosa.getByRole('link', { name: /Repair/ }).click();
  await expect(rosa.getByRole('heading', { name: '2 technicians answered' })).toBeVisible();
  await expect(rosa.getByText('₱1,800')).toBeVisible();
  await axe(rosa);
  await rosa.getByRole('button', { name: `Pick Tony ${t}` }).click();
  await rosa.waitForURL(/\/me\/bookings\/[0-9a-f-]{36}$/);
  await tony.goto('/technicians/jobs');
  await expect(tony.getByText(city)).toBeVisible();
  expect(await tony.content()).not.toContain('12 Mabini St');
  await liza.goto('/technicians/jobs');
  await expect(liza.getByText(/They picked someone else/)).toBeVisible();
  await rosa.getByRole('button', { name: 'Pay (test)' }).click();
  await expect(
    rosa.locator('p[role=status]').filter({ hasText: 'Technician assigned' }),
  ).toBeVisible();
  await tony.goto('/technicians/jobs');
  await tony.getByRole('link', { name: /Repair/ }).click();
  await expect(tony.getByText(/12 Mabini St/)).toBeVisible();
  await visitor.goto(`/market?show=repairs&city=${encodeURIComponent(city)}`);
  await expect(visitor.getByText('No open repairs now')).toBeVisible();
});

test('a company posts a job, picks a technician, and staff take a post down', async ({
  browser,
  page: visitor,
}) => {
  test.setTimeout(240_000);
  const t = unique('crew');
  const city = `Bayan ${t}`;
  const admin = await signIn(browser, `${t}@admin.vserve.test`, '/admin/services');
  const tony = await technician(browser, admin, `Tony ${t}`, `tony-${t}@tech.test`);
  const co = await installer(browser, admin, t, `Araw ${t} Solar`, city);
  await co.goto(`/w/${t}/hire`);
  await co.getByRole('link', { name: 'Post a job' }).click();
  await co.getByLabel('The work, and what to bring').fill('10 kWp, metal roof. Bring a harness.');
  await co.getByLabel('People').fill('2');
  await co.getByLabel('Days').fill('3');
  await co.getByLabel(/Pay for each person/).fill('1200');
  await co.getByLabel('Start date').fill(day(5));
  await place(co, city);
  await axe(co);
  await co.getByRole('button', { name: 'Show it to technicians' }).click();
  await co.waitForURL(/\/market\/[0-9a-f-]{36}$/);
  const url = co.url();

  await visitor.goto(`/market?show=jobs&city=${encodeURIComponent(city)}`);
  await expect(
    visitor.getByRole('heading', { name: `Installation crew, 2 people in ${city}` }),
  ).toBeVisible();
  await expect(visitor.getByText('₱1,140')).toBeVisible();
  await tony.goto(url);
  await expect(tony.getByText('₱3,420')).toBeVisible();
  await axe(tony);
  await tony.getByRole('button', { name: 'I can do it' }).click();
  await expect(tony.getByRole('heading', { name: 'Your answer is sent' })).toBeVisible();
  await tony.getByRole('button', { name: 'Take my answer back' }).click();
  await expect(tony.getByRole('heading', { name: 'Can you do it?' })).toBeVisible();
  await tony.getByRole('button', { name: 'I can do it' }).click();
  await expect(tony.getByRole('heading', { name: 'Your answer is sent' })).toBeVisible();

  await co.reload();
  await co.getByRole('button', { name: `Pick Tony ${t}` }).click();
  await co.waitForURL(/\/me\/bookings\/[0-9a-f-]{36}$/);
  await expect(co.getByText('₱3,600').first()).toBeVisible();
  await co.goto(`/w/${t}/hire`);
  await expect(co.getByText('1 of 2 found · 1 answer')).toBeVisible();

  // Staff take it down with a reason the company reads.
  await admin.goto('/admin/market');
  const card = admin
    .locator('div')
    .filter({ hasText: `Araw ${t} Solar` })
    .last();
  await expect(card).toBeVisible();
  await admin.getByRole('button', { name: `Take down Installation crew in ${city}` }).click();
  const form = admin.getByRole('form', { name: `Take down Installation crew in ${city}` });
  await form.getByLabel('Reason (they read this)').fill('This is a full-time job');
  await form.getByRole('button', { name: 'Take it down' }).click();
  await expect(form).toHaveCount(0);
  await co.goto(url);
  await expect(co.getByText('This is a full-time job')).toBeVisible();
  await visitor.goto(url);
  await expect(visitor.getByRole('heading', { name: /not found/i })).toBeVisible();
});

test('a customer asks one company, then shows the request, and another company takes a place', async ({
  browser,
  page: visitor,
}) => {
  test.setTimeout(240_000);
  const t = unique('ask');
  const city = `Bayan ${t}`;
  const admin = await signIn(browser, `${t}@admin.vserve.test`, '/admin/verifications');
  const a = await installer(browser, admin, `${t}-a`, `Araw ${t} Solar`, city);
  const b = await installer(browser, admin, `${t}-b`, `Bituin ${t} Solar`, city);

  // Araw fills in its public profile.
  await a.goto(`/w/${t}-a/settings/profile`);
  await a.getByLabel('About your company').fill('Metal roofs are our work. Call 0917 123 4567');
  await a.getByLabel('Homes').check();
  await a.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(a.getByText(/Leave phone numbers, emails and links out/)).toBeVisible();
  await a.getByLabel('About your company').fill('Metal roofs are our work since 2015.');
  await a.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(a.getByText('Saved. Everyone can see it now.')).toBeVisible();
  await a.getByLabel('Photo', { exact: true }).setInputFiles({
    name: 'roof.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await a.getByLabel('What it shows').fill('Home, 5 kWp');
  await a.getByRole('button', { name: 'Add photo' }).click();
  await expect(a.getByText('Photo added.')).toBeVisible();
  await axe(a);

  // The customer finds Araw and asks only them.
  const rosa = await customer(browser, `${t}@home.test`, 'Rosa Dimaculangan', city);
  await rosa.goto(`/market?city=${encodeURIComponent(city)}&show=installers&serves=home`);
  await expect(rosa.getByRole('heading', { name: `Bituin ${t} Solar` })).toHaveCount(0);
  await rosa.getByRole('link', { name: `See profile of Araw ${t} Solar` }).click();
  await expect(rosa.getByText('Metal roofs are our work since 2015.')).toBeVisible();
  await expect(rosa.getByRole('img', { name: 'Home, 5 kWp' })).toBeVisible();
  await axe(rosa);
  await rosa.getByRole('link', { name: 'Ask for an offer' }).click();
  await rosa.getByRole('button', { name: `Ask Araw ${t} Solar` }).click();
  await rosa.waitForURL(/\/me\/requests\/[0-9a-f-]{36}$/);
  await expect(rosa.getByText(`Araw ${t} Solar: Deciding`)).toBeVisible();
  await expect(rosa.getByText('2 of 3 places for companies are free')).toBeVisible();
  await a.goto(`/w/${t}-a/requests`);
  await expect(a.getByText('This customer chose your company.')).toBeVisible();
  await b.goto(`/w/${t}-b/requests`);
  await expect(b.getByText('No new requests')).toBeVisible();

  // She shows it. Everyone sees city, use and budget; Bituin takes a place for 1 credit.
  await rosa.getByRole('button', { name: 'Show it in the marketplace' }).click();
  await expect(rosa.getByText('Your request is in the marketplace.').first()).toBeVisible();
  await axe(rosa);
  await visitor.goto(`/market?show=customers&city=${encodeURIComponent(city)}`);
  await expect(
    visitor.getByRole('heading', { name: `Solar in ${city}, 520 kWh a month` }),
  ).toBeVisible();
  await axe(visitor);
  const html = await visitor.content();
  for (const secret of ['Dimaculangan', 'Pulo', 'Kalye Mabini', '5550199'])
    expect(html).not.toContain(secret);
  await b.goto(`/market?show=customers&city=${encodeURIComponent(city)}`);
  await b.getByRole('link', { name: `Home in ${city}, 520 kWh a month: open` }).click();
  await expect(b.getByText(/You have 5 credits/)).toBeVisible();
  expect(await b.content()).not.toContain('Dimaculangan');
  await axe(b);
  await b.getByRole('button', { name: 'Take this customer (1 credit)' }).click();
  await b.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  await expect(b.getByRole('heading', { name: 'Rosa Dimaculangan' })).toBeVisible();
  await b.goto(`/w/${t}-b/requests`);
  await expect(b.getByText('4 credits')).toBeVisible();
  await rosa.reload();
  await expect(rosa.getByText('1 of 3 places for companies is free')).toBeVisible();
  await rosa.getByRole('button', { name: 'Take it out of the marketplace' }).click();
  await expect(rosa.getByText(/Your request is private/)).toBeVisible();
});

test('the menu opens the marketplace, and each list has its own way of working', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Market/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Marketplace' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask for offers' })).toHaveAttribute(
    'href',
    '/me/requests',
  );
  await axe(page);
  await page.getByRole('link', { name: 'I offer solar work' }).click();
  await expect(page.getByRole('heading', { name: 'How you get the job' })).toBeVisible();
  for (const [tab, how] of [
    ['Customers', 'How you win a customer'],
    ['Repairs', 'How a repair works'],
  ] as const) {
    await page.getByRole('navigation', { name: 'Lists' }).getByRole('link', { name: tab }).click();
    await expect(page.getByRole('heading', { name: how })).toBeVisible();
  }
  await page.goto('/companies');
  await expect(page).toHaveURL(/\/market\?show=installers/);
});
