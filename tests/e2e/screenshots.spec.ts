// Screenshots for the README and the Devpost page, taken from the real app with the demo archive.
// Runs only through `npm run screenshots` (SCREENSHOTS=1); the normal e2e run skips it.
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DEMO_STATE } from './helpers.ts';

const OUT = 'docs/screenshots';
test.skip(process.env['SCREENSHOTS'] !== '1', 'screenshots run only through npm run screenshots');
test.use({ storageState: DEMO_STATE });

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForLoadState('networkidle');
  // Calm, still images: no pulsing rings or half-finished fades.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
}

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

test('desktop screenshots', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The landing page as a visitor sees it.
  const visitor = await context.browser()?.newContext({ viewport: { width: 1440, height: 900 } });
  if (visitor) {
    const landing = await visitor.newPage();
    await landing.goto('/');
    await shot(landing, '01-landing');
    await visitor.close();
  }
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await shot(page, '02-dashboard');
  // The notice about AI features this server lacks is shown once above; later shots skip it.
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.goto('/vault');
  await expect(page.getByRole('link', { name: 'The house on Temple Street' })).toBeVisible();
  await shot(page, '03-vault');
  await page.goto('/vault?q=Flying');
  await page.getByRole('link', { name: 'Flying kites with Thatha on Marina Beach' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await shot(page, '04-memory-voice');
  await page.getByRole('main').getByRole('link', { name: 'Voice to Story', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'The original recording' })).toBeVisible();
  await shot(page, '05-voice-to-story');
  await page.goto('/search');
  await page.getByLabel('Your question or keywords').fill('When did I visit Chennai for the first time?');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: /matching memor/ })).toBeVisible();
  // The interpretation chips, the answer and the first results in one view.
  await page.getByText('Looking for').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 420));
  await shot(page, '06-echo-search');
  await page.goto('/timeline');
  await expect(page.getByRole('navigation', { name: 'Jump to a year' })).toBeVisible();
  // Past the filters to the years themselves, with the chapter bands and the golden thread.
  await page.getByRole('navigation', { name: 'Jump to a year' }).getByRole('button').first().click();
  await shot(page, '07-timeline');
  await page.goto('/conversations');
  await page.getByRole('button', { name: 'What life lessons did I save?' }).click();
  await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}/);
  await expect(page.getByText(/Matching memories \(no AI\)|Not enough in your archive/).first()).toBeVisible();
  await shot(page, '08-conversations');
  await page.goto('/storybooks');
  await page.getByRole('link', { name: 'My Childhood' }).click();
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByRole('region', { name: 'Contents' })).toBeVisible();
  await page.getByRole('region', { name: 'Cover' }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 380));
  await shot(page, '09-storybook-preview');
  await page.goto('/people');
  await page.getByRole('main').getByRole('link', { name: 'Grandpa Ravi' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Grandpa Ravi' })).toBeVisible();
  await shot(page, '10-person');
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'AI choices' })).toBeVisible();
  await shot(page, '11-settings');
});

test('phone screenshots', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/home');
  await expect(page.getByRole('link', { name: 'Record a memory' })).toBeVisible();
  await shot(page, '12-phone-home');
  await page.goto('/add?mode=record');
  await expect(page.getByRole('tab', { name: /Record/ })).toBeVisible();
  await shot(page, '13-phone-record');
});
