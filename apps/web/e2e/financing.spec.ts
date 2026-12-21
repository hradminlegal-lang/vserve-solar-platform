import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Prompt 16: lender products, loan comparison (C4), affordability, applications (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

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
const manilaToday = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => {
  const d = new Date(`${manilaToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

async function addProduct(
  admin: Page,
  p: {
    lender: string;
    rate: string;
    terms: string;
    minLoan?: string;
    maxLoan: string;
    minDown?: string;
    employed?: boolean;
    documents?: string;
    membership?: string;
  },
) {
  await admin.goto('/admin/financing/products/new');
  await admin.getByLabel('Lender', { exact: true }).fill(p.lender);
  await admin.getByLabel('Product name').fill('Home improvement');
  await admin.getByLabel('Type of loan').selectOption('government_fund');
  await admin.getByLabel('Yearly interest rate (%)').fill(p.rate);
  await admin.getByLabel(/Terms offered/).fill(p.terms);
  if (p.minLoan) await admin.getByLabel('Minimum loan (₱)').fill(p.minLoan);
  await admin.getByLabel('Maximum loan (₱)').fill(p.maxLoan);
  if (p.minDown) await admin.getByLabel('Minimum down payment (%)').fill(p.minDown);
  if (p.employed) await admin.getByLabel('Employed', { exact: true }).check();
  if (p.documents) await admin.getByLabel(/Documents the lender asks for/).fill(p.documents);
  if (p.membership) await admin.getByLabel(/Membership needed/).fill(p.membership);
  await admin.getByLabel(/Source: link/).fill('https://lender.test/terms');
  await admin.getByRole('button', { name: 'Save product' }).click();
  await admin.waitForURL(/\/admin\/financing\?saved=1/);
  await expect(admin.getByText('Product saved.')).toBeVisible();
}

test('admins list loans; customers compare, estimate and apply; the status reaches them', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const fund = unique('Fund');
  const bank = unique('Bank');
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${unique('staff')}@admin.vserve.test`, '/admin/financing');
  await addProduct(admin, {
    lender: fund,
    rate: '9',
    terms: '5',
    maxLoan: '2000000',
    minDown: '10',
    employed: true,
    documents: 'Valid ID\nPayslips',
    membership: 'Fund member',
  });
  await addProduct(admin, {
    lender: bank,
    rate: '7',
    terms: '5, 10',
    minLoan: '400000',
    maxLoan: '5000000',
  });

  // C4: ₱290,000 system saving ₱7,060 a month (no sign-in needed).
  const customer = await (await browser.newContext()).newPage();
  await customer.goto('/financing?price=290000&savings=7060');
  await expect(customer.getByTestId('fin-summary')).toHaveText(
    '₱290,000 system · saves ~₱7,060/month',
  );
  const fundCard = customer.getByRole('listitem').filter({ hasText: fund });
  await expect(fundCard.getByTestId('offer-monthly')).toHaveText('₱5,418/month');
  await expect(fundCard.getByText('+₱1,642/mo')).toBeVisible();
  await expect(fundCard.getByText('₱29,000 upfront')).toBeVisible();
  await expect(fundCard.getByText(/Rate as of .*, from the/)).toBeVisible();
  const bankCard = customer.getByRole('listitem').filter({ hasText: bank });
  await expect(bankCard.getByText('Not eligible')).toBeVisible();
  await expect(bankCard.getByText('Minimum loan ₱400,000')).toBeVisible();
  await expect(customer.getByTestId('referral-disclosure')).toHaveText(
    'VServe gets no referral fees from lenders today.',
  );
  await axe(customer);

  // Can I afford it? 35% of ₱40,000 less ₱5,000 of loans.
  await customer.getByLabel('Monthly income before tax (₱)').fill('40000');
  await customer.getByLabel('Loan payments you already make each month (₱)').fill('5000');
  await customer.getByRole('button', { name: 'Estimate' }).click();
  await expect(customer.getByTestId('afford-max')).toHaveText('Up to ₱9,000 a month');
  await expect(customer.getByText(/Estimate only\. The lender makes the decision\./)).toBeVisible();

  // Check if I qualify: sign in, checklist, consent.
  const apply = await customer
    .getByRole('link', { name: `Check if I qualify for ${fund}` })
    .getAttribute('href');
  await signIn(customer, `${unique('rosa')}@customer.test`, apply!);
  await expect(customer.getByRole('heading', { name: `${fund}, Home improvement` })).toBeVisible();
  await axe(customer);
  await customer.getByLabel('Your work').selectOption('employed');
  await customer.getByLabel('Household income range').selectOption('40k_70k');
  await customer.getByLabel(/Monthly income before tax/).fill('45000');
  await customer.getByLabel('Membership number (Fund member)').fill('MID 1234');
  await customer.getByLabel('Valid ID').check();
  await customer.getByRole('button', { name: 'Send my application' }).click();
  await expect(customer.getByText('Tick the consent box to send your application.')).toBeVisible();
  await expect(customer.getByLabel('Membership number (Fund member)')).toHaveValue('MID 1234');
  await customer.getByLabel(/I agree that VServe sends/).check();
  await customer.getByRole('button', { name: 'Send my application' }).click();
  await customer.waitForURL(/\/me\/loans\?sent=1/);
  await expect(customer.getByText('Application sent to VServe')).toBeVisible();
  const mine = customer.getByRole('listitem').filter({ hasText: fund });
  await expect(mine.getByText('With VServe')).toBeVisible();
  await expect(mine.getByText('₱5,418 for 5 years')).toBeVisible();
  await expect(mine.getByText('₱45,000')).toBeVisible();

  // VServe staff open the lender package and send it.
  await admin.goto('/admin/financing');
  await admin.goto(
    (await admin
      .getByRole('link', { name: new RegExp(`${fund}, Home improvement`) })
      .first()
      .getAttribute('href'))!,
  );
  await expect(admin.getByText('MID 1234')).toBeVisible();
  await expect(admin.getByText('Valid ID: ready; Payslips: not yet')).toBeVisible();
  await admin.getByLabel('New status').selectOption('sent');
  await admin.getByRole('button', { name: 'Save status' }).click();
  await expect(admin.getByText('Status saved. The customer gets an email.')).toBeVisible();
  await customer.goto('/me/loans');
  await expect(
    customer.getByRole('listitem').filter({ hasText: fund }).getByText('Sent to the lender'),
  ).toBeVisible();

  // A product not checked for 61 days disappears until staff re-check it.
  await admin.goto('/admin/financing');
  await admin.goto(
    (await admin.getByRole('link', { name: `${bank}, Home improvement` }).getAttribute('href'))!,
  );
  await admin.getByLabel('Date you checked the terms').fill(daysAgo(61));
  await admin.getByRole('button', { name: 'Save product' }).click();
  await admin.waitForURL(/saved=1/);
  const bankRow = admin.getByRole('listitem').filter({ hasText: `${bank}, Home improvement` });
  await expect(bankRow.getByText('Hidden: checked over 60 days ago')).toBeVisible();
  await customer.goto('/financing?price=290000&savings=7060');
  await expect(customer.getByText(bank)).toHaveCount(0);
  await bankRow.getByRole('button', { name: 'Checked today, no change' }).click();
  await expect(bankRow.getByText('Shown')).toBeVisible();
  await customer.reload();
  await expect(customer.getByRole('listitem').filter({ hasText: bank })).toBeVisible();
});

test('the price form leads to the comparison', async ({ page }) => {
  await page.goto('/financing');
  await page.getByLabel('System price (₱)').fill('350000');
  await page.getByLabel('Bill savings a month (₱)').fill('8000');
  await page.getByRole('button', { name: 'Show loan options' }).click();
  await expect(page.getByTestId('fin-summary')).toHaveText('₱350,000 system · saves ~₱8,000/month');
  await axe(page);
});
