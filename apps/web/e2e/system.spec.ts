import { execFileSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Prompt 19: owner-entered systems, serial checks, export and technicians (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const png = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from('89504e47', 'hex'),
});
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4 ${name}`),
});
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
async function addSystem(page: Page, name: string, kwp: string) {
  await page.goto('/me/system/new', { waitUntil: 'networkidle' });
  await page.getByLabel('Name of the system').fill(name);
  await page.getByLabel(/^Size/).fill(kwp);
  await page.getByLabel('Running since (optional)').fill('2026-06-15');
  await page.getByLabel('Address (optional)').fill('12 Mabini St');
  await page.getByLabel('City or town (optional)').fill('Cabuyao');
  await page.getByLabel(/^Workmanship warranty/).fill('2');
  await page.getByRole('button', { name: 'Add system' }).click();
  await page.waitForURL(/\/me\/system\/[0-9a-f-]{36}$/);
}
async function addPanel(page: Page, serials: string) {
  await page.getByText('Add equipment', { exact: true }).first().click();
  const f = page.getByRole('form', { name: 'Add equipment' });
  await f.getByLabel('Brand and model').fill('Trina 600');
  await f.getByLabel(/^Serial numbers/).fill(serials);
  await f.getByLabel(/^Warranty on paper/).fill('12');
  await f.getByRole('button', { name: 'Add equipment' }).click();
}

test('an outside system: serials, papers, production, export, and a repeated serial', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  const serial = `TR-${Date.now()}-${info.project.name}`;
  await signIn(page, `${unique('ana')}@example.com`, '/me/system');
  await expect(page.getByText('No system yet')).toBeVisible();
  await addSystem(page, 'Home', '5.4');
  await page.reload({ waitUntil: 'networkidle' });
  await addPanel(page, 'ABC');
  await expect(page.getByText(/^Check the serial numbers\./)).toBeVisible();
  await addPanel2(page, `${serial}\n${serial}B`);
  await expect(page.getByText('Equipment added.')).toBeVisible();
  await expect(page.getByText(serial, { exact: true })).toBeVisible();
  await expect(page.getByText('Until Jun 15, 2038', { exact: true })).toBeVisible();
  await expect(page.getByText('Until Jun 15, 2028', { exact: true })).toBeVisible();

  await page.getByText('Add a document', { exact: true }).first().click();
  const d = page.getByRole('form', { name: 'Add a document' });
  await d.getByLabel('What is it?').selectOption('receipt');
  await d.getByLabel('PDF or photo').setInputFiles(pdf('official receipt.pdf'));
  await d.getByRole('button', { name: 'Add document' }).click();
  await expect(page.getByText('Receipt: official receipt.pdf')).toBeVisible();

  await page.getByText('Add a month', { exact: true }).first().click();
  const m = page.getByRole('form', { name: 'Add a month' });
  await m.getByLabel('Month').fill('2026-07');
  await m.getByLabel(/^Energy made/).fill('99999');
  await m.getByRole('button', { name: 'Save month' }).click();
  await expect(page.getByText(/more than this system can make/)).toBeVisible();
  await m.getByLabel(/^Energy made/).fill('612');
  await m.getByRole('button', { name: 'Save month' }).click();
  await expect(page.getByRole('cell', { name: '612 kWh' })).toBeVisible();
  await axe(page);

  // Everything is in the ZIP.
  const url = page.url();
  const zip = await page.request.get(`${url}/export`);
  expect(zip.headers()['content-type']).toBe('application/zip');
  const listing = execFileSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys,io,zipfile;z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()));[print(n, z.read(n).decode("utf-8","replace")) for n in z.namelist()]',
    ],
    { input: await zip.body() },
  ).toString();
  expect(listing).toContain(
    'documents/001-receipt-official-receipt.pdf %PDF-1.4 official receipt.pdf',
  );
  expect(listing).toContain(`${serial}B`);
  await page.goto(`${url}/print`);
  await expect(page.getByRole('heading', { name: 'System record: Home' })).toBeVisible();
  await axe(page);

  // Someone else types the same serial: staff see it, the owner does not until staff confirm.
  const ben = await (await browser.newContext()).newPage();
  await signIn(ben, `${unique('ben')}@example.com`, '/me/system');
  expect((await ben.goto(url))!.status()).toBe(404);
  expect((await ben.request.get(`${url}/export`)).status()).toBe(404);
  await addSystem(ben, 'Ben roof', '3');
  const benUrl = ben.url();
  await ben.reload({ waitUntil: 'networkidle' });
  await addPanel(ben, serial.toLowerCase());
  await expect(ben.getByText('Equipment added.')).toBeVisible();
  await expect(ben.getByText(/^Check this serial number/)).toHaveCount(0);
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${unique('staff')}@admin.vserve.test`, '/admin/serials');
  await axe(admin);
  const f = admin.getByRole('form', { name: `Confirm ${serial.toLowerCase()}`, exact: true });
  await f.getByLabel(/^What the homeowner/).fill('Ask your seller for proof of purchase.');
  await f.getByRole('button').click();
  await expect(f).toHaveCount(0);
  await ben.goto(benUrl);
  await expect(
    ben.getByText('Check this serial number: Ask your seller for proof of purchase.'),
  ).toBeVisible();
});
/** The form is already open. */
async function addPanel2(page: Page, serials: string) {
  const f = page.getByRole('form', { name: 'Add equipment' });
  await f.getByLabel(/^Serial numbers/).fill(serials);
  await f.getByRole('button', { name: 'Add equipment' }).click();
}

test('a request goes to a verified technician, who sees the record only while allowed', async ({
  browser,
}, info) => {
  test.skip(info.project.name === 'mobile', 'Same flow; phone screens are covered above.');
  test.setTimeout(180_000);
  const tag = unique('tk');
  const lat = (8 + Math.random() * 9).toFixed(5);
  const lng = (121 + Math.random() * 3).toFixed(5);
  const tech = await (await browser.newContext()).newPage();
  await signIn(tech, `${tag}@tech.test`, '/technicians/apply');
  await tech.getByLabel('Name shown to customers').fill(`Juan ${tag}`);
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
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${tag}@admin.vserve.test`, '/admin/services');
  const app = admin.getByRole('form', { name: `Review Juan ${tag}` });
  await app.getByRole('button', { name: 'Save decision' }).click();
  await expect(app).toHaveCount(0);

  const cust = await (await browser.newContext()).newPage();
  await signIn(cust, `${tag}@cust.test`, '/me/system');
  await addSystem(cust, 'Home', '2.7');
  const system = new URL(cust.url()).pathname;
  await cust.goto(`${system}/service`, { waitUntil: 'networkidle' });
  await axe(cust);
  await cust.getByLabel('What do you need?').selectOption('cleaning');
  await cust.getByLabel('Tell us more').fill('Dusty after the road works.');
  await cust.getByRole('button', { name: 'Continue' }).click();
  await cust.waitForURL(/\/service-requests\//);
  const request = new URL(cust.url()).pathname;
  await cust.goto(
    (await cust.getByRole('link', { name: 'Book a verified technician' }).getAttribute('href'))!,
    { waitUntil: 'networkidle' },
  );
  await expect(cust.getByLabel('System size')).toHaveValue('2.7');
  await expect(cust.getByLabel(/^Notes/)).toHaveValue('Cleaning: Dusty after the road works.');
  await cust.getByLabel('Latitude').fill(lat);
  await cust.getByLabel('Longitude').fill(lng);
  await cust
    .getByLabel('Visit date')
    .fill(new Date(Date.now() + 80 * 3_600_000).toISOString().slice(0, 10));
  await cust.getByLabel('Mobile number').fill('09171234567');
  await cust.getByRole('button', { name: 'Continue' }).click();
  await cust.waitForURL(/\/me\/bookings\/[0-9a-f-]{36}$/);
  await cust.getByRole('button', { name: 'Pay (test)' }).click();
  await expect(cust.getByText('Paid. Finding a technician').first()).toBeVisible();

  const shared = system.replace('/me/system/', '/systems/');
  expect((await tech.goto(shared))!.status()).toBe(404);
  await tech.goto('/technicians/jobs');
  await tech
    .getByRole('listitem')
    .filter({ hasText: '2.7 kWp' })
    .getByRole('button', { name: 'Accept job' })
    .click();
  await tech.waitForURL(/\/technicians\/jobs\/[0-9a-f-]{36}$/);
  expect(await tech.getByRole('link', { name: /^Service request:/ }).getAttribute('href')).toBe(
    request,
  );
  expect((await tech.goto(shared))!.status()).toBe(200);
  await cust.goto(system, { waitUntil: 'networkidle' });
  await cust.getByRole('button', { name: 'Remove access of the technician' }).click();
  await expect(cust.getByText('Only you.')).toBeVisible();
  expect((await tech.goto(shared))!.status()).toBe(404);

  await tech.goto(request, { waitUntil: 'networkidle' });
  await tech.getByLabel('Photo', { exact: true }).setInputFiles(png('clean.png'));
  await tech.getByRole('button', { name: 'Add photo' }).click();
  await expect(tech.getByText('Photo: clean.png')).toBeVisible();
  await tech.getByLabel('What you found and did').fill('Washed all panels.');
  await tech.getByLabel('Is it fixed?').selectOption('yes');
  await axe(tech);
  await tech.getByRole('button', { name: 'Save work' }).click();
  await expect(tech.getByText('Done, waiting for the owner to check')).toBeVisible();
  await cust.goto(request, { waitUntil: 'networkidle' });
  await cust.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(cust.getByText('Closed', { exact: true })).toBeVisible();
  await cust.goto(`${request}/packet`);
  await expect(cust.getByRole('heading', { name: 'Warranty claim packet' })).toBeVisible();
  await expect(cust.getByText('clean.png')).toBeVisible();
});
