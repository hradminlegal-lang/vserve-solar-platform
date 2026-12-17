import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Site survey on a phone, offline (prompt 09). In-memory services (AUTH_DRIVER=fake). */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const pic = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });

async function surveyForNewLead(
  page: Page,
): Promise<{ slug: string; surveyUrl: string; leadUrl: string }> {
  const slug = `sv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await page.goto(`/sign-in?next=${encodeURIComponent('/w/new')}`);
  await page.getByLabel('Email').fill(`${slug}@owner.test`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Registered business name').fill(`Survey ${slug} Inc.`);
  await page.getByLabel('Web address').fill(slug);
  await page.getByRole('button', { name: 'Create company' }).click();
  await page.waitForURL(new RegExp(`/w/${slug}/settings`));
  await page.goto(`/w/${slug}/leads/new`);
  await page.getByLabel('Customer name').fill('Rosa Santos');
  await page.getByLabel('Mobile number').fill('0917 555 1234');
  await page.getByRole('button', { name: 'Add lead' }).click();
  await page.getByRole('link', { name: 'Rosa Santos' }).click();
  await page.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  const leadUrl = page.url();
  await expect(page.getByText('Not started.')).toBeVisible();
  await page.getByRole('link', { name: 'Start site survey' }).click();
  await page.waitForURL(/\/survey\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Site survey: Rosa Santos' })).toBeVisible();
  await expect(page.getByText('All saved.')).toBeVisible();
  // The phone has kept the page for offline use.
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    const c = await caches.open('vserve-survey-v1');
    return Boolean(await c.match(location.origin + location.pathname));
  });
  return { slug, surveyUrl: page.url(), leadUrl };
}

test('airplane mode: complete the survey offline, sync later, nothing lost', async ({
  page,
  context,
}) => {
  const { leadUrl } = await surveyForNewLead(page);
  await context.setOffline(true);

  const roof = page.getByRole('region', { name: 'Roof' });
  await roof.getByLabel('Metal sheet (rib or corrugated)').check();
  await roof.getByLabel('Good').check();
  await roof.getByLabel(/^Roof access/).fill('Ladder at the back');
  await roof.getByLabel(/^Usable roof length/).fill('8.5');
  await roof.getByLabel(/^Usable roof width/).fill('6');
  await roof.getByLabel(/^Usable roof width/).blur();
  await roof
    .getByLabel('Add photo: Roof', { exact: true })
    .setInputFiles([pic('roof1.png'), pic('roof2.png')]);
  const el = page.getByRole('region', { name: 'Electrical' });
  await el.getByLabel(/^Main breaker rating/).fill('60');
  await el.getByLabel(/^Free slots/).fill('2');
  await el.getByLabel(/^Free slots/).blur();
  await el.getByLabel('Digital').check();
  await el.getByLabel('Add photo: Main breaker and panel').setInputFiles(pic('breaker.png'));
  await el.getByLabel('Add photo: Utility meter').setInputFiles(pic('meter.png'));
  const eq = page.getByRole('region', { name: 'Equipment and cables' });
  await eq.getByLabel(/^Inverter location/).fill('Garage wall');
  await eq.getByLabel(/^Cable route length/).fill('14');
  await eq.getByLabel(/^Cable route length/).blur();
  await expect(page.getByText(/^Offline\. \d+ changes? saved on this phone\.$/)).toBeVisible();
  await expect(page.getByAltText('Roof, waiting to send')).toHaveCount(2);

  // Everything required is there, but Complete needs a connection.
  await expect(page.getByText('Every required item is done.')).toBeVisible();
  await page.getByRole('button', { name: 'Complete survey' }).click();
  await expect(
    page.getByText(/You are offline\. Complete the survey when you have a connection/),
  ).toBeVisible();

  // Close and reopen the page while still offline: the phone's copy is used.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Site survey: Rosa Santos' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Roof' }).getByLabel(/^Usable roof length/),
  ).toHaveValue('8.5');
  await expect(page.getByAltText('Utility meter, waiting to send')).toHaveCount(1);

  // Back online: it sends everything.
  await context.setOffline(false);
  await expect(page.getByText('All saved.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByAltText(/waiting to send/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Complete survey' }).click();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();

  // Nothing lost: a fresh load from the server shows it all.
  await page.goto(leadUrl);
  await expect(page.getByText(/^Completed .* 4 photos\.$/)).toBeVisible();
  await expect(page.getByText('Metal sheet (rib or corrugated)')).toBeVisible();
  await expect(page.getByText('14 m')).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Timeline' }).getByText('Site survey completed'),
  ).toBeVisible();
});

test('Complete waits for every required item', async ({ page }) => {
  await surveyForNewLead(page);
  const done = page.getByRole('button', { name: 'Complete survey' });
  await expect(done).toBeDisabled();
  const finish = page.getByRole('region', { name: 'Finish' });
  await expect(finish.getByText('Roof material')).toBeVisible();
  await expect(finish.getByText('Photo: Utility meter')).toBeVisible();
  await page.getByRole('region', { name: 'Roof' }).getByLabel('Tile').check();
  await expect(finish.getByText('Roof material')).toHaveCount(0);
  await expect(done).toBeDisabled();
  await page
    .getByRole('region', { name: 'Roof' })
    .getByLabel(/^Usable roof length/)
    .fill('-3');
  await page
    .getByRole('region', { name: 'Roof' })
    .getByLabel(/^Usable roof length/)
    .blur();
  await expect(page.getByText('Enter a number from 0.5 to 200.')).toBeVisible();
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
});
