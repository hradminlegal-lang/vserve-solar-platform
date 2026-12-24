import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, type Page, test } from '@playwright/test';

/** Prompt 15: proposal requests, masked lead cards, credits (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4'),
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

/** An installer serving `city`, brought to Basic level by VServe staff (`admin`). */
async function basicInstaller(
  browser: Browser,
  admin: Page,
  slug: string,
  name: string,
  city: string,
) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, `${slug}@owner.test`, '/w/new');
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

test('customer asks for proposals; companies see a masked card, one accepts (1 credit), one declines', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const t = unique('rq');
  const city = `Sanlungsod ${t}`;
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${t}@admin.vserve.test`, '/admin/verifications');
  const a = await basicInstaller(browser, admin, `${t}-a`, `Araw ${t} Solar Inc.`, city);
  const b = await basicInstaller(browser, admin, `${t}-b`, `Bituin ${t} Solar Inc.`, city);

  // Customer: name and mobile, then the solar profile.
  const c = await (await browser.newContext()).newPage();
  await signIn(c, `${t}@customer.test`, '/me');
  await c.getByLabel('Name').fill('Rosa Dimaculangan');
  await c.getByLabel('Mobile number').fill('09175550199');
  await c.getByRole('button', { name: 'Save details' }).click();
  await expect(c.getByText('Profile saved.')).toBeVisible();
  await c.goto('/me/requests');
  await c.getByRole('link', { name: 'Start your profile' }).click();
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
  await expect(c.getByText('Still needed before you can ask for proposals')).toBeVisible();
  await expect(c.getByText('the roof check.', { exact: true })).toBeVisible();
  await axe(c);
  await c.getByRole('button', { name: 'Add a test roof check' }).click();
  await expect(c.getByText('Your profile is complete.')).toBeVisible();

  await c.goto('/me/requests');
  await c.getByLabel(/Anything companies should know/).fill('Please call after 5 pm');
  await c.getByRole('button', { name: 'Ask for proposals' }).click();
  await c.waitForURL(/\/me\/requests\/[0-9a-f-]{36}$/);
  const requestUrl = c.url();
  await expect(c.getByRole('heading', { name: 'Waiting for proposals' })).toBeVisible();
  await expect(c.getByText(/A checked company: Deciding/)).toHaveCount(2);
  await axe(c);

  // Company A: the card shows area, use and roof, but no name, phone or street.
  await a.goto(`/w/${t}-a/requests`);
  await expect(a.getByText('5 credits')).toBeVisible();
  await expect(a.getByText(`Pulo, ${city}`)).toBeVisible();
  await expect(a.getByText('520 kWh/month')).toBeVisible();
  const html = await a.content();
  for (const secret of [
    'Dimaculangan',
    'Rosa',
    '0917',
    '5550199',
    'Kalye Mabini',
    `${t}@customer.test`,
  ])
    expect(html).not.toContain(secret);
  await axe(a);
  await a.getByRole('button', { name: 'Accept (1 credit)' }).click();
  await a.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  await expect(a.getByRole('heading', { name: 'Rosa Dimaculangan' })).toBeVisible();
  await expect(a.getByText(/0917 555 0199|\+639175550199/).first()).toBeVisible();
  await a.goto(`/w/${t}-a/requests`);
  await expect(a.getByText('4 credits')).toBeVisible();
  await expect(a.getByText(/Accepted/)).toBeVisible();

  // Company B declines; no one else serves the city, so the slot stays empty.
  await b.goto(`/w/${t}-b/requests`);
  await b.getByRole('button', { name: 'Decline' }).click();
  await expect(b.getByText(/Declined/)).toBeVisible();
  await expect(b.content()).resolves.not.toContain('Dimaculangan');

  // The customer sees who is preparing a proposal.
  await c.goto(requestUrl);
  await expect(c.getByText(`Araw ${t} Solar Inc.`)).toBeVisible();
  await expect(c.getByText(/Preparing a proposal/)).toBeVisible();
  await expect(c.getByText(/Could not take your request/)).toBeVisible();
});
