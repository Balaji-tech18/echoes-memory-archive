// New accounts and sharing (Req 1, 3, 4, 39): sign up, onboarding that can't skip the privacy
// explanation, a first memory, and a share that a second person accepts and the owner withdraws.
import { expect, test, type Page } from '@playwright/test';
import { DEMO_STATE, expectAccessible } from './helpers.ts';

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function signUp(page: Page, name: string): Promise<void> {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email address').fill(`e2e-${unique()}@example.com`);
  await page.getByLabel('Password').fill('a long sentence I will remember');
  await page.getByRole('button', { name: 'Create my archive' }).click();
}

async function completeOnboarding(page: Page, opts: { checkA11y?: boolean } = {}): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome, / })).toBeVisible();
  if (opts.checkA11y) await expectAccessible(page, 'onboarding: welcome');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'How Echoes looks after your memories' })).toBeVisible();
  // The privacy explanation can't be skipped (Req 4.6).
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByText('I’ve read how Echoes keeps my memories private.').click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Choose your AI helpers' })).toBeVisible();
  await expect(page.getByText('This server doesn’t use any cloud AI services', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Keep this recovery code safe' })).toBeVisible();
  await expect(page.getByText('Your recovery code')).toBeVisible();
  if (opts.checkA11y) await expectAccessible(page, 'onboarding: recovery code');
  await page.getByRole('button', { name: 'I’ve saved it' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The chapters of your life (optional)' })).toBeVisible();
}

test('a new person signs up, is guided through setup and saves a first memory (Req 1, 4, 6, 45.2)', async ({ page }) => {
  await page.goto('/sign-up');
  await expectAccessible(page, 'sign-up');
  await signUp(page, 'Priya');
  await completeOnboarding(page, { checkA11y: true });
  await page.getByLabel('Year you were born').fill('1960');
  await page.getByRole('button', { name: 'Suggest chapters' }).click();
  await expect(page.getByRole('textbox', { name: 'Chapter' }).first()).toBeVisible();
  await expectAccessible(page, 'onboarding: chapters');
  await page.getByRole('button', { name: 'Save chapters and finish' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { name: 'Your archive is ready for its first memory' })).toBeVisible();
  await expectAccessible(page, 'empty dashboard');

  await page.getByRole('main').getByRole('link', { name: 'Write one' }).click();
  await page.getByLabel('Title').fill('The day the monsoon came early');
  await page.getByLabel('Your memory').fill('The rain arrived during the exams and the whole school ran outside to stand in it.');
  await page.getByRole('button', { name: 'Save memory' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The day the monsoon came early' })).toBeVisible();
  await page.goto('/timeline');
  await expect(page.getByRole('heading', { name: 'Undated' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'The day the monsoon came early' })).toBeVisible();
});

test('an invite opens only for the signed-in person it was sent to, and can be withdrawn (Req 39)', async ({ browser }) => {
  // The owner shares one memory from the demo archive.
  const owner = await browser.newContext({ storageState: DEMO_STATE });
  const ownerPage = await owner.newPage();
  await ownerPage.goto('/vault?q=rasam');
  await ownerPage.getByRole('link', { name: 'Amma’s rasam, the way she made it' }).click();
  await ownerPage.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = ownerPage.getByRole('dialog');
  await dialog.getByLabel('Who is this for? (only you see this)').fill('Cousin Kavya');
  await dialog.getByRole('button', { name: 'Create invite link' }).click();
  const link = (await dialog.locator('p.select-all').textContent())?.trim() ?? '';
  expect(link).toMatch(/\/invite#t=[A-Za-z0-9_-]{40,}$/);
  await expectAccessible(ownerPage, 'share dialog');

  // The recipient has no account yet: the invite waits while they sign up and set up.
  const recipient = await browser.newContext();
  const page = await recipient.newPage();
  await page.goto(link);
  await expect(page).toHaveURL(/\/invite$/);
  await expect(page.getByRole('heading', { name: 'Someone shared a memory with you' })).toBeVisible();
  await expectAccessible(page, 'invite: signed out');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await signUp(page, 'Kavya');
  await completeOnboarding(page);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Open what was shared with you' })).toBeVisible();
  await page.getByRole('button', { name: 'Accept and open' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Amma’s rasam, the way she made it' })).toBeVisible();
  await expect(page.getByText(/Read-only/).first()).toBeVisible();
  await expectAccessible(page, 'shared memory');
  const sharedUrl = page.url();
  await page.goto('/shared');
  await expect(page.getByRole('link', { name: 'Amma’s rasam, the way she made it' })).toBeVisible();

  // The same link can't be used again (Req 39.2).
  await page.goto(link);
  await page.getByRole('button', { name: 'Accept and open' }).click();
  await expect(page.getByRole('heading', { name: 'This invite can’t be opened' })).toBeVisible();

  // The owner sees who accepted, and withdraws access (Req 39.3, 39.5).
  await ownerPage.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await ownerPage.reload();
  await ownerPage.getByRole('button', { name: 'Share', exact: true }).click();
  const accepted = ownerPage.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Kavya' });
  await expect(accepted).toContainText('Accepted');
  await accepted.getByRole('button', { name: 'Withdraw access' }).click();
  await expect(ownerPage.getByText('Kavya can no longer open it.').last()).toBeVisible();

  await page.goto(sharedUrl);
  await expect(page.getByRole('heading', { name: 'This isn’t available anymore' })).toBeVisible();
  await owner.close();
  await recipient.close();
});
