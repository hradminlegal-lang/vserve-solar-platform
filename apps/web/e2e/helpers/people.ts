import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page } from '@playwright/test';

/** People and companies for tests on the in-memory services (AUTH_DRIVER=fake). */
export const unique = (tag: string) =>
  `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
export const day = (d: number) =>
  new Date(Date.now() + 8 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4'),
});

export async function signIn(browser: Browser, email: string, next: string) {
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
export const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

/** A technician that VServe approved. */
export async function technician(browser: Browser, admin: Page, name: string, email: string) {
  const p = await signIn(browser, email, '/technicians/apply');
  await p.getByLabel('Name shown to customers').fill(name);
  await p.getByLabel('Mobile number').fill('09181112222');
  await p.getByLabel('Licence or certificate number').fill('T-123');
  await p.getByLabel('Valid until').fill('2030-12-31');
  await p.getByLabel('Photo of your licence').setInputFiles(pdf('l.pdf'));
  await p.getByLabel('Government ID (individuals)').setInputFiles(pdf('id.pdf'));
  await p.getByLabel('Base city or town').fill('Cabuyao');
  await p.getByLabel('Latitude').fill('14.27');
  await p.getByLabel('Longitude').fill('121.12');
  await p.getByRole('button', { name: 'Send for review' }).click();
  await expect(p.getByText(/Sent for review/)).toBeVisible();
  await admin.goto('/admin/services');
  const app = admin.getByRole('form', { name: `Review ${name}` });
  await app.getByRole('button', { name: 'Save decision' }).click();
  await expect(app).toHaveCount(0);
  return p;
}

/** An installer serving `city`, at Basic level. */
export async function installer(
  browser: Browser,
  admin: Page,
  slug: string,
  name: string,
  city: string,
) {
  const page = await signIn(browser, `${slug}@owner.test`, '/w/new');
  await page.getByLabel('Registered business name').fill(name);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  await page.getByLabel('Cities and municipalities you serve').fill(city);
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Company details saved.')).toBeVisible();
  for (const [type, file, label] of [
    ['owner_id', 'id.pdf', "Owner's government ID"],
    ['dti_sec', 'dti.pdf', 'DTI or SEC registration'],
  ] as const) {
    await page.getByLabel('Document', { exact: true }).selectOption(type);
    await page.getByLabel('File', { exact: true }).setInputFiles(pdf(file));
    await page.getByRole('button', { name: 'Upload document' }).click();
    await expect(page.getByText(`${label} uploaded.`)).toBeVisible();
  }
  await admin.goto('/admin/verifications');
  await admin.goto((await admin.getByRole('link', { name }).getAttribute('href'))!);
  const approve = admin.getByRole('button', { name: 'Approve' });
  await approve.first().click();
  await expect(approve).toHaveCount(1);
  await approve.first().click();
  await expect(approve).toHaveCount(0);
  await admin.reload();
  await admin.getByLabel('Level').selectOption('basic');
  await admin.getByLabel('Reason (shown to the company)').fill('ID and DTI checked');
  await admin.getByRole('button', { name: 'Save level' }).click();
  await expect(admin.getByText('Level saved. The company has been told.')).toBeVisible();
  return page;
}

/** A customer whose solar profile is complete, ready to ask for offers. */
export async function customer(browser: Browser, email: string, name: string, city: string) {
  const c = await signIn(browser, email, '/me');
  await c.getByLabel('Name').fill(name);
  await c.getByLabel('Mobile number').fill('09175550199');
  await c.getByRole('button', { name: 'Save details' }).click();
  await expect(c.getByText('Profile saved.')).toBeVisible();
  await c.goto('/me/solar-profile');
  await c.getByLabel('Street address').fill('88 Kalye Mabini');
  await c.getByLabel('Barangay').fill('Pulo');
  await c.getByLabel('City or town').fill(city);
  await c.getByLabel('Latitude').fill('14.27');
  await c.getByLabel('Longitude').fill('121.12');
  await c.getByLabel(/^Average monthly use/).fill('520');
  await c.getByLabel(/^Budget/).fill('300000');
  await c.getByRole('button', { name: 'Save profile' }).click();
  await expect(c.getByText('Profile saved.')).toBeVisible();
  await c.reload();
  await c.getByRole('button', { name: 'Add a test roof check' }).click();
  await expect(c.getByText('Your profile is complete.')).toBeVisible();
  return c;
}
