import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, type Page, test } from '@playwright/test';

/** Prompt 17 part 1: catalogue, listings by Verified sellers, shop search, compare (AUTH_DRIVER=fake). */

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

/** A company brought to Verified by VServe staff (`admin`), with one panel model of its own. */
async function verifiedSeller(
  browser: Browser,
  admin: Page,
  slug: string,
  name: string,
  model: string,
) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, `${slug}@owner.test`, '/w/new');
  await page.getByLabel('Registered business name').fill(name);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  for (const [type, file, label] of [
    ['owner_id', 'id.pdf', "Owner's government ID"],
    ['dti_sec', 'dti.pdf', 'DTI or SEC registration'],
    ['business_permit', 'permit.pdf', "Mayor's or business permit"],
    ['prc_licence', 'prc.pdf', 'PRC licence (REE or RME)'],
  ] as const) {
    await page.getByLabel('Document', { exact: true }).selectOption(type);
    await page.getByLabel('File', { exact: true }).setInputFiles(pdf(file));
    await page.getByRole('button', { name: 'Upload document' }).click();
    await expect(page.getByText(`${label} uploaded.`)).toBeVisible();
  }
  // Before VServe verifies it, the store says it cannot sell yet.
  await page.goto(`/w/${slug}/store`);
  await expect(page.getByText('Only Verified companies can sell in the marketplace')).toBeVisible();

  await admin.goto('/admin/verifications');
  await admin.goto((await admin.getByRole('link', { name }).getAttribute('href'))!);
  const approve = admin.getByRole('button', { name: 'Approve' });
  for (let n = 4; n > 0; n--) {
    await expect(approve).toHaveCount(n);
    await approve.first().click();
  }
  await expect(approve).toHaveCount(0);
  await admin.reload({ waitUntil: 'networkidle' });
  // A click on a page that just loaded can be lost, so save and read it back until it holds.
  await expect(async () => {
    await admin.getByLabel('Level').selectOption('verified');
    await admin.getByLabel('Reason (shown to the company)').fill('Documents checked');
    await admin.getByRole('button', { name: 'Save level' }).click();
    await admin.waitForTimeout(300);
    await admin.reload({ waitUntil: 'networkidle' });
    await expect(admin.getByLabel('Level')).toHaveValue('verified', { timeout: 1000 });
  }).toPass({ timeout: 20_000 });

  // A panel model with complete datasheet values (the design studio's catalogue).
  await page.goto(`/w/${slug}/designs/panels`);
  const f = page.getByRole('form', { name: 'New panel model' });
  await f.getByLabel('Brand').fill('Sun');
  await f.getByLabel('Model').fill(model);
  const values: [string, string][] = [
    ['Power (Pmax) (W)', '600'],
    ['Width (mm)', '1134'],
    ['Length (mm)', '2382'],
    ['Voc (V)', '52.6'],
    ['Isc (A)', '14.6'],
    ['Vmp (V)', '44.2'],
    ['Imp (A)', '13.6'],
    ['Temp. coefficient of Pmax (%/°C)', '-0.29'],
    ['Temp. coefficient of Voc (%/°C)', '-0.25'],
    ['Max system voltage (V)', '1500'],
    ['Max series fuse (A)', '25'],
  ];
  for (const [l, v] of values) await f.getByLabel(l, { exact: true }).fill(v);
  await f.getByRole('button', { name: 'Add panel model' }).click();
  await expect(page.getByText(`Sun ${model} added.`)).toBeVisible();
  return page;
}

/** Opens a link by its address: clicks fired while a page is still loading can be lost. */
async function open(page: Page, name: string | RegExp) {
  await page.goto((await page.getByRole('link', { name }).first().getAttribute('href'))!);
}

async function list(
  page: Page,
  slug: string,
  product: RegExp,
  price: string,
  tiers = '',
  deliveryFee = '',
) {
  await page.goto(`/w/${slug}/store`);
  const f = page.getByRole('form', { name: 'New listing' });
  await f.getByLabel('Product').selectOption({
    label: (await f
      .getByLabel('Product')
      .locator('option')
      .filter({ hasText: product })
      .first()
      .textContent())!,
  });
  await f.getByLabel('Price per item (₱, VAT included)').fill(price);
  if (tiers) await f.getByLabel(/Quantity prices/).fill(tiers);
  await f.getByLabel('Items in stock').fill('40');
  await f.getByLabel('Days to ship').fill('3');
  await f.getByLabel('Ships from (city)').fill('Cabuyao, Laguna');
  if (deliveryFee) await f.getByLabel('Delivery fee per order (₱, 0 if free)').fill(deliveryFee);
  await f
    .getByLabel('Returns policy (shown to buyers)')
    .fill('Returns within 7 days if unopened and undamaged.');
  await f.getByRole('button', { name: 'List it' }).click();
  await page.waitForURL(/store\?saved=1/);
}

test('Verified sellers list equipment; buyers search, compare and see "Sold by VServe"', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const tag = unique('mk');
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${unique('staff')}@admin.vserve.test`, '/admin/verifications');

  const aSlug = `${tag}-a`;
  const vSlug = `${tag}-v`;
  const a = await verifiedSeller(browser, admin, aSlug, `Alpha ${tag}`, `${tag}-A600`);
  const v = await verifiedSeller(browser, admin, vSlug, `VServe ${tag}`, `${tag}-V600`);

  // Alpha: a panel with quantity prices (a bad tier list first), and a cable of its own.
  await a.goto(`/w/${aSlug}/store`);
  await axe(a);
  const f = a.getByRole('form', { name: 'New listing' });
  await f
    .getByLabel('Product')
    .selectOption({ label: `Solar panels: Sun ${tag}-A600 (your product)` });
  await f.getByLabel('Price per item (₱, VAT included)').fill('9000');
  await f.getByLabel(/Quantity prices/).fill('10: 9,500');
  await f.getByLabel('Days to ship').fill('3');
  await f.getByLabel('Ships from (city)').fill('Cabuyao, Laguna');
  await f
    .getByLabel('Returns policy (shown to buyers)')
    .fill('Returns within 7 days if unopened and undamaged.');
  await f.getByRole('button', { name: 'List it' }).click();
  await expect(
    a.getByText(/Quantity prices must go up in quantity and down in price/),
  ).toBeVisible();
  await list(a, aSlug, new RegExp(`${tag}-A600`), '9000', '10: 8,700\n50: 8,400');
  await expect(a.getByText('Listing saved.')).toBeVisible();
  const p = a.getByRole('form', { name: 'Add a product' });
  await p.getByLabel('Category').selectOption('cable');
  await p.getByLabel('Brand').fill('Wire');
  await p.getByLabel('Model').fill(`${tag}-PV6`);
  await p.getByLabel('Size (mm²)').fill('6');
  await p.getByRole('button', { name: 'Add product' }).click();
  await expect(a.getByText(`Wire ${tag}-PV6 added. You can list it now.`)).toBeVisible();

  // VServe: its own panel, cheaper per watt; staff mark this company as VServe's store.
  await list(v, vSlug, new RegExp(`${tag}-V600`), '8400');
  await admin.goto('/admin/marketplace');
  await admin.getByLabel('Company web address (blank to clear)').fill(vSlug);
  await admin.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByText('Saved. Its listings now show “Sold by VServe”.')).toBeVisible();

  // VServe's own listing has an Odoo SKU; other sellers do not see the field.
  await v.goto(`/w/${vSlug}/store`);
  await v.goto((await v.getByRole('link', { name: `Sun ${tag}-V600` }).getAttribute('href'))!);
  await v.getByLabel(/^Internal reference/).fill('PNL-600');
  await v.getByRole('button', { name: 'Save SKU' }).click();
  await expect(v.getByText('Odoo SKU saved.')).toBeVisible();
  await axe(v);

  // A buyer (no sign-in) searches, sees ₱/W and the label, opens a listing and compares.
  const buyer = await (await browser.newContext()).newPage();
  await buyer.goto(`/shop?q=${tag}&category=panel`);
  const results = buyer.getByRole('form', { name: 'Results' }).getByRole('listitem');
  await expect(results).toHaveCount(2);
  await expect(results.first()).toContainText(`${tag}-V600`); // ₱14/W beats ₱15/W
  await expect(results.first().getByText('Sold by VServe', { exact: true })).toBeVisible();
  await expect(results.nth(1).getByText('Sold by VServe', { exact: true })).toHaveCount(0);
  await expect(results.nth(1).getByTestId('listing-price')).toContainText('₱15/W');
  await axe(buyer);
  await buyer.getByText('Why this order?').click();
  await expect(buyer.getByText(/No seller pays to rank higher/)).toBeVisible();

  await buyer.goto((await results.nth(1).getByRole('link').first().getAttribute('href'))!);
  await expect(buyer.getByRole('heading', { name: `Sun ${tag}-A600` })).toBeVisible();
  await expect(buyer.getByRole('cell', { name: '10 to 49' })).toBeVisible();
  await expect(buyer.getByRole('cell', { name: '₱8,700' })).toBeVisible();
  await expect(buyer.getByText('Returns within 7 days if unopened and undamaged.')).toBeVisible();
  await expect(
    buyer.getByText(/Complete datasheet values: solar companies can use it in a design/),
  ).toBeVisible();
  await axe(buyer);

  await buyer.goto(`/shop?q=${tag}&category=panel`);
  await buyer.getByLabel(new RegExp(`Compare Sun ${tag}-A600`)).check();
  await buyer.getByLabel(new RegExp(`Compare Sun ${tag}-V600`)).check();
  await buyer.getByRole('button', { name: 'Compare selected' }).click();
  await buyer.waitForURL(/\/shop\/compare/);
  const perW = buyer.getByRole('row', { name: /₱ per W/ });
  await expect(perW).toContainText('₱15.00');
  await expect(perW).toContainText('₱14.00');
  await axe(buyer);

  // The cable is not listed yet, so the shop does not show it.
  await buyer.goto(`/shop?q=${tag}-PV6`);
  await expect(buyer.getByText('No matches')).toBeVisible();
});

test('A buyer pays for a cart through VServe; the seller sees the paid order', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const tag = unique('pay');
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${unique('staff')}@admin.vserve.test`, '/admin/verifications');
  const slug = `${tag}-s`;
  const seller = await verifiedSeller(browser, admin, slug, `Seller ${tag}`, `${tag}-P600`);
  await list(seller, slug, new RegExp(`${tag}-P600`), '9000', '', '1500');

  // Signed out, "Add to cart" asks the buyer to sign in first.
  const buyer = await (await browser.newContext()).newPage();
  await buyer.goto(`/shop?q=${tag}`);
  await buyer.goto(
    (await buyer
      .getByRole('form', { name: 'Results' })
      .getByRole('listitem')
      .first()
      .getByRole('link')
      .first()
      .getAttribute('href'))!,
  );
  const listingUrl = buyer.url();
  await expect(buyer.getByText(/Delivery: ₱1,500 per order/)).toBeVisible();
  await signIn(buyer, `${unique('buyer')}@example.com`, new URL(listingUrl).pathname);
  await buyer.getByLabel('Quantity').fill('2');
  await buyer.getByRole('button', { name: 'Add to cart' }).click();
  await buyer.waitForURL(/\/cart$/);
  await expect(buyer.getByRole('region', { name: `From Seller ${tag}` })).toContainText('₱18,000');
  await axe(buyer);

  // A bad phone number first, then a good one.
  const form = buyer.getByRole('form', { name: 'Checkout' });
  await form.getByLabel(/Delivery address/).fill('12 Mabini St, Brgy. Pulo, Cabuyao, Laguna');
  await form.getByLabel('Mobile number').fill('12345');
  await form.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(buyer.getByText(/mobile number/i).first()).toBeVisible();
  await form.getByLabel('Mobile number').fill('0917 123 4567');
  await form.getByRole('button', { name: 'Continue to payment' }).click();
  await buyer.waitForURL(/\/checkout\//);
  await expect(buyer.getByRole('heading', { name: 'Pay ₱19,500.00' })).toBeVisible();
  await axe(buyer);
  await buyer.getByRole('button', { name: 'Pay (test)' }).click();
  await buyer.waitForURL(/\/me\/orders\?paid=1/);
  await expect(buyer.getByText('Paid, to ship').first()).toBeVisible();
  await axe(buyer);

  // The seller sees it, with the buyer's delivery details.
  await seller.goto(`/w/${slug}/store`);
  await open(seller, 'Shop orders');
  await expect(seller.getByText('Paid, to ship').first()).toBeVisible();
  await open(seller, /^VS-\d{6}$/);
  await expect(seller.getByText('12 Mabini St, Brgy. Pulo, Cabuyao, Laguna')).toBeVisible();
  await expect(seller.getByText('₱19,500').first()).toBeVisible();
  await axe(seller);

  // Prompt 17 part 3: ship with one serial per panel; a missing serial keeps what was typed.
  const serials = seller.getByLabel(/^Serial numbers: /);
  await serials.fill('SN-1');
  await seller.getByLabel(/^Courier and tracking/).fill('LBC 778');
  await seller.getByRole('button', { name: 'Mark as shipped' }).click();
  await expect(seller.getByText(/^Enter 2 serial numbers for /)).toBeVisible();
  await expect(serials).toHaveValue('SN-1');
  await serials.fill('SN-1\nSN-2');
  await seller.getByRole('button', { name: 'Mark as shipped' }).click();
  await expect(seller.getByText(/^Shipped .* · LBC 778$/)).toBeVisible();
  await seller.getByRole('button', { name: 'I delivered it' }).click();
  await expect(seller.getByText('Waiting for the buyer')).toBeVisible();

  // The buyer sees the serials and reports a problem; the payment stops.
  await open(buyer, /^VS-\d{6} from/);
  await expect(buyer.getByText(/serials: SN-1, SN-2$/)).toBeVisible();
  await expect(buyer.getByText(/^Confirm, or report a problem before/)).toBeVisible();
  await buyer.getByText('Report a problem', { exact: true }).click();
  await buyer.getByLabel('What is wrong?').fill('One panel arrived with cracked glass.');
  await axe(buyer);
  await buyer.getByRole('button', { name: 'Send to VServe' }).click();
  await expect(buyer.getByText(/^VServe decides by/)).toBeVisible();
  await expect(buyer.getByText(/commission/)).toHaveCount(0);

  // VServe decides on a partial refund: 5% of the ₱9,000 of items the seller keeps.
  await admin.goto('/admin/sales');
  const decide = admin.getByRole('form', { name: /^Decide Order VS-/ }).last();
  await decide.getByLabel(/^Refund to the buyer/).fill('9,000');
  await decide.getByLabel(/^What you decided/).fill('One of two panels was cracked in transit.');
  await axe(admin);
  await decide.getByRole('button', { name: 'Save decision' }).click();
  await expect(admin.getByText(`Seller ${tag}: ₱10,050.00`)).toBeVisible();
  await seller.reload();
  await expect(seller.getByText(/₱10,500\.00 less ₱450\.00 commission/)).toBeVisible();
  await axe(seller);
  await buyer.reload();
  await expect(buyer.getByText(/^Refund to the buyer: ₱9,000/)).toBeVisible();

  // Staff send the payout and write the reference; the seller sees it.
  const payout = admin
    .getByRole('main')
    .locator('div', { has: admin.getByText(`Seller ${tag}: ₱10,050.00`) })
    .last();
  await payout.getByLabel('Transfer reference').fill('BPI 5521');
  await payout.getByRole('button', { name: 'Mark as sent' }).click();
  await expect(admin.getByText(`Seller ${tag}: ₱10,050.00`)).toHaveCount(0);
  await seller.reload();
  await expect(seller.getByText(/reference BPI 5521/)).toBeVisible();

  // A second order, cancelled by the buyer before it ships, then a third confirmed on arrival.
  const buy = async () => {
    await buyer.goto(new URL(listingUrl).pathname);
    await buyer.getByRole('button', { name: 'Add to cart' }).click();
    await buyer.waitForURL(/\/cart$/);
    await form.getByLabel(/Delivery address/).fill('12 Mabini St, Brgy. Pulo, Cabuyao, Laguna');
    await form.getByLabel('Mobile number').fill('0917 123 4567');
    await form.getByRole('button', { name: 'Continue to payment' }).click();
    await buyer.getByRole('button', { name: 'Pay (test)' }).click();
    await buyer.waitForURL(/\/me\/orders\?paid=1/);
    await open(buyer, /^VS-\d{6} from/);
  };
  await buy();
  await buyer.getByText('Cancel this order', { exact: true }).click();
  await buyer.getByLabel('Reason').fill('Ordered the wrong size');
  await buyer.getByRole('button', { name: 'Cancel and refund in full' }).click();
  await expect(buyer.getByText(/^Refund to the buyer: ₱10,500/)).toBeVisible();
  await buy();
  const orderId = buyer.url().split('/').pop();
  await seller.goto(`/w/${slug}/store/orders/${orderId}`);
  await seller.getByLabel(/^Serial numbers: /).fill('SN-9');
  await seller.getByRole('button', { name: 'Mark as shipped' }).click();
  await expect(seller.getByText(/^Shipped /)).toBeVisible();
  await buyer.reload();
  await buyer.getByRole('button', { name: 'I have it, and it is right' }).click();
  await expect(buyer.getByText('Complete.', { exact: true })).toBeVisible();
  await seller.reload();
  await expect(seller.getByText(/^VServe will send: ₱10,050\.00/)).toBeVisible();

  // The order arrived, so the buyer can review the seller, once. Everyone reads it on the profile.
  const review = buyer.getByRole('form', { name: /^Review / });
  await review.getByLabel(/^Your review/).fill('Well packed panels, and they came early.');
  await review.getByRole('button', { name: 'Post review' }).click();
  await expect(review.getByText('Choose 1 to 5 stars.')).toBeVisible();
  await review.getByLabel('Stars').selectOption('4');
  await axe(buyer);
  await review.getByRole('button', { name: 'Post review' }).click();
  await expect(buyer.getByRole('heading', { name: /^Your review of / })).toBeVisible();
  await buyer.goto(`/companies/${slug}`);
  await expect(buyer.getByText('Well packed panels, and they came early.')).toBeVisible();
  await expect(buyer.getByText(/^Bought parts, /)).toBeVisible();
});

test('A customer with no accepted proposal sees an empty project payments page', async ({
  page,
}) => {
  await signIn(page, `${unique('cust')}@example.com`, '/me/projects');
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await page.goto('/me');
  await expect(page.getByRole('link', { name: 'My shop orders' })).toBeVisible();
  await page.goto('/me/orders');
  await axe(page);
});
