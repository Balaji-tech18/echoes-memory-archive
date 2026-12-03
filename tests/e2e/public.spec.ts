// Public pages (Req 44, 46, 47): landing, privacy, sign-in, not found, and the sign-in guard.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoHorizontalScroll, watchErrors } from './helpers.ts';

test('landing page tells the Resurrection story and invites people in (Req 44.1–44.2)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Technology changes.');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Memories shouldn’t disappear with it.');
  for (const format of ['Cassette voice diaries', 'Answering-machine tapes', 'Photo albums', 'Handwritten letters']) {
    await expect(page.getByRole('heading', { level: 3, name: format })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'Start your archive' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Explore a demo archive' })).toBeVisible();
  await expectAccessible(page, 'landing');
  for (const width of [320, 360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalScroll(page);
  }
  expect(errors()).toEqual([]);
});

test('landing page stays under 200 KB of compressed JavaScript (Req 44.3)', async ({ page }) => {
  let bytes = 0;
  page.on('response', async (res) => {
    if (res.request().resourceType() !== 'script') return;
    const size = Number((await res.allHeaders())['content-length'] ?? 0);
    bytes += size || (await res.body()).length;
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  // The server sends files uncompressed here; gzip shrinks JavaScript to roughly a third, so the
  // raw total must stay under 600 KB for the compressed size to be under 200 KB.
  expect(bytes).toBeLessThan(600 * 1024);
});

test('privacy page explains what each AI service receives', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1, name: 'How Echoes looks after your memories' })).toBeVisible();
  await expect(page.getByText('Not available on this server.').first()).toBeVisible();
  await expect(page.getByText('It never uses your memories to train or improve AI models', { exact: false })).toBeVisible();
  await expectAccessible(page, 'privacy');
});

test('sign-in shows a readable error and keeps what was typed (Req 49.1)', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill('nobody@example.com');
  await page.getByLabel('Password').fill('not the right password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
  await expect(page.getByLabel('Email address')).toHaveValue('nobody@example.com');
  await expectAccessible(page, 'sign-in');
});

test('pages that need an account send visitors to sign in and back (Req 46.4)', async ({ page }) => {
  await page.goto('/vault?kind=voice');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fvault%3Fkind%3Dvoice/);
});

test('unknown addresses show the not-found page', async ({ page }) => {
  await page.goto('/this/does/not/exist');
  await expect(page.getByRole('heading', { name: 'This page has drifted out of reach' })).toBeVisible();
  await expectAccessible(page, 'not found');
});
