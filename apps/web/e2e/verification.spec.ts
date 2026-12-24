import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Documents, admin review, level and public page, on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4 test'),
});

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

async function upload(page: Page, label: string, file: ReturnType<typeof pdf>) {
  const list = page.getByLabel('Document', { exact: true });
  const type = (await list.selectOption({ label }))[0]!;
  await page.getByLabel('File', { exact: true }).setInputFiles(file);
  await page.getByRole('button', { name: 'Upload document' }).click();
  await expect(page.getByText(`${label} uploaded.`)).toBeVisible();
  // The list must still show what the form will send next.
  await expect(list).toHaveValue(type);
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

test('company uploads documents, VServe approves, the company becomes public', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const slug = unique('bright');
  const name = `Bright Roof ${slug}`;
  const owner = await (await browser.newContext()).newPage();
  await signIn(owner, `${slug}@owner.test`, '/w/new');
  await owner.getByLabel('Registered business name').fill(name);
  await owner.getByLabel('Web address').fill(slug);
  await owner.getByRole('button', { name: 'Create company' }).click();
  await owner.waitForURL(new RegExp(`/w/${slug}/settings`));

  await owner.getByLabel('Document', { exact: true }).selectOption('owner_id');
  await owner
    .getByLabel('File', { exact: true })
    .setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('zip') });
  await owner.getByRole('button', { name: 'Upload document' }).click();
  await expect(owner.getByText('Upload a PDF, JPG or PNG.')).toBeVisible();

  await upload(owner, "Owner's government ID", pdf('id.pdf'));
  await upload(owner, 'DTI or SEC registration', pdf('dti.pdf'));
  await expect(owner.getByTestId('doc-status')).toHaveText([
    'Waiting for review',
    'Waiting for review',
  ]);
  await axe(owner);

  // Not public yet.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/companies/${slug}`);
  await expect(visitor.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  // Company members cannot open the admin queue.
  await owner.goto('/admin/verifications');
  await expect(owner.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  // VServe staff review.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${unique('staff')}@admin.vserve.test`, '/admin/verifications');
  await admin.getByRole('link', { name }).click();
  await axe(admin);

  await admin.getByLabel('Level').selectOption('basic');
  await admin.getByLabel('Reason (shown to the company)').fill('ID and DTI checked');
  await admin.getByRole('button', { name: 'Save level' }).click();
  await expect(
    admin.getByText('The approved documents do not support that level yet.'),
  ).toBeVisible();

  const dti = admin.getByRole('listitem').filter({ hasText: 'DTI or SEC registration' });
  await dti.getByRole('button', { name: 'Reject' }).click();
  await expect(dti.getByText('Write a reason (at least 5 characters).')).toBeVisible();
  await dti.getByLabel(/Reason for DTI/).fill('Name on the certificate does not match');
  await dti.getByRole('button', { name: 'Reject' }).click();
  await expect(dti.getByText(/reason: Name on the certificate does not match/)).toBeVisible();

  await owner.goto(`/w/${slug}/settings`);
  await expect(
    owner.getByText('Reason: Name on the certificate does not match', { exact: true }),
  ).toBeVisible();
  await upload(owner, 'DTI or SEC registration', pdf('dti-2.pdf'));

  await admin.reload();
  const approve = admin.getByRole('button', { name: 'Approve' });
  await expect(approve).toHaveCount(2);
  await approve.first().click();
  await expect(approve).toHaveCount(1);
  await approve.first().click();
  await expect(approve).toHaveCount(0);
  await admin.reload();
  await admin.getByLabel('Level').selectOption('basic');
  await admin.getByLabel('Reason (shown to the company)').fill('ID and DTI checked');
  await admin.getByRole('button', { name: 'Save level' }).click();
  await expect(admin.getByText('Level saved. The company has been told.')).toBeVisible();

  await owner.reload();
  await expect(owner.getByTestId('level')).toHaveText('Registered business');
  await expect(owner.getByText(/Your verification level is now basic/)).toBeVisible();

  await visitor.goto(`/companies/${slug}`);
  await expect(visitor.getByRole('heading', { name })).toBeVisible();
  await expect(visitor.getByText('Registered business')).toBeVisible();
  await axe(visitor);
  await visitor.goto('/companies');
  await expect(visitor.getByRole('heading', { name })).toBeVisible();
});

test('the levels page explains each badge', async ({ page }) => {
  await page.goto('/trust/levels');
  for (const h of ['Registered business', 'Verified', 'Pro']) {
    await expect(page.getByRole('heading', { name: h })).toBeVisible();
  }
  await axe(page);
});
