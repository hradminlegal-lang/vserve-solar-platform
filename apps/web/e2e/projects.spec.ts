import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { signedDesign } from './helpers/studio';

/** Prompt 18: referral link to handover pack, with the customer on a phone (AUTH_DRIVER=fake). */

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const png = {
  name: 'photo.png',
  mimeType: 'image/png',
  buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
};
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

test('a referred job: accepted, installed, permitted, paid, handed over, rewarded', async ({
  page,
  browser,
}, info) => {
  test.skip(
    info.project.name === 'mobile',
    'The studio is a computer screen; the customer uses a phone here.',
  );
  test.setTimeout(300_000);
  const phone = { viewport: { width: 360, height: 780 } };

  // Ana becomes an ambassador and gets a code.
  const ana = await (await browser.newContext(phone)).newPage();
  const anaMail = `${unique('ana')}@example.com`;
  await signIn(ana, anaMail, '/me/referrals');
  await ana.getByLabel('Who would you tell about solar?').fill('My homeowners group in Calamba');
  await ana.getByRole('button', { name: 'Apply' }).click();
  await expect(ana.getByText('VServe is checking your ambassador application.')).toBeVisible();
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, `${unique('staff')}@admin.vserve.test`, '/admin/referrals');
  await axe(admin);
  await admin
    .getByRole('form', { name: `Approve ${anaMail}` })
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(admin.getByText(anaMail)).toHaveCount(0);
  await ana.reload({ waitUntil: 'networkidle' });
  await ana.getByRole('button', { name: 'Get my code' }).click();
  const share = ana.getByLabel('Your link');
  await expect(share).toHaveValue(/\/r\/friend-solar\d*$/);
  await expect(
    ana.getByText('I may earn a commission if you buy through this link.'),
  ).toBeVisible();
  await axe(ana);

  // Rosa opens Ana's link before she knows the installer.
  const rosa = await (await browser.newContext(phone)).newPage();
  await rosa.goto(new URL(await share.inputValue()).pathname);
  await expect(
    rosa.getByRole('heading', { name: 'See what solar saves you, before anyone sells to you' }),
  ).toBeVisible();

  // The installer joins the programme, designs, quotes and links Rosa's account.
  const { slug, leadUrl } = await signedDesign(page);
  await page.goto(`/w/${slug}/settings`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Join the programme' }).click();
  await expect(page.getByText('You are in the programme.')).toBeVisible();
  await page.goto(leadUrl, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Make a link' }).click();
  const field = page.getByLabel('Link for the customer (works once, for 14 days)');
  await expect(field).toHaveValue(/\/onboard\//);
  const onboard = new URL(await field.inputValue()).pathname;
  await signIn(rosa, `${unique('rosa')}@example.com`, onboard);
  await rosa.getByLabel('Your name').fill('Rosa Santos');
  await rosa.getByLabel('Mobile number').fill('0917 555 1234');
  await rosa.getByLabel(/^I agree that/).check();
  await rosa.getByRole('button', { name: /^Send to/ }).click();
  await expect(rosa.getByText(/^Your details were sent to/)).toBeVisible();

  await page.goto(leadUrl, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'New quote' }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}$/);
  const costs = page.getByLabel(/^Cost per unit of /);
  await expect(costs.first()).toBeVisible();
  for (let i = 0; i < (await costs.count()); i++) await costs.nth(i).fill('1000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/^Saved\./)).toBeVisible();
  await page.getByRole('button', { name: 'Send proposal' }).click();
  await rosa.goto((await page.getByTestId('proposal-link').textContent())!.trim());
  await rosa.getByLabel('Your full name').fill('Rosa Santos');
  await rosa.getByLabel(/I accept this proposal/).check();
  await rosa.getByRole('button', { name: /^Accept / }).click();
  await expect(rosa.getByTestId('accepted')).toBeVisible();

  // The project appears by itself.
  await page.goto(`/w/${slug}/projects`);
  await axe(page);
  const projectUrl = (await page
    .getByRole('main')
    .getByRole('link', { name: /^Rosa Santos: / })
    .getAttribute('href'))!;
  await page.goto(projectUrl, { waitUntil: 'networkidle' });
  await expect(page.locator('p', { hasText: 'Referral reward:' })).toContainText(
    'taken from the last stage payment',
  );
  await axe(page);

  // Checklist: a photo item cannot be ticked without its photo.
  const list = page.getByRole('region', { name: /^Install checklist/ });
  const roof = page.getByRole('form', { name: 'Roof condition before work', exact: true });
  await page.getByText('Update: Roof condition before work').click();
  await roof.getByLabel('Done').check();
  await roof.getByRole('button', { name: 'Save' }).click();
  await expect(roof.getByText('Add a photo first.')).toBeVisible();
  const labels = [
    'Roof condition before work',
    'Mounting and roof seals',
    'Inverter installed',
    'Site cleaned up',
  ];
  for (const [i, label] of labels.entries()) {
    await page.goto(projectUrl, { waitUntil: 'networkidle' });
    await page.getByText(`Update: ${label}`).click();
    const f = page.getByRole('form', { name: label, exact: true });
    if (i < 3) await f.getByLabel(/^Photo/).setInputFiles(png);
    await f.getByLabel('Done').check();
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(list.getByRole('heading')).toHaveText(`Install checklist (${i + 1} of 4)`);
  }

  // Commissioning tests: a badly typed string keeps the rest of the form.
  const tests = page.getByRole('form', { name: 'Commissioning tests' });
  await tests.getByLabel(/^Strings:/).fill('A1 480');
  await tests.getByLabel(/^Insulation/).fill('50');
  await tests.getByLabel(/^Earth/).fill('2.1');
  await tests.getByLabel(/^AC voltage/).fill('229');
  await tests.getByLabel(/^Polarity/).check();
  await tests.getByLabel(/^Grid-loss/).selectOption('passed');
  await tests.getByLabel(/^Responsible/).selectOption({ index: 1 });
  await axe(page);
  await tests.getByRole('button', { name: 'Record tests' }).click();
  await expect(tests.getByText(/^Write each string on its own line/)).toBeVisible();
  await expect(tests.getByLabel(/^Insulation/)).toHaveValue('50');
  await tests.getByLabel(/^Strings:/).fill('A1, 480, 13.9');
  await tests.getByRole('button', { name: 'Record tests' }).click();
  await expect(page.getByText(/^Tested .* by Ana Reyes, PRC REE No\. REE-12345$/)).toBeVisible();

  // Permits: the last step is given to Rosa.
  await page.goto(projectUrl, { waitUntil: 'networkidle' });
  await page.getByText('Update: First net-metered bill checked').click();
  const bill = page.getByRole('form', { name: 'First net-metered bill checked' });
  await bill.getByLabel('Who does this step').selectOption('customer');
  await bill.getByRole('button', { name: 'Save step' }).click();
  await expect(bill.getByText('Saved.')).toBeVisible();

  // Rosa's phone: project, permits, and her own step.
  await rosa.goto('/me/projects');
  const mine = (await rosa
    .getByRole('link', { name: 'Installation, permits and documents' })
    .getAttribute('href'))!;
  await rosa.goto(mine, { waitUntil: 'networkidle' });
  await expect(rosa.getByText(/^One step is waiting for you:/)).toBeVisible();
  await expect(rosa.getByText('Tested and running')).toBeVisible();
  await expect(rosa.getByText(/Team note/)).toHaveCount(0);
  await axe(rosa);
  expect(
    await rosa.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await rosa.getByText('Update: First net-metered bill checked').click();
  await rosa.getByLabel('Status').selectOption('done');
  await rosa.getByLabel('Document or photo (optional)').setInputFiles(png);
  await rosa.getByRole('button', { name: 'Save step' }).click();
  await expect(rosa.getByText(/^One step is waiting for you:/)).toHaveCount(0);

  // Three stages: asked, paid, confirmed. The last one funds Ana's reward.
  for (const stage of ['On contract', 'On delivery', 'On commissioning']) {
    await page.goto(leadUrl, { waitUntil: 'networkidle' });
    await page
      .getByRole('form', { name: `Ask for the ${stage} payment` })
      .getByRole('button')
      .click();
    await expect(page.getByText('asked, not paid')).toBeVisible();
    await rosa.goto('/me/projects', { waitUntil: 'networkidle' });
    await rosa
      .getByRole('form', { name: `Pay ${stage}` })
      .getByRole('button')
      .click();
    await rosa.getByRole('button', { name: 'Pay (test)' }).click();
    await rosa.waitForURL(/\/me\/projects\?paid=1/);
    await rosa.goto('/me/projects', { waitUntil: 'networkidle' });
    const panel = rosa.getByRole('region', { name: `${stage}: payment` });
    await panel.getByRole('button', { name: 'Yes, it is done' }).click();
    await expect(panel.getByText('Complete.')).toBeVisible();
  }
  await page.goto(leadUrl);
  await expect(page.getByText(/less the ₱[\d,.]+ referral reward/)).toHaveCount(1);
  await ana.goto('/me/referrals');
  await expect(ana.getByText('Finished: 14-day wait')).toBeVisible();
  await expect(ana.getByText(/\(1\.5%\)/)).toBeVisible();
  expect(await ana.content()).not.toContain('Rosa');
  await axe(ana);

  // Serials and handover; Rosa opens and prints the pack.
  await page.goto(projectUrl, { waitUntil: 'networkidle' });
  const serials = page.getByRole('form', { name: 'Add serial numbers' });
  await serials.getByLabel('Brand and model').fill('Test TP-600');
  await serials.getByLabel(/^Serial numbers/).fill('SN-1\nSN-2');
  await serials.getByRole('button', { name: 'Add serials' }).click();
  await expect(page.getByText('SN-1, SN-2')).toBeVisible();
  const pack = page.getByRole('form', { name: 'Handover pack' });
  await pack.getByLabel(/^How the customer opens/).fill('Open the SolarView app and sign in.');
  await pack.getByLabel('Maintenance schedule').fill('Clean the panels every 6 months.');
  await pack.getByRole('button', { name: 'Hand over' }).click();
  await expect(page.getByRole('link', { name: 'Open the handover pack' })).toBeVisible();
  await rosa.goto(`${mine}/handover`);
  await expect(rosa.getByRole('heading', { name: 'Solar handover pack' })).toBeVisible();
  await expect(rosa.getByText('SN-1, SN-2')).toBeVisible();
  await expect(rosa.getByAltText('Roof plan with the installed panels')).toBeVisible();
  await expect(rosa.getByAltText(/^Single-line diagram/)).toBeVisible();
  await axe(rosa);

  // Someone else cannot open any of it.
  expect((await ana.goto(mine))!.status()).toBe(404);

  // Rosa's system record (prompt 19) is made at handover.
  await rosa.goto('/me/system');
  await axe(rosa);
  const system = (await rosa.getByRole('link', { name: /kWp$/ }).getAttribute('href'))!;
  await rosa.goto(system, { waitUntil: 'networkidle' });
  await rosa.getByRole('button', { name: 'It is correct' }).click();
  await expect(rosa.getByText('Please check your record')).toHaveCount(0);
  await expect(rosa.getByText('SN-1', { exact: true })).toBeVisible();
  await expect(rosa.getByText(/\(your installer\): until you remove it$/)).toBeVisible();
  await axe(rosa);
  expect(
    await rosa.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // A fault goes to the original installer first.
  await rosa.goto(`${system}/service`, { waitUntil: 'networkidle' });
  await rosa.getByLabel('What do you need?').selectOption('damage');
  await rosa.getByLabel('Tell us more').fill('One panel cracked after the storm.');
  await rosa.getByLabel('Photo (optional)').setInputFiles(png);
  await rosa.getByRole('button', { name: 'Continue' }).click();
  await rosa.waitForURL(/\/service-requests\//);
  const request = new URL(rosa.url()).pathname;
  await expect(rosa.getByText(/VServe does not promise warranty cover/)).toBeVisible();
  await rosa.getByRole('button', { name: /^Send to Design/ }).click();
  await expect(rosa.getByText(/^Tick the box/)).toBeVisible();
  await rosa.getByLabel(/^Let Design .* read my system record/).check();
  await axe(rosa);
  await rosa.getByRole('button', { name: /^Send to Design/ }).click();
  await expect(rosa.getByText(/has until .* to answer$/)).toBeVisible();

  await page.goto(`/w/${slug}/service`);
  await axe(page);
  await expect(page.getByText('Needs your answer')).toBeVisible();
  await page.goto(request, { waitUntil: 'networkidle' });
  await expect(page.getByText(/Rosa Santos · /)).toBeVisible();
  await page.getByLabel('Message to the customer').fill('We can come on Friday morning.');
  await page.getByRole('button', { name: 'Send answer' }).click();
  await page.getByLabel('What you found and did').fill('Replaced the cracked panel.');
  await page.getByLabel(/^Parts replaced/).fill('SN-8, Test TP-600, SN-77');
  await page.getByLabel('Is it fixed?').selectOption('yes');
  await page.getByRole('button', { name: 'Save work' }).click();
  await expect(page.getByText('An old serial number is not on this system.')).toBeVisible();
  await page.getByLabel(/^Parts replaced/).fill('SN-1, Test TP-600, SN-77');
  await axe(page);
  await page.getByRole('button', { name: 'Save work' }).click();
  await expect(page.getByText('Done, waiting for the owner to check')).toBeVisible();
  await rosa.goto(request, { waitUntil: 'networkidle' });
  await rosa.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(rosa.getByText('Closed', { exact: true })).toBeVisible();
  await rosa.goto(system, { waitUntil: 'networkidle' });
  await expect(rosa.getByText(/SN-1, replaced .* by SN-77$/)).toBeVisible();

  // Removing the installer works at once.
  const shared = system.replace('/me/system/', '/systems/');
  expect((await page.goto(shared))!.status()).toBe(200);
  await axe(page);
  await rosa.getByRole('button', { name: /^Remove access of Design/ }).click();
  await expect(rosa.getByText('Only you.')).toBeVisible();
  expect((await page.goto(shared))!.status()).toBe(404);
  expect((await page.goto(request))!.status()).toBe(404);
});
