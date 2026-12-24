import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Reports and message templates on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function ownerWithCompany(page: Page): Promise<string> {
  const slug = unique('rep');
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Reports ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  return slug;
}

async function addLead(page: Page, slug: string, name: string, source: string) {
  await page.goto(`/w/${slug}/leads/new`);
  await page.getByLabel('Customer name').fill(name);
  await page.getByLabel('Mobile number').fill('0917 555 1234');
  await page.getByLabel('Where the lead came from').selectOption(source);
  await page.getByRole('button', { name: 'Add lead' }).click();
  await expect(page.getByText('Lead added.')).toBeVisible();
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

test('reports show sources, conversion and pipeline value', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/reports`);
  await expect(page.getByRole('heading', { name: 'No leads in this period' })).toBeVisible();

  await addLead(page, slug, 'Ana Reyes', 'walk_in');
  await addLead(page, slug, 'Ben Cruz', 'walk_in');
  await addLead(page, slug, 'Cora Lim', 'referral');
  await page.getByLabel('Move Ana Reyes to').selectOption('qualified');
  await expect(page.getByLabel('Move Ana Reyes to')).toHaveValue('qualified');
  await page.getByRole('link', { name: 'Ana Reyes' }).click();
  await page.getByRole('link', { name: 'Edit details' }).click();
  await page.getByLabel('Deal value (₱)').fill('250000');
  await page.getByRole('button', { name: 'Save lead' }).click();
  await expect(page.getByText('Lead saved.')).toBeVisible();

  await page.goto(`/w/${slug}/reports`);
  await expect(page.getByText('Leads added', { exact: true })).toBeVisible();
  const source = page.getByRole('region', { name: 'Leads by source' });
  await expect(source.getByRole('listitem').first()).toContainText('Walk-in');
  await expect(source.getByRole('listitem').first()).toContainText('2');
  const funnel = page.getByRole('table').first();
  await expect(funnel.getByRole('row', { name: /^Contacted 1 33%/ })).toBeVisible();
  await expect(funnel.getByRole('row', { name: /^Qualified 1 100%/ })).toBeVisible();
  await expect(page.getByText('₱250,000').first()).toBeVisible();
  await axe(page);
});

test('owners manage message templates and the team uses them', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}/settings`);
  await expect(page.getByRole('link', { name: 'Message templates' })).toHaveAttribute(
    'href',
    `/w/${slug}/settings/templates`,
  );
  await page.goto(`/w/${slug}/settings/templates`);
  const form = page.getByRole('form', { name: 'New template' });
  await form.getByRole('button', { name: 'Add template' }).click();
  await expect(form.getByText('Give the template a short name.')).toBeVisible();
  await form.getByLabel('Name').fill('Bill request');
  await form.getByLabel('Channel').selectOption('sms');
  await form.getByLabel('Message').fill('Hi {name}, please send a photo of your latest bill.');
  await form.getByRole('button', { name: 'Add template' }).click();
  await expect(page.getByRole('heading', { name: /Bill request/ })).toBeVisible();
  await axe(page);

  await page.getByRole('button', { name: 'Delete First reply' }).click();
  await expect(page.getByRole('heading', { name: /First reply/ })).toHaveCount(0);

  await addLead(page, slug, 'Rosa Santos', 'walk_in');
  await page.getByRole('link', { name: 'Rosa Santos' }).click();
  await page.getByLabel('Template').selectOption({ label: 'Bill request (SMS)' });
  await expect(page.getByLabel('Message')).toHaveValue(
    'Hi Rosa, please send a photo of your latest bill.',
  );
});

test('the workspace opens on Today, with the next step and the tools', async ({ page }) => {
  const slug = await ownerWithCompany(page);
  await page.goto(`/w/${slug}`);
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Add two papers to get customers' }),
  ).toBeVisible();
  await axe(page);
  const best = page.getByRole('region', { name: 'Best tools for you' });
  await expect(best.getByRole('link')).toHaveCount(8);
  await best.getByRole('link', { name: /Leads and customers/ }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/pipeline$`));
  await addLead(page, slug, 'Rosa Santos', 'walk_in');
  await page.goto(`/w/${slug}`);
  await expect(page.getByRole('link', { name: '1 open leads' })).toBeVisible();
});
