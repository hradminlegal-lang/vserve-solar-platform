import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, test } from '@playwright/test';

const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

async function person(browser: Browser, email: string, next: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL((u) => u.pathname === next.split('?')[0]);
  return page;
}

test('a question waits for VServe, gets an answer, and a report hides it', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const t = tag();
  const title = `Is rain enough to clean my panels ${t}?`;
  await page.goto('/community');
  await expect(page.getByRole('heading', { name: 'Community', level: 1 })).toBeVisible();

  const ella = await person(browser, `ella-${t}@x.ph`, '/community/ask');
  await ella.getByLabel('Your question').fill(title);
  await ella.getByLabel('Details (optional)').fill('Call me at 0917 555 0143');
  await ella.getByLabel('Topic').selectOption('care');
  await ella.getByLabel('Name to show').fill('Ella');
  await ella.getByRole('button', { name: 'Send my question' }).click();
  await expect(
    ella.getByText(/Leave phone numbers, emails and links out\. Everyone/),
  ).toBeVisible();
  // What she typed is still there.
  await expect(ella.getByLabel('Your question')).toHaveValue(title);
  await expect(ella.getByLabel('Topic')).toHaveValue('care');
  await ella.getByLabel('Details (optional)').fill('They are 2 years old.');
  await ella.getByRole('button', { name: 'Send my question' }).click();
  await expect(ella.getByText('Sent. VServe reads every post')).toBeVisible();
  await ella.goto('/community/mine');
  await expect(ella.getByText('Waiting for VServe to read it.')).toBeVisible();
  await page.goto('/community?topic=care');
  await expect(page.getByText(title)).toHaveCount(0);

  const staff = await person(browser, `staff-${t}@admin.vserve.test`, '/admin/community');
  const check = (name: string | RegExp) => staff.getByRole('form', { name });
  await check(`Check: ${title}`).getByRole('button', { name: 'Save' }).click();
  await expect(check(`Check: ${title}`)).toHaveCount(0);

  // The staff page can still be sending when its form goes away, so look until the post is there.
  await expect(async () => {
    await page.goto('/community?topic=care');
    await expect(page.getByRole('link', { name: title })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.getByText('No answers yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in to answer' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const url = new URL(page.url()).pathname;
  const jun = await person(browser, `jun-${t}@x.ph`, url);
  const answer = `Rain helps, but dust stays at the bottom edge ${t}.`;
  await jun.getByLabel('Your answer').fill(answer);
  await jun.getByLabel('Name to show').fill('Jun');
  await jun.getByRole('button', { name: 'Send my answer' }).click();
  await expect(jun.getByText('Sent. VServe reads every post')).toBeVisible();
  await staff.goto('/admin/community');
  await expect(staff.getByText(`Answer to: ${title}`)).toBeVisible();
  await check(/^Check: Rain helps/)
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(check(/^Check: Rain helps/)).toHaveCount(0);
  await expect(async () => {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: '1 answer' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.getByText(answer)).toBeVisible();

  await ella.goto(url);
  const line = ella.getByRole('listitem').filter({ hasText: answer });
  await line.locator('summary').click();
  await line.getByLabel('What is wrong?').fill('This is an advert');
  await line.getByRole('button', { name: 'Send report' }).click();
  await expect(line.getByText('Thank you. VServe will look at it.')).toBeVisible();
  await staff.goto('/admin/community');
  await expect(staff.getByText('This is an advert')).toBeVisible();
  const again = check(/^Check: Rain helps/);
  await again.getByLabel('Decision').selectOption('hide');
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(again.getByText('Give a reason (at least 5 letters).')).toBeVisible();
  // The choice must survive the message, or "do not show" would publish the post.
  await expect(again.getByLabel('Decision')).toHaveValue('hide');
  await again.getByLabel(/^Reason/).fill('It reads like an advert.');
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(again).toHaveCount(0);
  await expect(async () => {
    await page.goto(url);
    await expect(page.getByText('No answers yet')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await jun.goto('/community/mine');
  await expect(jun.getByText('It reads like an advert.')).toBeVisible();

  await ella.goto('/community/mine');
  await ella.getByRole('button', { name: 'Take it back' }).click();
  await expect(ella.getByText('Not shown.')).toBeVisible();
  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('only VServe staff open the community queue', async ({ browser }) => {
  const p = await person(browser, `nosy-${tag()}@x.ph`, '/community');
  await p.goto('/admin/community');
  await expect(p.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
