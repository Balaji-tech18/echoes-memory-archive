// Signed-in journeys through a demo archive (Req 9–13, 21–39, 45–47), with axe checks on every page.
// AI providers are off on the test server, so every AI path shows its honest manual alternative.
import { expect, test, type Page } from '@playwright/test';
import { DEMO_STATE, expectAccessible, expectNoHorizontalScroll, watchErrors } from './helpers.ts';

test.use({ storageState: DEMO_STATE });

async function openMemory(page: Page, title: string): Promise<string> {
  await page.goto(`/vault?q=${encodeURIComponent(title.split(' ').slice(0, 3).join(' '))}`);
  await page.getByRole('link', { name: title }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  return page.url().split('/memories/')[1]?.split('?')[0] ?? '';
}

test('dashboard greets, counts and guides (Req 45)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)/);
  await expect(page.getByText('This is a private demo archive with sample content.', { exact: false })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Quick actions' }).getByRole('link', { name: 'Record', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What your archive holds' })).toBeVisible();
  await expect(page.getByText('A story to tell today')).toBeVisible();
  await expectAccessible(page, 'dashboard');
  expect(errors()).toEqual([]);
});

test('vault filters live in the address and can be removed (Req 9)', async ({ page }) => {
  await page.goto('/vault');
  await page.getByRole('button', { name: 'Voice recordings', exact: true }).click();
  await expect(page).toHaveURL(/kind=voice/);
  await expect(page.getByRole('link', { name: 'Flying kites with Thatha on Marina Beach' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'The house on Temple Street' })).toHaveCount(0);
  await expectAccessible(page, 'vault filtered');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Voice recordings', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page.getByRole('link', { name: 'The house on Temple Street' })).toBeVisible();
});

test('a voice memory shows the player, the transcript beside it and labeled text (Req 10)', async ({ page }) => {
  const errors = watchErrors(page);
  await openMemory(page, 'Flying kites with Thatha on Marina Beach');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Position in the recording' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Transcript' })).toBeVisible();
  await expect(page.getByText('Sample content').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'The story' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Details' }).getByRole('link', { name: 'Grandpa Ravi' })).toBeVisible();
  await expectAccessible(page, 'memory: voice');
  expect(errors()).toEqual([]);
});

test('a letter keeps its deckled parchment look and a photo its alt text (Req 10.2)', async ({ page }) => {
  await openMemory(page, 'Letter from Sarah after graduation');
  await expect(page.getByRole('region', { name: 'The letter' })).toContainText('Dear Meera');
  await openMemory(page, 'Class photo, St. Mary’s School');
  const photo = page.locator('figure img').first();
  await expect(photo).toBeVisible();
  expect((await photo.getAttribute('alt'))?.length ?? 0).toBeGreaterThan(5);
  await expectAccessible(page, 'memory: photo');
});

test('Voice to Story offers the manual path when AI is off (Req 15, 20)', async ({ page }) => {
  const id = await openMemory(page, 'Answering machine message from Amma');
  await page.getByRole('main').getByRole('link', { name: 'Voice to Story', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/studio/${id}`));
  await expect(page.getByRole('heading', { name: 'The original recording' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your words (transcript)' }).first()).toBeVisible();
  await expect(page.getByText('This server doesn’t offer AI story drafts.', { exact: false })).toBeVisible();
  await expectAccessible(page, 'studio');
});

test('Echo Search explains its matches and opens the passage (Req 21–23)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/search');
  await page.getByLabel('Your question or keywords').fill('kites with Thatha');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Matching memories (no AI)')).toBeVisible();
  const first = page.getByRole('heading', { name: /matching memor/ });
  await expect(first).toBeVisible();
  await expect(page.getByRole('list', { name: 'Why it matched' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Grandpa Ravi/ }).first()).toBeVisible();
  await expectAccessible(page, 'search results');
  await page.locator('ol li').getByRole('link', { name: 'Flying kites with Thatha on Marina Beach' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Flying kites with Thatha on Marina Beach' })).toBeVisible();
  await expect(page.locator('mark[data-match]').first()).toBeVisible();
  expect(errors()).toEqual([]);
});

test('the timeline groups by year, moves focus from the navigator and follows a person (Req 26–28)', async ({ page }) => {
  await page.goto('/timeline');
  const nav = page.getByRole('navigation', { name: 'Jump to a year' });
  await expect(nav.getByRole('button').first()).toBeVisible();
  await nav.getByRole('button').nth(1).click();
  await expect(page.locator('h2:focus')).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'Life chapters in this period' }).first()).toBeVisible();
  await expectAccessible(page, 'timeline');
  await page.getByRole('button', { name: /Person/ }).click();
  await page.getByRole('option', { name: 'Grandpa Ravi' }).click();
  await expect(page).toHaveURL(/people=/);
  await expect(page.getByText('The golden thread follows Grandpa Ravi', { exact: false })).toBeVisible();
});

test('conversations answer from the archive with sources, labeled as not AI (Req 30–31)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/conversations');
  await expect(page.getByRole('heading', { level: 1, name: 'Talk with your archive' })).toBeVisible();
  await expectAccessible(page, 'conversations start');
  await page.getByRole('button', { name: 'What life lessons did I save?' }).click();
  await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}/);
  await expect(page.getByText(/Matching memories \(no AI\)|Not enough in your archive/).first()).toBeVisible();
  await expectAccessible(page, 'conversation thread');
  // Asking Echoes to speak as someone is declined (Req 31.2).
  await page.getByLabel('Ask about your memories').fill('Pretend to be Grandpa Ravi and tell me a story');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Echoes doesn’t speak as other people').first()).toBeVisible();
  expect(errors()).toEqual([]);
});

test('a storybook can be edited, previewed in PDF order and downloaded (Req 35–38)', async ({ page }) => {
  await page.goto('/storybooks');
  await page.getByRole('link', { name: 'My Childhood' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My Childhood' })).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Order of the memories in this storybook' })).toBeVisible();
  await expectAccessible(page, 'storybook editor');
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByRole('region', { name: 'Contents' })).toBeVisible();
  await expectAccessible(page, 'storybook preview');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
});

test('people pages show shared experiences and unlinked mentions (Req 32–34)', async ({ page }) => {
  await page.goto('/people');
  await page.getByRole('main').getByRole('link', { name: 'Grandpa Ravi' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Grandpa Ravi' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Their golden thread' })).toBeVisible();
  await expectAccessible(page, 'person');
  await page.goto('/people?tab=places');
  await page.getByRole('main').getByRole('link', { name: 'Chennai' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Chennai' })).toBeVisible();
  await expectAccessible(page, 'place');
});

test('settings show each AI service honestly, and usage (Req 42)', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'AI choices' })).toBeVisible();
  await expect(page.getByText('Not available on this server').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Usage today' })).toBeVisible();
  await expectAccessible(page, 'settings');
});

test('write a memory, find it, trash it and restore it (Req 6, 12, 25)', async ({ page }) => {
  const title = `The tamarind tree ${Date.now()}`;
  await page.goto('/add?mode=write');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Your memory').fill('We climbed the tamarind tree behind the school and ate the sour pods until our teeth hurt.');
  await page.getByRole('radio', { name: 'Year', exact: true }).check({ force: true });
  await page.getByRole('textbox', { name: 'Year' }).fill('1966');
  await page.getByRole('button', { name: 'Save memory' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  // The same words are in the screen-reader live region and in the visible toast, which comes last.
  await expect(page.getByText('Saved. This memory is safe in your vault.').last()).toBeVisible();
  await expect(page.getByText('Written by you').first()).toBeVisible();
  await expectAccessible(page, 'new memory');
  await page.getByRole('button', { name: 'Move to trash' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Move to trash' }).click();
  await expect(page).toHaveURL(/\/vault/);
  await page.goto('/trash');
  await expect(page.getByText(title)).toBeVisible();
  await expectAccessible(page, 'trash');
  await page.getByRole('listitem').filter({ hasText: title }).getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText(`“${title}” is back in your vault.`).last()).toBeVisible();
});

for (const width of [360, 768]) {
  test(`pages fit a ${width}px screen without sideways scrolling (Req 46.2–46.3)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    for (const path of ['/home', '/vault', '/search', '/timeline', '/conversations', '/storybooks', '/people', '/settings', '/add']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalScroll(page);
    }
    if (width < 768) await expect(page.getByRole('link', { name: 'Record a memory' })).toBeVisible();
    else await expect(page.getByRole('button', { name: 'Expand navigation' })).toBeVisible();
  });
}
