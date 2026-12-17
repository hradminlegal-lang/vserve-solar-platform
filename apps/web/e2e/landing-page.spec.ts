import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Company landing page on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function ownerWithCompany(page: Page): Promise<string> {
  const slug = unique('lp');
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Sunrise ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  return slug;
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

test('build, publish and receive a lead from the landing page', async ({ page, browser }) => {
  const slug = await ownerWithCompany(page);
  // A campaign so the UTM can be matched.
  await page.goto(`/w/${slug}/campaigns`);
  const form = page.getByRole('form', { name: 'New campaign' });
  await form.getByLabel('Campaign name', { exact: true }).fill('December Facebook');
  await form.getByLabel('UTM campaign name (optional)').fill('dec-fb');
  await form.getByRole('button', { name: 'Add campaign' }).click();
  await expect(page.getByRole('heading', { name: 'December Facebook' })).toBeVisible();

  await page.getByRole('link', { name: 'Edit your landing page' }).click();
  // Not published yet: visitors get "not found".
  const visitorCtx = await browser.newContext();
  const visitor = await visitorCtx.newPage();
  const res = await visitor.goto(`/${slug}/get-solar`);
  expect(res?.status()).toBe(404);

  const editor = page.getByRole('form', { name: 'Landing page' });
  await editor.getByLabel('Headline', { exact: true }).fill('Solar for Bacoor homes');
  await editor
    .getByLabel('Story 1: what they said')
    .fill('Our bill went from ₱9,000 to ₱2,500 a month.');
  await editor.getByLabel('Story 1: name').fill('Rosa');
  await editor.getByLabel('Story 1: city').fill('Bacoor');
  await editor.getByLabel('Published (anyone with the link can see it)').check();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved and published.')).toBeVisible();
  await axe(page);

  await visitor.goto(`/${slug}/get-solar?utm_source=facebook&utm_campaign=dec-fb`);
  await expect(
    visitor.getByRole('heading', { level: 1, name: 'Solar for Bacoor homes' }),
  ).toBeVisible();
  await expect(visitor).toHaveTitle(`Solar panels from Sunrise ${slug} Inc.`);
  await expect(visitor.getByText('“Our bill went from ₱9,000 to ₱2,500 a month.”')).toBeVisible();
  await axe(visitor);

  const lead = visitor.getByRole('form', { name: 'Get a free estimate' });
  await lead.getByLabel('Your name').fill('Ana Reyes');
  await lead.getByRole('button', { name: 'Get my free estimate' }).click();
  await expect(lead.getByText('Please agree so the company can contact you.')).toBeVisible();
  await lead.getByLabel('Mobile number').fill('0917 555 1234');
  await lead.getByLabel('Monthly electric bill (optional) (₱)').fill('6000');
  await lead.getByLabel(/^I agree that/).check();
  await lead.getByRole('button', { name: 'Get my free estimate' }).click();
  await expect(visitor.getByText(/will contact you about your estimate/)).toBeVisible();
  await visitorCtx.close();

  await page.goto(`/w/${slug}/pipeline`);
  await expect(page.getByRole('link', { name: 'Ana Reyes' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Pipeline' }).getByText('Landing page'),
  ).toBeVisible();
  await page.goto(`/w/${slug}/reports`);
  await expect(
    page
      .getByRole('region', { name: 'Cost by campaign' })
      .getByRole('row', { name: /^December Facebook/ }),
  ).toContainText('1');
});

test('the bill template gives a quick estimate', async ({ page, browser }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/landing`);
  const editor = page.getByRole('form', { name: 'Landing page' });
  await editor.getByLabel('Published (anyone with the link can see it)').check();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved and published.')).toBeVisible();

  const v = await (await browser.newContext()).newPage();
  await v.goto(`/${slug}/get-solar`);
  await v
    .getByRole('form', { name: 'Quick estimate' })
    .getByLabel('Monthly electric bill (₱)')
    .fill('6000');
  await v.getByRole('button', { name: 'Estimate', exact: true }).click();
  await expect(v.getByText(/kWp system/)).toBeVisible();
  await expect(
    v
      .getByRole('form', { name: 'Get a free estimate' })
      .getByLabel('Monthly electric bill (optional) (₱)'),
  ).toHaveValue('6000');
});
