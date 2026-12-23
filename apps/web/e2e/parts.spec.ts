import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, type Page, test } from '@playwright/test';

/** Prompt 14: parts price requests on the in-memory services (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const png = { name: 'delivery.png', mimeType: 'image/png', buffer: Buffer.from('89504e47', 'hex') };
const inDays = (d: number) =>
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

async function company(
  browser: Browser,
  slug: string,
  name: string,
  type: 'installer' | 'distributor',
) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, `${slug}@owner.test`, '/w/new');
  await page.getByLabel('What does your company do?').selectOption(type);
  await page.getByLabel('Registered business name').fill(name);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  return page;
}

async function becomeSupplier(page: Page, slug: string) {
  await page.goto(`/w/${slug}/settings/supplier`);
  await page.getByRole('button', { name: 'Save supplier details' }).click();
  await expect(page.getByText('Choose at least one region.')).toBeVisible();
  await page.getByLabel('IV-A (CALABARZON)').check();
  await page.getByLabel(/Brands we are authorised/).fill('Trina, Huawei');
  await page.getByLabel('Email for new requests').fill(`quotes@${slug}.test`);
  await page.getByRole('button', { name: 'Save supplier details' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

async function quote(
  page: Page,
  slug: string,
  buyerName: string,
  lines: { price: string; qty: string }[],
  fee: string,
) {
  await page.goto(`/w/${slug}/supplier`);
  const href = await page
    .getByRole('link', { name: new RegExp(buyerName) })
    .first()
    .getAttribute('href');
  await page.goto(href!);
  for (const [i, l] of lines.entries()) {
    await page.getByLabel(new RegExp(`^Unit price, line ${i + 1}`)).fill(l.price);
    await page.getByLabel('In stock now').nth(i).fill(l.qty);
  }
  await page.getByLabel('Delivery fee (₱)').fill(fee);
  await page.getByLabel('Delivery date').fill(inDays(3));
  await page.getByRole('button', { name: 'Send prices' }).click();
  await expect(page.getByText('Prices sent.')).toBeVisible();
}

test('two suppliers quote, the buyer splits the order, holds stock and records delivery with serials', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const t = unique('pr');
  const buyerName = `Buyer ${t} Solar Inc.`;
  const buyer = await company(browser, `${t}-b`, buyerName, 'installer');
  const s1 = await company(browser, `${t}-s1`, `Alpha Parts ${t} Corp.`, 'distributor');
  const s2 = await company(browser, `${t}-s2`, `Bravo Parts ${t} Corp.`, 'distributor');
  await becomeSupplier(s1, `${t}-s1`);
  await becomeSupplier(s2, `${t}-s2`);
  await axe(s1);

  // Buyer drafts a request by hand.
  await buyer.goto(`/w/${t}-b/parts`, { waitUntil: 'networkidle' });
  await buyer.getByRole('link', { name: 'New price request' }).click();
  await buyer.getByLabel('Request name').fill('Rosa 6 kWp');
  await buyer.getByLabel('Deliver to').fill('12 Mabini St, Cabuyao, Laguna');
  await buyer.getByLabel('Line 1: item').fill('Trina 600 W panel');
  await buyer.getByLabel('Quantity').first().fill('4');
  await buyer
    .getByLabel(/Record serial numbers/)
    .first()
    .check();
  await buyer.getByRole('button', { name: 'Add a line' }).click();
  await buyer.getByLabel('Line 2: item').fill('PV cable 4 mm²');
  await buyer.getByLabel('Quantity').nth(1).fill('40.5');
  await buyer.getByLabel('Unit').nth(1).fill('m');
  await buyer.getByRole('button', { name: 'Create draft' }).click();
  await buyer.waitForURL(new RegExp(`/w/${t}-b/parts/[0-9a-f-]{36}$`));
  const rfqUrl = buyer.url();

  // Neither supplier is verified yet, so none is suggested; the buyer picks both.
  await buyer.getByRole('button', { name: 'Send to suppliers' }).click();
  await expect(buyer.getByText('Choose 2 to 8 suppliers.')).toBeVisible();
  await buyer.getByLabel(`Alpha Parts ${t} Corp.`).check();
  await buyer.getByLabel(`Bravo Parts ${t} Corp.`).check();
  await buyer.getByRole('button', { name: 'Send to suppliers' }).click();
  await expect(
    buyer.locator('p[role=status]').filter({ hasText: 'Waiting for prices' }),
  ).toBeVisible();
  await expect(buyer.getByText('No prices yet')).toBeVisible();
  await axe(buyer);

  // Supplier one prices everything; supplier two only the panels, cheaper.
  await quote(
    s1,
    `${t}-s1`,
    buyerName,
    [
      { price: '7000', qty: '4' },
      { price: '45', qty: '100' },
    ],
    '1500',
  );
  await axe(s1);
  await quote(
    s2,
    `${t}-s2`,
    buyerName,
    [
      { price: '6500', qty: '4' },
      { price: '', qty: '' },
    ],
    '0',
  );

  // Compare: landed totals, cheapest split picked by default.
  await buyer.goto(rfqUrl);
  // Alpha: 4 × 7,000 + 40.5 × 45 (1,822.50) + 1,500 delivery = 31,322.50.
  await expect(buyer.getByText('₱31,322.50')).toBeVisible();
  await expect(buyer.getByText('₱26,000.00').first()).toBeVisible();
  await axe(buyer);

  // Hold stock at supplier one, who confirms.
  await buyer
    .getByRole('button', { name: `Ask Alpha Parts ${t} Corp. to hold stock (72 h)` })
    .click();
  await expect(buyer.getByText(/^Hold asked until/)).toBeVisible();
  await s1.reload();
  await s1.getByRole('button', { name: 'Hold the stock' }).click();
  await expect(s1.getByText(/^You are holding stock until/)).toBeVisible();
  await buyer.reload();
  await expect(buyer.getByText(/^Stock held until/)).toBeVisible();

  // Award: panels from Bravo, cable from Alpha.
  await buyer.getByRole('button', { name: 'Send purchase orders' }).click();
  await expect(buyer.getByText('2 purchase orders sent.')).toBeVisible();
  await buyer.reload();
  await expect(buyer.locator('p[role=status]').filter({ hasText: 'Ordered' })).toBeVisible();

  // Bravo dispatches its order.
  await s2.goto(`/w/${t}-s2/supplier`);
  await s2.goto(
    (await s2
      .getByRole('link', { name: new RegExp(`PO-\\d{4}-\\d{4} · ${buyerName}`) })
      .getAttribute('href'))!,
  );
  await expect(s2.getByRole('heading', { name: /Purchase order PO-/ })).toBeVisible();
  await expect(s2.getByText('₱26,000.00').first()).toBeVisible();
  await s2.getByLabel(/Courier and tracking/).fill('LBC 123456');
  await s2.getByRole('button', { name: 'Mark as dispatched' }).click();
  await expect(s2.locator('p[role=status]').filter({ hasText: 'On the way' })).toBeVisible();

  // The buyer confirms delivery with a photo and one serial per panel.
  await buyer.goto(
    (await buyer
      .getByRole('link', { name: new RegExp(`· Bravo Parts ${t} Corp.`) })
      .getAttribute('href'))!,
  );
  await expect(buyer.getByText(/tracking: LBC 123456/)).toBeVisible();
  await buyer.getByLabel('Received by').fill('Juan Cruz');
  await buyer.getByLabel('Photo of the delivery').setInputFiles(png);
  await buyer.getByLabel(/Serial numbers: Trina 600 W panel/).fill('TS-1\nTS-2');
  await buyer.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(
    buyer.getByText('Enter 4 serial numbers for Trina 600 W panel, one per unit.'),
  ).toBeVisible();
  await buyer.getByLabel('Photo of the delivery').setInputFiles(png);
  await buyer.getByLabel('Received by').fill('Juan Cruz');
  await buyer.getByLabel(/Serial numbers: Trina 600 W panel/).fill('TS-1\nTS-2\nTS-3\nTS-4');
  await buyer.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(buyer.getByText(/^Delivered .*, received by Juan Cruz$/)).toBeVisible();
  await expect(buyer.getByText('Serials: TS-1, TS-2, TS-3, TS-4')).toBeVisible();
  await buyer.getByLabel(/Payment reference/).fill('BPI 2026-12-28 ref 8841');
  await buyer.getByRole('button', { name: 'Record payment' }).click();
  await expect(buyer.getByText('Payment reference: BPI 2026-12-28 ref 8841')).toBeVisible();
  await axe(buyer);

  // Prompt 17: the other order is paid online through VServe (test mode stands in for PayMongo).
  await buyer.goto(rfqUrl);
  await buyer.goto(
    (await buyer
      .getByRole('link', { name: new RegExp(`· Alpha Parts ${t} Corp.`) })
      .getAttribute('href'))!,
  );
  await buyer.getByRole('button', { name: /^Pay ₱3,322\.50 online$/ }).click();
  await buyer.waitForURL(/\/checkout\//);
  await expect(buyer.getByRole('heading', { name: 'Pay ₱3,322.50' })).toBeVisible();
  await axe(buyer);
  await buyer.getByRole('button', { name: 'Pay (test)' }).click();
  await buyer.waitForURL(/\/parts\/po\/.*paid=1/);
  await expect(buyer.getByText(/paid online through VServe/)).toBeVisible();
  await expect(buyer.getByText('VServe is holding this payment.')).toBeVisible();
  const poPath = new URL(buyer.url()).pathname.replace(`/w/${t}-b/`, `/w/${t}-s1/`);
  await s1.goto(poPath);
  await s1.getByRole('button', { name: 'Mark as dispatched' }).click();
  await s1.getByRole('button', { name: 'I delivered it' }).click();
  await expect(s1.getByText('Waiting for the buyer')).toBeVisible();
  await buyer.reload();
  await buyer.getByLabel('Received by').fill('Juan Cruz');
  await buyer.getByLabel('Photo of the delivery').setInputFiles(png);
  await buyer.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(buyer.getByText('Complete.', { exact: true })).toBeVisible();
  await s1.reload();
  await expect(s1.getByText(/^VServe will send: /)).toBeVisible();
});
