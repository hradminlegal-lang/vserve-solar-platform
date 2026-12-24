import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Technician marketplace on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const png = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from('89504e47', 'hex'),
});
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4'),
});
const tomorrowPlus = (d: number) =>
  new Date(Date.now() + 8 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

async function book(page: Page, o: { service?: string; kwp: string; lat: string; lng: string }) {
  await page.goto(`/services/book?service=${o.service ?? 'cleaning'}`);
  await page.getByLabel('System size').fill(o.kwp);
  await page.getByLabel('Street address').fill('12 Mabini St');
  await page.getByLabel('Barangay').fill('Pulo');
  await page.getByLabel('City or town').fill('Cabuyao');
  await page.getByLabel('Latitude').fill(o.lat);
  await page.getByLabel('Longitude').fill(o.lng);
  await page.getByLabel('Visit date').fill(tomorrowPlus(3));
  await page.getByLabel('Mobile number').fill('09171234567');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/me\/bookings\/[0-9a-f-]{36}$/);
}

test('technician applies, customer books and pays, job is done and approved', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const tag = unique('svc');
  const lat = (8 + Math.random() * 9).toFixed(5);
  const lng = (121 + Math.random() * 3).toFixed(5);
  const kwp = (2 + Math.random()).toFixed(2);

  // Technician applies.
  const tech = await (await browser.newContext()).newPage();
  await signIn(tech, `${tag}@tech.test`, '/technicians/apply');
  await tech.getByLabel('Name shown to customers').fill(`Juan ${tag}`);
  await tech.getByRole('button', { name: 'Send for review' }).click();
  await expect(tech.getByText(/Fill in every field/)).toBeVisible();
  await tech.getByLabel('Mobile number').fill('09181112222');
  await tech.getByLabel('Licence or certificate number').fill('T-123');
  await tech.getByLabel('Valid until').fill('2030-12-31');
  await tech.getByLabel('Photo of your licence').setInputFiles(pdf('licence.pdf'));
  await tech.getByLabel('Government ID (individuals)').setInputFiles(pdf('id.pdf'));
  await tech.getByLabel('Base city or town').fill('Cabuyao');
  await tech.getByLabel('Latitude').fill(lat);
  await tech.getByLabel('Longitude').fill(lng);
  await tech.getByRole('button', { name: 'Send for review' }).click();
  await expect(tech.getByText(/Sent for review/)).toBeVisible();
  await tech.goto('/technicians/jobs');
  await expect(tech.getByText('You cannot take jobs yet')).toBeVisible();

  // VServe approves.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${tag}@admin.vserve.test`, '/admin/services');
  const app = admin.getByRole('form', { name: `Review Juan ${tag}` });
  await app.getByRole('button', { name: 'Save decision' }).click();
  await expect(app).toHaveCount(0);

  // Customer books and pays (test stand-in for the PayMongo webhook).
  const cust = await (await browser.newContext()).newPage();
  await signIn(cust, `${tag}@cust.test`, '/services');
  await expect(cust.getByRole('cell', { name: 'Up to 3 kWp' })).toBeVisible();
  await axe(cust);
  await book(cust, { kwp, lat, lng });
  await expect(
    cust.locator('p[role=status]').filter({ hasText: 'Waiting for payment' }),
  ).toBeVisible();
  await axe(cust);
  await cust.getByRole('button', { name: 'Pay online' }).click();
  await expect(cust.getByText(/not switched on in test mode/)).toBeVisible();
  await cust.getByRole('button', { name: 'Pay (test)' }).click();
  await expect(
    cust.locator('p[role=status]').filter({ hasText: 'Paid. Finding a technician' }),
  ).toBeVisible();
  const bookingUrl = cust.url();

  // Technician accepts and does the work.
  await tech.goto('/technicians/jobs');
  const job = tech.getByRole('listitem').filter({ hasText: `${Number(kwp)} kWp` });
  await expect(job.getByText(/Pulo, Cabuyao/)).toBeVisible();
  await expect(job.getByText('12 Mabini St')).toHaveCount(0);
  await job.getByRole('button', { name: 'Accept job' }).click();
  await tech.waitForURL(/\/technicians\/jobs\/[0-9a-f-]{36}$/);
  await expect(tech.getByText(/12 Mabini St/)).toBeVisible();
  await tech.getByRole('button', { name: 'I’m on my way' }).click();
  await tech.getByRole('button', { name: 'Start work' }).click();
  await expect(tech.getByText('Take at least 2 photos before you start.')).toBeVisible();
  await tech.getByLabel(/Photos before you start/).setInputFiles([png('a.png'), png('b.png')]);
  await tech.getByRole('button', { name: 'Add photos' }).click();
  await expect(tech.getByText('2 photos added.')).toBeVisible();
  await tech.getByRole('button', { name: 'Start work' }).click();
  await expect(
    tech.locator('p[role=status]').filter({ hasText: 'Work in progress' }),
  ).toBeVisible();
  await tech.getByLabel(/Photos when you finish/).setInputFiles([png('c.png'), png('d.png')]);
  await tech.getByRole('button', { name: 'Add photos' }).click();
  await expect(tech.getByText('2 photos added.')).toBeVisible();
  await tech.getByRole('button', { name: 'Ask the customer to approve' }).click();
  await expect(tech.getByText('Tick every checklist item first.')).toBeVisible();
  for (const l of [
    /All panels rinsed/,
    /checked for cracks/,
    /Inverter shows normal/,
    /Work area left clean/,
  ]) {
    await tech.getByLabel(l).check();
  }
  await tech.getByRole('button', { name: 'Save checklist' }).click();
  await expect(tech.getByText('Checklist complete.')).toBeVisible();
  await tech.getByRole('button', { name: 'Ask the customer to approve' }).click();
  await expect(tech.getByText('Waiting for the customer to approve.')).toBeVisible();
  await axe(tech);

  // Customer approves; the technician's payout is queued for VServe.
  await cust.goto(bookingUrl);
  await expect(cust.getByText(`Juan ${tag}`, { exact: true })).toBeVisible();
  await expect(cust.getByText('Before (2)')).toBeVisible();
  await cust.getByRole('button', { name: 'Approve the work' }).click();
  await expect(cust.locator('p[role=status]').filter({ hasText: 'Completed' })).toBeVisible();
  await admin.goto('/admin/services');
  await expect(admin.getByText(`Juan ${tag}`)).toBeVisible();

  // The customer reviews the job. A phone number in the text waits for VServe.
  const review = cust.getByRole('form', { name: `Review Juan ${tag}` });
  await review.getByLabel('Your review').fill('Very clean work and on time. Text 0917 555 1234');
  await review.getByRole('button', { name: 'Post review' }).click();
  await expect(review.getByText('Choose 1 to 5 stars.')).toBeVisible();
  await axe(cust);
  await review.getByLabel('Stars').selectOption('4');
  await review.getByLabel('Your review').fill('Very clean work and on time. Text 0917 555 1234');
  await review.getByRole('button', { name: 'Post review' }).click();
  await expect(cust.getByText('Being checked by VServe')).toBeVisible();
  await tech.goto('/technicians/reviews');
  await expect(tech.getByRole('form', { name: 'Reply' })).toHaveCount(0);
  await admin.goto('/admin/services');
  const check = admin.getByRole('form', { name: `Check review for Juan ${tag}` });
  await check.getByLabel('Decision').selectOption('hide');
  await check.getByRole('button', { name: 'Save' }).click();
  await expect(check.getByText('Give a reason.')).toBeVisible();
  await check.getByLabel('Decision').selectOption('publish');
  await check.getByRole('button', { name: 'Save' }).click();
  await expect(check).toHaveCount(0);

  // The technician replies once; everyone sees both on the profile.
  await tech.goto('/technicians/reviews');
  await axe(tech);
  await tech.getByLabel('Public reply (once)').fill('Thank you, see you next year.');
  await tech.getByRole('button', { name: 'Post reply' }).click();
  await expect(tech.getByText('Your reply: Thank you, see you next year.')).toBeVisible();
  await tech.goto('/technicians/apply');
  const profile = tech.getByRole('form', { name: 'Public profile' });
  await profile.getByLabel(/Show my profile/).check();
  await profile.getByLabel('Panel cleaning').check();
  await profile.getByRole('button', { name: 'Save profile' }).click();
  await expect(profile.getByText('Saved. People can find and pick you.')).toBeVisible();
  await cust.goto('/technicians');
  const card = cust.getByRole('listitem').filter({ hasText: `Juan ${tag}` });
  await expect(card.getByText('★ 4.0 out of 5 from 1 review')).toBeVisible();
  await cust.goto(
    (await cust.getByRole('link', { name: `See profile of Juan ${tag}` }).getAttribute('href'))!,
  );
  await expect(cust.getByText('Very clean work and on time.')).toBeVisible();
  await expect(cust.getByText(/Thank you, see you next year/)).toBeVisible();
  await axe(cust);
});

test('price request: VServe prices it, customer cancels before paying', async ({ page }) => {
  test.setTimeout(120_000);
  const tag = unique('quote');
  const kwp = (7 + Math.random()).toFixed(2);
  await signIn(page, `${tag}@admin.vserve.test`, '/services');
  await book(page, { service: 'inspection', kwp, lat: '14.27', lng: '121.12' });
  await expect(
    page.locator('p[role=status]').filter({ hasText: 'Waiting for VServe to price your request' }),
  ).toBeVisible();
  const url = page.url();
  await page.goto('/admin/services');
  const form = page.getByRole('form', {
    name: `Set price: General inspection, ${Number(kwp)} kWp, Cabuyao`,
  });
  await expect(form.getByText(/technician gets 95%/)).toBeVisible();
  await form.getByLabel('Customer pays').fill('2500');
  await form.getByRole('button', { name: 'Send price' }).click();
  await expect(form).toHaveCount(0);
  await page.goto(url);
  await expect(
    page.locator('p[role=status]').filter({ hasText: 'Waiting for payment' }),
  ).toBeVisible();
  await expect(page.getByText('₱2,500').first()).toBeVisible();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.locator('p[role=status]').filter({ hasText: 'Cancelled' })).toBeVisible();
});
