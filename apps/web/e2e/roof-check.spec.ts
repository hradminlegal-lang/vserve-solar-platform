import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Prompt 06: roof check (AUTH_DRIVER=fake). Google's script is replaced or blocked, never called. */

const email = () => `roof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@customer.test`;
async function finishSignIn(page: Page) {
  await page.getByLabel('Email').fill(email());
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/roof-check/);
}
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
};
const noMap = (page: Page) => page.route('https://maps.googleapis.com/**', (r) => r.abort());
const pin = async (page: Page, lat: string, lng: string) => {
  await page.getByLabel('Latitude').fill(lat);
  await page.getByLabel('Longitude').fill(lng);
};

/** A tiny stand-in for the Maps script: one address, a centre, and a count of drawn panels. */
const STUB = `
(() => {
  const ll = (p) => ({ lat: () => p.lat, lng: () => p.lng });
  class Map {
    constructor(el, o) { this.c = o.center; this.l = {}; window.__map = this; }
    getCenter() { return ll(this.c); }
    setCenter(p) { this.c = p; this.fire('idle'); }
    setZoom() {}
    addListener(e, f) { this.l[e] = f; }
    fire(e) { this.l[e] && this.l[e](); }
  }
  class Polygon {
    constructor() { window.__panels = (window.__panels || 0) + 1; }
    setMap(m) { if (!m) window.__panels--; }
  }
  const place = { fetchFields: async () => { place.location = ll({ lat: 14.27, lng: 121.12 }); } };
  window.google = { maps: { Map, Polygon, places: {
    AutocompleteSessionToken: class {},
    AutocompleteSuggestion: { fetchAutocompleteSuggestions: async () => ({ suggestions: [
      { placePrediction: { placeId: 'p1', text: { toString: () => 'Mamatid, Cabuyao, Laguna' }, toPlace: () => place } } ] }) },
  } } };
  window.__vsMapsReady();
})();`;

test('address, pin, sign-in, result on the map, then the solar profile', async ({ page }) => {
  await page.route('https://maps.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: STUB }),
  );
  await page.goto('/roof-check');
  await expect(page.getByRole('button', { name: 'Check my roof' })).toBeDisabled();
  await page.getByLabel('Your address').fill('Mamatid Cabuyao');
  await page.getByRole('button', { name: 'Mamatid, Cabuyao, Laguna' }).click();
  await expect(page.getByText(/Move the map until the pin is on your roof/)).toBeVisible();
  await page.getByLabel('Average monthly use (optional)').fill('800');
  await axe(page);
  await page.getByRole('button', { name: 'Check my roof' }).click();
  await page.waitForURL(/\/sign-in/);
  await finishSignIn(page);

  // The pin and usage are still there.
  await expect(page.getByLabel('Average monthly use (optional)')).toHaveValue('800');
  await page.getByRole('button', { name: 'Check my roof' }).click();
  await expect(page.getByRole('heading', { name: 'Fits about 14 panels · 5.6 kWp' })).toBeVisible();
  await expect(page.getByText('South-east, 15°')).toBeVisible();
  await expect(page.getByText(/covers about 75%/)).toBeVisible();
  await expect(page.getByText(/Google Solar API, base quality, imagery Jan 2025/)).toBeVisible();
  await expect(page.getByText(/Includes solar data from Google/)).toBeVisible();
  await expect(page.getByText('4 satellite checks left today.')).toBeVisible();
  expect(await page.evaluate(() => (window as never as { __panels: number }).__panels)).toBe(14);
  await axe(page);

  // Moving the map to another house clears the answer and the panels.
  await page.evaluate(() => {
    const m = (window as never as { __map: { c: unknown; fire(e: string): void } }).__map;
    m.c = { lat: 14.271, lng: 121.12 };
    m.fire('dragend');
  });
  await expect(page.getByRole('heading', { name: /Fits about/ })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => (window as never as { __panels: number }).__panels))
    .toBe(0);
  await page.getByRole('button', { name: 'Check my roof' }).click();
  await page.getByRole('button', { name: 'Get proposals from up to 3 companies' }).click();
  await page.waitForURL(/\/me\/solar-profile/);
  await expect(page.getByText('14 panels')).toBeVisible();
  await expect(page.getByLabel('Latitude')).toHaveValue('14.271');
});

test('no map and no roof data: type in the roof size', async ({ page }) => {
  await noMap(page);
  await page.goto('/sign-in?next=/roof-check');
  await finishSignIn(page);
  await expect(page.getByText('The map is not available')).toBeVisible();
  await page.getByRole('button', { name: 'Check my roof' }).click();
  await expect(page.getByText(/Put the pin on your roof first/)).toBeVisible();
  await pin(page, '20.45', '121.97');
  await page.getByRole('button', { name: 'Check my roof' }).click();
  await expect(page.getByText('No satellite roof data here')).toBeVisible();
  await page.getByLabel('Length along the gutter').fill('8');
  await page.getByLabel('Width from the gutter to the top').fill('5');
  await page.getByLabel('Roof slope').selectOption('flat');
  await axe(page);
  await page.getByRole('button', { name: 'Estimate from this size' }).click();
  await expect(page.getByRole('heading', { name: 'Fits about 9 panels · 5.4 kWp' })).toBeVisible();
  await expect(page.getByText(/Manual estimate from the size you typed/)).toBeVisible();
  await page.getByRole('button', { name: 'Get proposals from up to 3 companies' }).click();
  await page.waitForURL(/\/me\/solar-profile/);
  await expect(page.getByText(/Manual estimate from the size/)).toBeVisible();
});

test('five satellite checks a day', async ({ page }) => {
  await noMap(page);
  await page.goto('/sign-in?next=/roof-check');
  await finishSignIn(page);
  for (let i = 0; i < 5; i++) {
    await pin(page, `14.2${i}`, '121.12');
    await page.getByRole('button', { name: 'Check my roof' }).click();
    await expect(page.getByText(`${4 - i} satellite checks left today.`)).toBeVisible();
    await page.getByRole('button', { name: 'Check another roof' }).click();
  }
  await page.getByRole('button', { name: 'Check my roof' }).click();
  await expect(page.getByText(/You have used your 5 roof checks for today/)).toBeVisible();
});

test('a visitor can estimate without an account', async ({ page }) => {
  await noMap(page);
  await page.goto('/roof-check');
  await page.getByRole('button', { name: 'Type in my roof size instead' }).click();
  await page.getByLabel('Length along the gutter').fill('0.5');
  await page.getByLabel('Width from the gutter to the top').fill('5');
  await page.getByRole('button', { name: 'Estimate from this size' }).click();
  await expect(page.getByText(/from 1 to 200/)).toBeVisible();
  await page.getByLabel('Length along the gutter').fill('8');
  await page.getByRole('button', { name: 'Estimate from this size' }).click();
  await expect(page.getByRole('heading', { name: /Fits about/ })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in to get proposals' }).click();
  await page.waitForURL(/\/sign-in/);
});
