import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signedDesign } from './helpers/studio';

/** Prompt 13: quote maker, proposal link with PIN, tracking and acceptance (AUTH_DRIVER=fake). */
test('quote from a signed design, send with a PIN, customer accepts, lead is won', async ({
  page,
  browser,
}, info) => {
  test.skip(
    info.project.name === 'mobile',
    'The quote maker is a computer screen; the proposal is checked on a phone below.',
  );
  test.setTimeout(180_000);
  const { leadUrl } = await signedDesign(page);

  await page.goto(leadUrl);
  await page.getByRole('button', { name: 'New quote' }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('quote-status')).toHaveText('Draft');
  const costs = page.getByLabel(/^Cost per unit of /);
  const n = await costs.count();
  expect(n).toBeGreaterThanOrEqual(5);
  // Distinctive costs so the proposal can be checked for leaks.
  for (let i = 0; i < n; i++) await costs.nth(i).fill(String(1000 + i + 0.37));
  await page.getByLabel('Margin (%)').fill('25');
  await page.getByLabel('Mounting system').fill('Aluminium rails on metal roof');
  await page.getByLabel('Protection and wiring').fill('DC isolator, SPD, 4 mm² PV cable');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/^Saved\./)).toBeVisible();
  const total = (await page.getByTestId('option-total').textContent())!;
  expect(total).toMatch(/^₱[\d,]+$/);
  await expect(page.getByTestId('doc-count')).toHaveText(/\(6 of 12 in writing\)/);

  await page.getByLabel('PIN for the link (optional)').fill('4321');
  await page.getByRole('button', { name: 'Send proposal' }).click();
  const link = (await page.getByTestId('proposal-link').textContent())!.trim();
  expect(link).toMatch(/\/p\/[0-9a-f]{48}$/);
  await expect(page.getByTestId('quote-status')).toHaveText('Sent');

  // The customer, on a phone, without signing in.
  const customer = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const c = await customer.newPage();
  await c.goto(link.replace(/[0-9a-f]{48}$/, 'f'.repeat(48)));
  await expect(c.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  await c.goto(link);
  await expect(c.getByRole('heading', { name: 'Enter the PIN' })).toBeVisible();
  await c.getByLabel('PIN').fill('1111');
  await c.getByRole('button', { name: 'Open proposal' }).click();
  await expect(c.getByText(/That PIN is wrong/)).toBeVisible();
  await c.getByLabel('PIN').fill('4321');
  await c.getByRole('button', { name: 'Open proposal' }).click();
  await expect(c.getByRole('heading', { name: /^Solar proposal for Rosa Santos/ })).toBeVisible();
  await expect(c.getByTestId('price-1')).toHaveText(total);
  await expect(c.getByTestId('year1')).toHaveText(/^₱[\d,]+$/);

  // No cost or margin anywhere in the page the customer receives.
  const html = await c.content();
  expect(html).not.toMatch(/margin|unitCost|costCentavos|cost_centavos/i);
  for (let i = 0; i < n; i++) {
    expect(html).not.toContain(`${1000 + i}.37`);
    expect(html).not.toContain(String((1000 + i) * 100 + 37));
  }
  const axe = await new AxeBuilder({ page: c })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`),
  ).toEqual([]);

  // Printable on a phone: buttons and the accept form drop out.
  await c.emulateMedia({ media: 'print' });
  await expect(c.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  await expect(c.getByRole('heading', { name: 'Your roof' })).toBeVisible();
  await c.emulateMedia({ media: 'screen' });

  await c.getByRole('heading', { name: 'Accept' }).scrollIntoViewIfNeeded();
  await c.getByLabel('Your full name').fill('Rosa Santos');
  await expect(c.getByRole('button', { name: /^Accept / })).toBeDisabled();
  await c.getByLabel(/I accept this proposal/).check();
  await c.getByRole('button', { name: /^Accept / }).click();
  await expect(c.getByTestId('accepted')).toContainText('Accepted by Rosa Santos');
  await c.reload();
  await expect(c.getByTestId('accepted')).toBeVisible();
  await customer.close();

  await page.reload();
  await expect(page.getByTestId('quote-status')).toHaveText('Accepted');
  const tracking = page.getByTestId('proposal-tracking');
  await expect(tracking).toContainText('Accepted by Rosa Santos: option 1');
  await expect(tracking).toContainText(/Opened [1-9]/);
  await expect(tracking).toContainText('Read: ');
  await expect(page.getByRole('heading', { name: 'Contract' })).toBeVisible();

  await page.goto(leadUrl);
  await expect(page.getByText('Proposal accepted: send the contract for signature')).toBeVisible();
  await expect(page.getByText(/Proposal accepted by Rosa Santos/)).toBeVisible();

  // Prompt 17: the payment plan on the lead; paying online needs the customer's own account.
  const plan = page.getByRole('region', { name: 'Project payments' });
  await expect(plan.getByText(/not asked yet/)).toHaveCount(3);
  await plan.getByRole('button', { name: 'Ask for payment' }).first().click();
  await expect(plan.getByText(/no VServe account linked to this project/)).toBeVisible();
});

test('quote settings: milestones must add up to 100%', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Computer view.');
  const { slug } = await signedDesign(page);
  await page.goto(`/w/${slug}/settings/quotes`);
  const form = page.getByRole('form', { name: 'Quote settings' });
  await form.getByLabel('Percent').nth(2).fill('20');
  await form.getByRole('button', { name: 'Save quote settings' }).click();
  await expect(page.getByText(/together 100%/)).toBeVisible();
  await form.getByLabel('Percent').nth(2).fill('10');
  await form.getByLabel('Contract terms').fill('Scope: supply and install. Cancellation: 7 days.');
  await form.getByRole('button', { name: 'Save quote settings' }).click();
  await expect(page.getByText('Quote settings saved.')).toBeVisible();
});
